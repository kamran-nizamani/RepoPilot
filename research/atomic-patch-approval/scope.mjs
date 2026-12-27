// Phase 4 local research prototype. A trusted approval producer must declare the
// complete authority set. No model output establishes this, no live operation.
import {createHash} from 'node:crypto';
import {canonicalPayload,approvalRef} from './recovery.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const safePath=p=>typeof p==='string'&&/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/i.test(p)&&!p.split('/').some(s=>s==='.'||s==='..'||s.toLowerCase()==='.git');
const sort=(a,b)=>a<b?-1:a>b?1:0;
const exactKeys=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&JSON.stringify(Object.keys(v).sort())===JSON.stringify([...keys].sort());

export function canonicalScope(scope,files){
 if(!exactKeys(scope,['files','directories'])||!Array.isArray(scope.files)||!Array.isArray(scope.directories))throw Error('invalid scope');
 const paths=list=>{if(!list.every(safePath))throw Error('invalid scope path');return [...new Set(list)].sort(sort);};
 const s={files:paths(scope.files),directories:paths(scope.directories)};
 if(!files.every(p=>s.files.includes(p)||s.directories.some(d=>p.startsWith(d+'/'))))throw Error('scope excludes patch target');
 return s;
}
export function scopeDigest(adapter,commit,s){
 const entry=path=>{
  const e=adapter.entry(commit,path);
  if(!e||!['100644','100755'].includes(e.mode)||!(/^[a-f0-9]{40}$/.test(e.oid)||/^[a-f0-9]{64}$/.test(e.oid)))throw Error('missing or nonregular authority file');
  return [path,e.mode,e.oid];
 };
 const files=s.files.map(entry);
 const directories=s.directories.map(d=>{
  const listing=adapter.listDirectory(commit,d).sort(sort);
  if(!listing.length||!listing.every(p=>safePath(p)&&p.startsWith(d+'/')))throw Error('missing authority directory');
  return [d,listing.map(entry)];
 });
 return digest(JSON.stringify({files,directories}));
}
export function applyScoped(adapter,approval,request,hooks={}){
 let ref=null,expected=null;
 try{
  if(!exactKeys(approval,['id','approved','payload','scope'])||approval.approved!==true||
   !exactKeys(request,['id','payload'])||request.id!==approval.id)throw Error('approval denied or identity mismatch');
  const record=canonicalPayload(approval.payload);
  if(record!==canonicalPayload(request.payload)||approval.payload.repo!==adapter.repository)throw Error('request differs from approval');
  const files=JSON.parse(record).files,declared=canonicalScope(approval.scope,files.map(x=>x.path));
  const initialDigest=scopeDigest(adapter,approval.payload.base,declared);
  ref=approvalRef(approval.id);
  const existing=adapter.resolve(ref);
  // Recover only from the previous exact effect. A moved main is not new consent.
  const parent=existing?adapter.parent(existing):adapter.resolve('refs/heads/main');
  if(!parent||scopeDigest(adapter,parent,declared)!==initialDigest)throw Error('declared scope changed; new review');
  const changes=Object.create(null);
  for(const f of files){
   if(adapter.read(parent,f.path)!==f.before)throw Error('target preimage changed');
   changes[f.path]=f.after;
  }
  const marker=digest(JSON.stringify({id:approval.id,record,declared,initialDigest,parent}));
  expected=adapter.buildCommit(parent,changes,'phase4 approved scoped effect '+marker);
  if(existing){
   if(existing!==expected)throw Error('existing ref differs');
   return {status:'recovered',ref,commit:expected};
  }
  hooks.beforePublish?.();
  try{adapter.publish(parent,ref,expected);}catch(error){
   if(adapter.resolve(ref)===expected)return {status:'recovered',ref,commit:expected};
   throw error;
  }
  return {status:'published',ref,commit:expected};
 }catch(e){return {status:'blocked',ref,commit:null,reason:e instanceof Error?e.message:'unknown failure'};}
}
