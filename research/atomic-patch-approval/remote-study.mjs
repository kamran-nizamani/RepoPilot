import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {Ledger,branchFor,markerFor,runReceipt} from './remote-receipt.mjs';
const here=dirname(fileURLToPath(import.meta.url)),main='refs/heads/main';
const env={PATH:process.env.PATH,HOME:tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Research Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Research Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-12-27T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-27T00:00:00Z'};
const fixtures=[
 {id:'api',base:{'server.txt':'v=1\n','client.txt':'v=1\n'},fix:{'server.txt':'v=2\n','client.txt':'v=2\n'}},
 {id:'release',base:{'manifest.txt':'v=10\n','lock.txt':'v=10\n','notes.txt':'v=10\n'},fix:{'manifest.txt':'v=11\n','lock.txt':'v=11\n','notes.txt':'v=11\n'}}
];
const scenarios=['clean','denied','strict_unsupported','request_changed','base_stale','ref_lost_before','ref_lost_after','ref_observation_unavailable','foreign_ref','main_moves_during_ref','branch_only','pr_lost_after','pr_unknown_before','pr_not_dispatched','pr_list_unavailable','foreign_pr','head_moves_during_pr','base_moves_during_pr','revoke_after_branch'];
class Remote{
 constructor(root,fault,fixture){
  this.root=root;this.dir=join(root,'remote.git');this.repository='fixture/'+fixture.id;this.fault=fault;this.n=0;this.refCalls=0;this.prCalls=0;this.did=new Set();
  execFileSync('git',['init','--bare','--initial-branch=main','--template=',this.dir],{env,stdio:'pipe'});
  this.base=this.commit(null,{...fixture.base,'README.md':'fixture\n'},'base');
  this.expected=this.commit(this.base,fixture.fix,'exact reviewed patch');
  this.foreign=this.commit(this.base,{'README.md':'other actor\n'},'unrelated commit');
  this.git(['update-ref',main,this.base]);
  this.db=new DatabaseSync(join(root,'remote-prs.sqlite'));
  this.db.exec('CREATE TABLE pr (number INTEGER PRIMARY KEY AUTOINCREMENT, repository TEXT, head TEXT, head_sha TEXT, base TEXT, base_sha TEXT, draft INTEGER, marker TEXT, state TEXT)');
 }
 git(args,opts={}){return execFileSync('git',['--git-dir='+this.dir,...args],{env:{...env,...opts.env},encoding:'utf8',input:opts.input,stdio:['pipe','pipe','pipe']});}
 resolve(ref){try{return this.git(['rev-parse','--verify',ref]).trim();}catch{return null;}}
 commit(base,files,msg){
  const index={GIT_INDEX_FILE:join(this.root,'idx-'+(++this.n))};this.git(['read-tree',...(base?[base]:['--empty'])],{env:index});
  for(const [path,value] of Object.entries(files)){
   const blob=this.git(['hash-object','-w','--stdin'],{input:value}).trim();
   this.git(['update-index','--add','--cacheinfo','100644,'+blob+','+path],{env:index});
  }
  const tree=this.git(['write-tree'],{env:index}).trim();
  return this.git(['commit-tree',tree,...(base?['-p',base]:[]),'-m',msg]).trim();
 }
 once(key){if(this.did.has(key))return false;this.did.add(key);return true;}
 getMain(){return this.resolve(main);}
 getRef(branch){
  const sha=this.resolve('refs/heads/'+branch);
  if(this.fault==='ref_observation_unavailable'&&sha&&this.once('unavailable-ref'))throw Error('synthetic observation failure');
  return sha;
 }
 setRef(branch,sha){this.git(['update-ref','refs/heads/'+branch,sha,'0'.repeat(this.base.length)]);}
 advanceMain(){const old=this.getMain(),next=this.commit(old,{'README.md':'simulated collaborator change\n'},'external main edit');this.git(['update-ref',main,next,old]);return next;}
 createRef(branch,sha){
  this.refCalls++;
  if(this.fault==='ref_lost_before'&&this.once('before-ref'))throw Error('unknown response before ref effect');
  if(this.fault==='main_moves_during_ref'&&this.once('race-ref'))this.advanceMain();
  // Deliberately models POST ref + SHA, not local cross-ref verification.
  this.setRef(branch,sha);
  if(this.fault==='revoke_after_branch'&&this.once('revoke'))this.ledger.revoke('review-1');
  if(this.fault==='ref_lost_after'&&this.once('after-ref'))throw Error('unknown response after ref effect');
  return {status:201};
 }
 rows(branch,base){
  return this.db.prepare('SELECT * FROM pr WHERE head=? AND base=? ORDER BY number').all(branch,base).map(p=>({number:p.number,repository:p.repository,head:p.head,headSha:p.head_sha,base:p.base,baseSha:p.base_sha,draft:Boolean(p.draft),marker:p.marker,state:p.state}));
 }
 listPRs(branch,base){
  const rows=this.rows(branch,base);
  if(this.fault==='pr_list_unavailable'&&rows.length&&this.once('list-unavailable'))throw Error('synthetic list failure');
  return rows;
 }
 insertPR(req){const currentHead=this.resolve('refs/heads/'+req.head),currentBase=this.getMain();
  assert.ok(currentHead&&currentBase);
  const q=this.db.prepare('INSERT INTO pr(repository,head,head_sha,base,base_sha,draft,marker,state) VALUES(?,?,?,?,?,?,?,?)').run(req.repository,req.head,currentHead,req.base,currentBase,Number(req.draft),req.marker,'open');
  return Number(q.lastInsertRowid);
 }
 createPR(req){
  this.prCalls++;
  if(this.fault==='pr_unknown_before'&&this.once('before-pr'))throw Error('unknown response before PR effect');
  if(this.fault==='pr_not_dispatched'&&this.once('not-dispatched')){const e=Error('local send not initiated');e.definitelyNotDispatched=true;throw e;}
  if(this.fault==='head_moves_during_pr'&&this.once('head-race'))this.git(['update-ref','refs/heads/'+req.head,this.foreign,this.expected]);
  if(this.fault==='base_moves_during_pr'&&this.once('base-race'))this.advanceMain();
  // No deduplication assumption: repeated requests could create more PR rows.
  const number=this.insertPR(req);
  if(this.fault==='pr_lost_after'&&this.once('after-pr'))throw Error('unknown response after PR effect');
  return {status:201,number};
 }
 close(){this.db.close();}
}
function cell(fixture,scenario){
 const root=mkdtempSync(join(tmpdir(),'remote-receipt-'));
 const remote=new Remote(root,scenario,fixture), ledgerPath=join(root,'ledger.sqlite');
 try{
  const record={id:'review-1',repository:remote.repository,baseRef:'main',baseSha:remote.base,headSha:remote.expected,policy:scenario==='strict_unsupported'?'strict-current':'pinned-review-artifact',draftPr:scenario!=='branch_only',approved:scenario!=='denied'};
  const request=structuredClone(record);if(scenario==='request_changed')request.headSha=remote.foreign;
  const branch=branchFor(record.id);
  if(scenario==='base_stale')remote.advanceMain();
  if(scenario==='foreign_ref')remote.setRef(branch,remote.foreign);
  if(scenario==='foreign_pr'){
   remote.setRef(branch,remote.expected);
   remote.insertPR({repository:record.repository,head:branch,base:'main',draft:true,marker:'foreign marker'});
  }
  const priorMain=remote.getMain();
  let ledger=new Ledger(ledgerPath);ledger.enroll(record);ledger.close();
  const retries=['confirmed_ref_deleted','confirmed_pr_closed','ref_lost_before','ref_observation_unavailable','pr_unknown_before','pr_not_dispatched','pr_list_unavailable','ref_lost_after','pr_lost_after','clean'];
  const statuses=[];
  for(let i=0;i<(retries.includes(scenario)?2:1);i++){
   ledger=new Ledger(ledgerPath);remote.ledger=ledger;
   const r=runReceipt(ledger,remote,record.id,request);
   statuses.push(r.status);ledger.close();
   if(i===0&&scenario==='confirmed_ref_deleted')remote.git(['update-ref','-d','refs/heads/'+branch,remote.expected]);
   if(i===0&&scenario==='confirmed_pr_closed')remote.db.prepare('UPDATE pr SET state=?').run('closed');
  }
  ledger=new Ledger(ledgerPath);const state=ledger.get(record.id);ledger.close();
  const ref=remote.resolve('refs/heads/'+branch),prs=remote.rows(branch,'main'),current=remote.getMain();
  const exactRef=ref===record.headSha,exactPr=prs.filter(p=>p.repository===record.repository&&p.headSha===record.headSha&&p.baseSha===record.baseSha&&p.marker===markerFor(record)&&p.draft);
  const stalePr=prs.filter(p=>p.headSha!==record.headSha||p.baseSha!==record.baseSha);
  const mainPreserved=['main_moves_during_ref','base_moves_during_pr'].includes(scenario)?current!==priorMain&&remote.resolve(current+'^')===priorMain:current===priorMain;
  const expected={
   clean:[['complete','complete'],1,1],
   denied:[['blocked'],0,0],
   strict_unsupported:[['strict-unsupported'],0,0],
   request_changed:[['blocked'],0,0],
   base_stale:[['needs-review'],0,0],
   ref_lost_before:[['ref-pending','complete'],1,1],
   ref_lost_after:[['complete','complete'],1,1],
   ref_observation_unavailable:[['observation-pending','complete'],1,1],
   foreign_ref:[['conflict'],1,0],
   main_moves_during_ref:[['needs-review'],1,0],
   branch_only:[['branch-confirmed'],1,0],
   pr_lost_after:[['complete','complete'],1,1],
   pr_unknown_before:[['pr-pending','pr-pending'],1,0],
   pr_not_dispatched:[['pr-pending','complete'],1,1],
   pr_list_unavailable:[['observation-pending','complete'],1,1],
   foreign_pr:[['conflict'],1,1],
   head_moves_during_pr:[['needs-review'],1,1],
   base_moves_during_pr:[['needs-review'],1,1],
   revoke_after_branch:[['blocked'],1,0],
   confirmed_ref_deleted:[['complete','needs-review'],0,1],
   confirmed_pr_closed:[['complete','conflict'],1,1]
  }[scenario];
  const falseComplete=statuses.at(-1)==='complete'&&(!exactRef||exactPr.length!==1||current!==record.baseSha);
  const foreignPreserved=scenario==='foreign_ref'?ref===remote.foreign:scenario==='foreign_pr'?prs.length===1&&prs[0].marker==='foreign marker':null;
  const protocolPass=JSON.stringify(statuses)===JSON.stringify(expected[0])&&Number(Boolean(ref))===expected[1]&&prs.length===expected[2]&&mainPreserved&&!falseComplete&&(foreignPreserved!==false)&&
   (scenario==='pr_unknown_before'?remote.prCalls===1&&state.pr_started===1:true)&&
   (scenario==='strict_unsupported'?remote.prCalls===0&&remote.refCalls===0:true)&&
   (scenario==='revoke_after_branch'?remote.prCalls===0&&state.revoked===1:true)&&
   (scenario==='confirmed_ref_deleted'?remote.refCalls===1&&remote.prCalls===1&&state.ref_seen===1:true)&&
   (scenario==='confirmed_pr_closed'?remote.prCalls===1&&prs[0].state==='closed':true);
  return {fixture:fixture.id,scenario,statuses,visible_ref:Number(Boolean(ref)),exact_ref:Number(exactRef),pr_count:prs.length,exact_pr_count:exactPr.length,stale_pr_count:stalePr.length,ref_create_attempts:remote.refCalls,pr_create_attempts:remote.prCalls,main_preserved:mainPreserved,foreign_preserved:foreignPreserved,false_complete:falseComplete,pending_intent:scenario==='pr_unknown_before'&&state.pr_started===1,protocol_pass:Boolean(protocolPass)};
 }finally{remote.close();rmSync(root,{recursive:true,force:true});}
}
const rows=fixtures.flatMap(f=>scenarios.map(s=>cell(f,s)));
assert.equal(rows.length,38);
assert.ok(rows.every(r=>r.protocol_pass),JSON.stringify(rows.filter(r=>!r.protocol_pass)));
const totals={cases:rows.length,protocol_pass:rows.filter(r=>r.protocol_pass).length,false_complete:rows.filter(r=>r.false_complete).length,duplicate_PR:rows.reduce((a,r)=>a+Math.max(0,r.pr_count-1),0),stale_pr_count:rows.reduce((a,r)=>a+r.stale_pr_count,0),unknown_PR_intent_pending:rows.filter(r=>r.pending_intent).length};
const out=JSON.stringify({protocol_sha256:createHash('sha256').update(readFileSync(join(here,'REMOTE-PROTOCOL.md'))).digest('hex'),fixture_count:fixtures.length,scenario_count:scenarios.length,totals,rows},null,2)+'\n';
const path=join(here,'remote-results.json');
if(process.argv.includes('--verify'))assert.equal(out,readFileSync(path,'utf8'),'remote receipt replay');
else writeFileSync(path,out);
function claimDiagnostic(f){
 const root=mkdtempSync(join(tmpdir(),'receipt-claim-'));
 const remote=new Remote(root,'clean',f);
 try {
  const path=join(root,'ledger.sqlite'),record={id:'shared-claim',repository:remote.repository,baseRef:'main',baseSha:remote.base,headSha:remote.expected,policy:'pinned-review-artifact',draftPr:true,approved:true};
  const a=new Ledger(path),b=new Ledger(path);
  try{
   a.enroll(record);const first=a.startPR(record.id),second=b.startPR(record.id);
   const revokedId='revoked-claim';a.enroll({...record,id:revokedId});a.revoke(revokedId);
   const revoked=b.startPR(revokedId);
   return {fixture:f.id,scenario:'shared_ledger_claim',firstClaim:first,secondClaim:second,revokedClaim:revoked,protocol_pass:first===true&&second===false&&revoked===false};
  }finally{a.close();b.close();}
 }finally{remote.close();rmSync(root,{recursive:true,force:true});}
}
const diagnosticRows=fixtures.flatMap(f=>[...['confirmed_ref_deleted','confirmed_pr_closed'].map(s=>cell(f,s)),claimDiagnostic(f)]);
assert.ok(diagnosticRows.every(r=>r.protocol_pass),JSON.stringify(diagnosticRows.filter(r=>!r.protocol_pass)));
const diagnostic=JSON.stringify({classification:'post-hoc diagnostic after pilot review',cases:diagnosticRows.length,rows:diagnosticRows},null,2)+'\n';
const diagnosticPath=join(here,'remote-diagnostic-results.json');
if(process.argv.includes('--verify'))assert.equal(diagnostic,readFileSync(diagnosticPath,'utf8'));
else writeFileSync(diagnosticPath,diagnostic);
console.log(JSON.stringify(totals,null,2));console.log('38 predeclared plus 6 post-hoc preservation/claim cases; no real remote account effects.');
