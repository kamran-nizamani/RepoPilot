// Offline research protocol only. No HTTP client, credential, deploy or merge.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
const isSha=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
function keys(x,expected){return x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join('|')===[...expected].sort().join('|');}
export function normalize(r){
 if(!keys(r,['id','repository','baseRef','baseSha','headSha','policy','draftPr','approved'])||
 typeof r.id!=='string'||!/^[a-z0-9-]{1,80}$/.test(r.id)||typeof r.repository!=='string'||
 !/^[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(r.repository)||r.baseRef!=='main'||
 !isSha(r.baseSha)||!isSha(r.headSha)||!['strict-current','pinned-review-artifact'].includes(r.policy)||
 typeof r.draftPr!=='boolean'||typeof r.approved!=='boolean')throw Error('invalid approval record');
 return JSON.stringify({id:r.id,repository:r.repository,baseRef:r.baseRef,baseSha:r.baseSha,headSha:r.headSha,policy:r.policy,draftPr:r.draftPr,approved:r.approved});
}
export function branchFor(id){return 'approval-review/'+hash(id);}
export function markerFor(record){return 'research-approval:'+hash(normalize(record));}

export class Ledger{
 constructor(path){
  this.db=new DatabaseSync(path);
  this.db.exec('CREATE TABLE IF NOT EXISTS approvals (id TEXT PRIMARY KEY, record TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, ref_seen INTEGER NOT NULL DEFAULT 0, pr_started INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT \'ready\', pr_number INTEGER)');
 }
 // Only trusted fixture enrollment. A real enrollment endpoint must authenticate
 // actor, record and permission separately; no caller can self-approve via run().
 enroll(record){
  const canonical=normalize(record);
  this.db.prepare('INSERT INTO approvals(id,record) VALUES(?,?) ON CONFLICT(id) DO NOTHING').run(record.id,canonical);
  if(this.get(record.id).record!==canonical)throw Error('immutable approval collision');
 }
 get(id){return this.db.prepare('SELECT * FROM approvals WHERE id=?').get(id);}
 revoke(id){this.db.prepare('UPDATE approvals SET revoked=1 WHERE id=?').run(id);}
 confirmRef(id){this.db.prepare('UPDATE approvals SET ref_seen=1 WHERE id=?').run(id);}
 startPR(id){return this.db.prepare('UPDATE approvals SET pr_started=1,status=? WHERE id=? AND pr_started=0 AND revoked=0').run('pr-intent',id).changes===1;}
 resetNotSent(id){this.db.prepare('UPDATE approvals SET pr_started=0,status=? WHERE id=?').run('pr-not-dispatched',id);}
 finish(id,status,prNumber=null){this.db.prepare('UPDATE approvals SET status=?,pr_number=COALESCE(?,pr_number) WHERE id=?').run(status,prNumber,id);}
 close(){this.db.close();}
}
function result(ledger,id,status,reason,number=null){
 ledger.finish(id,status,number);return {status,reason,prNumber:number};
}
const sameRef=(record,value)=>value===record.headSha;
function exactPR(p,record,branch,marker){
 return p&&Number.isSafeInteger(p.number)&&p.number>0&&p.repository===record.repository&&p.head===branch&&
 p.headSha===record.headSha&&p.base===record.baseRef&&p.baseSha===record.baseSha&&p.draft===true&&p.marker===marker&&p.state==='open';
}
export function runReceipt(ledger,remote,id,request){
 const row=typeof id==='string'?ledger.get(id):null;
 if(!row)return {status:'blocked',reason:'unknown approval',prNumber:null};
 let record;
 try{record=JSON.parse(row.record);if(normalize(request)!==row.record||id!==record.id||remote.repository!==record.repository)throw Error();}
 catch{return {status:'blocked',reason:'request differs from trusted record',prNumber:null};}
 const end=(status,reason,n=null)=>result(ledger,id,status,reason,n);
 const active=()=>ledger.get(id).revoked===0;
 if(!record.approved||!active())return end('blocked','not approved or revoked');
 if(record.policy==='strict-current')return end('strict-unsupported','REST does not guarantee cross-ref currentness');
 const branch=branchFor(id),marker=markerFor(record);
 const checkFresh=()=>remote.getMain()===record.baseSha;
 const confirmRef=()=>remote.getRef(branch);
 const observePR=()=>{
  const observed=remote.listPRs(branch,record.baseRef);
  if(!Array.isArray(observed))throw Error('incomplete observation');
  if(observed.length===0)return null;
  return observed.length===1&&exactPR(observed[0],record,branch,marker)?observed[0]:'conflict';
 };
 try{
  let existing=confirmRef();
  if(existing!==null&&!sameRef(record,existing))return end('conflict','foreign branch');
  if(existing===null&&ledger.get(id).ref_seen)return end('needs-review','previously observed ref is now absent; do not resurrect');
  if(!checkFresh())return end('needs-review','base changed; artifact may be stale');
  if(existing===null){
   if(!active())return end('blocked','revoked before branch');
   try{remote.createRef(branch,record.headSha);}catch{} // ambiguous; observe, do not trust response
   existing=confirmRef();
   if(existing===null)return end('ref-pending','no observed effect; same create-only ref may be retried');
   if(!sameRef(record,existing))return end('conflict','ref differs');
  }
  ledger.confirmRef(id);
  if(!active())return end('blocked','revoked after branch');
  if(!checkFresh())return end('needs-review','base raced after branch; preserve artifact, no PR');
  if(!record.draftPr)return end('branch-confirmed','exact pinned branch observed; no PR authorized');
  let observed=observePR();
  if(observed==='conflict')return end('conflict','ambiguous or foreign PR; preserve');
  if(observed){
   if(!active()||!checkFresh()||!sameRef(record,confirmRef()))return end('needs-review','existing PR now stale or revoked',observed.number);
   return end('complete','matching draft observed',observed.number);
  }
  if(ledger.get(id).pr_started)return end('pr-pending','unknown prior PR intent; no automatic duplicate request');
  if(!active()||!checkFresh()||!sameRef(record,confirmRef()))return end('needs-review','ref or approval no longer current');
  // Conditional SQL claim prevents two workers using the same durable ledger
  // from dispatching the same PR intent. Different databases still need coordination.
  if(!ledger.startPR(id))return {status:'pr-pending',reason:'another worker claimed intent or approval revoked',prNumber:null};
  try{remote.createPR({repository:record.repository,head:branch,base:record.baseRef,draft:true,marker});}
  catch(e){if(e?.definitelyNotDispatched===true)ledger.resetNotSent(id);}
  observed=observePR(); // reconcile after either success or unknown response
  if(observed==='conflict')return end('needs-review','PR exists but exact reviewed identity no longer matches');
  if(observed===null)return end('pr-pending','no matching observed effect; prior intent status retained');
  if(!active()||!checkFresh()||!sameRef(record,confirmRef()))return end('needs-review','artifact or base changed during PR creation',observed.number);
  return end('complete','matching draft and current observations',observed.number);
 }catch{return end('observation-pending','remote state not verified; no blind retry');}
}
