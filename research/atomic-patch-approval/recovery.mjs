// Offline phase-2 research prototype. The caller must supply an immutable
// trusted approval record; this is NOT authentication or a production endpoint.
import {createHash} from 'node:crypto';

const digest=value=>createHash('sha256').update(value).digest('hex');
const hasKeys=(value,keys)=>value!==null && typeof value==='object' && !Array.isArray(value) &&
 JSON.stringify(Object.keys(value).sort())===JSON.stringify([...keys].sort());

export function canonicalPayload(payload){
 if(!hasKeys(payload,['repo','base','files'])||typeof payload.repo!=='string'||
 !/^[a-z0-9_-]+\/[a-z0-9_.-]+$/i.test(payload.repo)||
 typeof payload.base!=='string'||!(/^[a-f0-9]{40}$/i.test(payload.base)||/^[a-f0-9]{64}$/i.test(payload.base))||
 !Array.isArray(payload.files)||!payload.files.length)throw Error('invalid payload');
 const seen=new Set();
 const files=payload.files.map(file=>{
  if(!hasKeys(file,['path','before','after'])||typeof file.path!=='string'||
   !/^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/i.test(file.path)||
   file.path.split('/').some(s=>s==='.'||s==='..'||s.toLowerCase()==='.git')||
   seen.has(file.path)||typeof file.before!=='string'||typeof file.after!=='string'||file.before===file.after)
   throw Error('invalid file change');
  seen.add(file.path);
  return {path:file.path,before:file.before,after:file.after};
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 return JSON.stringify({repo:payload.repo,base:payload.base,files});
}
export function approvalRef(id){
 if(typeof id!=='string'||!/^[a-z0-9-]{1,80}$/.test(id))throw Error('invalid approval identity');
 return 'refs/heads/phase2/'+digest(id);
}
/**
 * Single-repository local adapter contract:
 * resolve(ref), read(commit,path), buildCommit(base, files, message), publish(base,ref,sha)
 * publish atomically verifies current main and creates ref only if absent.
 * buildCommit is deterministic from an immutable record. No public ref effects.
 */
export function applyApproved(adapter, approval, request, hooks={}){
 let ref=null, expected=null;
 try{
  if(!hasKeys(approval,['id','approved','payload'])||approval.approved!==true)
   throw Error('not approved');
  if(!hasKeys(request,['id','payload'])||request.id!==approval.id)
   throw Error('approval identity mismatch');
  const record=canonicalPayload(approval.payload);
  if(record!==canonicalPayload(request.payload)||approval.payload.repo!==adapter.repository)
   throw Error('request differs from reviewed record');
  ref=approvalRef(approval.id);
  const base=approval.payload.base,existing=adapter.resolve(ref);
  if(!existing&&adapter.resolve('refs/heads/main')!==base)
   throw Error('base changed; reapproval required');
  const files=JSON.parse(record).files;
  const changes=Object.create(null);
  for(const file of files){
   if(adapter.read(base,file.path)!==file.before)throw Error('reviewed preimage mismatch');
   changes[file.path]=file.after;
  }
  // A deterministic, content-addressed receipt: reuse only the exact commit,
  // including its reviewed base, complete tree and approval record marker.
  const marker=digest(JSON.stringify({id:approval.id,record}));
  expected=adapter.buildCommit(base,changes,'phase2 approved effect '+marker);
  if(existing){
   if(existing!==expected)throw Error('existing reference is not the approved effect');
   return {status:'recovered',ref,commit:expected};
  }
  hooks.beforePublish?.();
  try{adapter.publish(base,ref,expected);}
  catch(error){
   if(adapter.resolve(ref)===expected)return {status:'recovered',ref,commit:expected};
   throw error;
  }
  hooks.afterPublish?.();
  return {status:'published',ref,commit:expected};
 }catch(error){
  return {status:'blocked',ref,commit:null,reason:error instanceof Error?error.message:'unknown failure'};
 }
}
