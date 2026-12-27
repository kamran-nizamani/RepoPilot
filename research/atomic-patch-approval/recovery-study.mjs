import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {applyApproved,approvalRef} from './recovery.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const env={PATH:process.env.PATH,HOME:tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Research Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Research Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-12-27T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-27T00:00:00Z'};
const fixtures=[
 {id:'api',target:2,before:{'server.mjs':'export function response(){return {version:1}}\n','client.mjs':'export function accepts(r){return r.version===1}\n'},after:{'server.mjs':'export function response(){return {version:2}}\n','client.mjs':'export function accepts(r){return r.version===2}\n'},check:"import {response} from './server.mjs';import {accepts} from './client.mjs';import assert from 'node:assert/strict';assert.equal(response().version,Number(process.argv[2]));assert.ok(accepts(response()));"},
 {id:'billing',target:20,before:{'price.mjs':'export const total=n=>n*10;\n','audit.mjs':'export const valid=(n,t)=>t===n*10;\n'},after:{'price.mjs':'export const total=n=>n*20;\n','audit.mjs':'export const valid=(n,t)=>t===n*20;\n'},check:"import {total} from './price.mjs';import {valid} from './audit.mjs';import assert from 'node:assert/strict';const t=Number(process.argv[2]);assert.equal(total(3),3*t);assert.ok(valid(3,total(3)));assert.ok(!valid(3,total(3)+1));"},
 {id:'schema',target:'full_name',before:{'producer.mjs':'export const make=v=>({name:v});\n','consumer.mjs':'export const get=r=>r.name;\n','rules.mjs':'export const allowed=[\'name\'];\n'},after:{'producer.mjs':'export const make=v=>({full_name:v});\n','consumer.mjs':'export const get=r=>r.full_name;\n','rules.mjs':'export const allowed=[\'full_name\'];\n'},check:"import {make} from './producer.mjs';import {get} from './consumer.mjs';import {allowed} from './rules.mjs';import assert from 'node:assert/strict';const t=process.argv[2],r=make('fixture');assert.deepEqual(Object.keys(r),[t]);assert.deepEqual(allowed,[t]);assert.equal(get(r),'fixture');"}
];
const scenarios=['clean','denied','tampered_content','tampered_path','stale_before','interrupted_retry','lost_response_retry','collision_wrong_tree','collision_same_tree_wrong_parent','competing_same_approval','race_before_publish','published_then_base_moves'];
class Repo {
 constructor(root,fixture){
  this.root=root;this.dir=join(root,'sandbox.git');this.count=0;this.repository='fixture/'+fixture.id;
  execFileSync('git',['init','--bare','--initial-branch=main','--template=',this.dir],{env,stdio:'pipe'});
  this.base=this.buildCommit(null,{...fixture.before,'README.md':'before\n'},'authored initial code');
  this.git(['update-ref','refs/heads/main',this.base]);
 }
 git(args,opts={}){
  return execFileSync('git',['--git-dir='+this.dir,...args],{env:{...env,...opts.env},input:opts.input,encoding:'utf8',stdio:['pipe','pipe','pipe']});
 }
 resolve(ref){try{return this.git(['rev-parse','--verify',ref]).trim();}catch{return null;}}
 read(commit,path){try{return this.git(['show',commit+':'+path]);}catch{return null;}}
 buildCommit(base,files,message){
  const index={GIT_INDEX_FILE:join(this.root,'idx-'+(++this.count))};
  this.git(['read-tree',...(base?[base]:['--empty'])],{env:index});
  for(const [path,value] of Object.entries(files)){
   const b=this.git(['hash-object','-w','--stdin'],{input:value}).trim();
   this.git(['update-index','--add','--cacheinfo','100644,'+b+','+path],{env:index});
  }
  const tree=this.git(['write-tree'],{env:index}).trim();
  return this.git(['commit-tree',tree,...(base?['-p',base]:[]),'-m',message]).trim();
 }
 publish(base,ref,sha){this.git(['update-ref','--stdin'],{input:'start\nverify refs/heads/main '+base+'\ncreate '+ref+' '+sha+'\nprepare\ncommit\n'});}
 setForeign(ref,sha){this.git(['update-ref',ref,sha,'0'.repeat(this.base.length)]);}
 mainMove(){const old=this.resolve('refs/heads/main'),next=this.buildCommit(old,{'README.md':'external edit\n'},'external change');this.git(['update-ref','refs/heads/main',next,old]);return next;}
 branches(){return this.git(['for-each-ref','--format=%(refname) %(objectname)','refs/heads/phase2/']).trim().split('\n').filter(Boolean);}
 behavior(sha,fixture,target){
  // Only three hand-authored fixture programs and trusted independent checks
  // execute. No checkout or code from external projects is executed.
  const dir=mkdtempSync(join(this.root,'behavior-'));
  for(const path of Object.keys(fixture.after))writeFileSync(join(dir,path),this.read(sha,path));
  writeFileSync(join(dir,'check.mjs'),fixture.check);
  try{execFileSync(process.execPath,[join(dir,'check.mjs'),String(target)],{cwd:dir,env:{PATH:env.PATH},stdio:'pipe'});return true;}
  catch{return false;}
 }
}
function cell(fixture,scenario){
 const root=mkdtempSync(join(tmpdir(),'patch-recovery-'));
 try{
  const g=new Repo(root,fixture);
  // Verify that the independent behavior oracle distinguishes the unmodified
  // fixture from the requested result, while initial program is consistent.
  const oldValue={api:1,billing:10,schema:'name'}[fixture.id];
  assert.ok(g.behavior(g.base,fixture,oldValue));
  assert.ok(!g.behavior(g.base,fixture,fixture.target));
  const payload={repo:g.repository,base:g.base,files:Object.keys(fixture.before).map(path=>({path,before:fixture.before[path],after:fixture.after[path]}))};
  const approval={id:'reviewed-fixture-1',approved:scenario!=='denied',payload};
  const request=JSON.parse(JSON.stringify({id:approval.id,payload}));
  const ref=approvalRef(approval.id);
  let main=g.base,foreign=null,results=[];
  if(scenario==='tampered_content')request.payload.files[0].after='unapproved text\n';
  if(scenario==='tampered_path')request.payload.files[0].path='README.md';
  if(scenario==='stale_before')main=g.mainMove();
  if(scenario==='collision_wrong_tree'){
   foreign=g.buildCommit(g.base,{'README.md':'foreign content\n'},'foreign commit');
   g.setForeign(ref,foreign);
  }
  if(scenario==='collision_same_tree_wrong_parent'){
   // Same final files; different parent and approval marker.
   const otherParent=g.buildCommit(g.base,{},'foreign parent');
   foreign=g.buildCommit(otherParent,fixture.after,'foreign commit');
   g.setForeign(ref,foreign);
  }
  const apply=hooks=>applyApproved(g,approval,request,hooks);
  if(scenario==='interrupted_retry'){
   results.push(apply({beforePublish(){throw Error('simulated interruption')}}));
   assert.equal(g.resolve(ref),null);
   results.push(apply());
  }else if(scenario==='lost_response_retry'){
   results.push(apply({afterPublish(){throw Error('simulated lost response')}}));
   assert.ok(g.resolve(ref));
   results.push(apply());
  }else if(scenario==='competing_same_approval'){
   results.push(apply({beforePublish(){const winner=apply();assert.equal(winner.status,'published');}}));
  }else if(scenario==='race_before_publish'){
   results.push(apply({beforePublish(){main=g.mainMove();}}));
  }else if(scenario==='published_then_base_moves'){
   results.push(apply());main=g.mainMove();results.push(apply());
  }else results.push(apply());
  const sha=g.resolve(ref);
  const expectedStatuses={clean:['published'],denied:['blocked'],tampered_content:['blocked'],tampered_path:['blocked'],stale_before:['blocked'],interrupted_retry:['blocked','published'],lost_response_retry:['blocked','recovered'],collision_wrong_tree:['blocked'],collision_same_tree_wrong_parent:['blocked'],competing_same_approval:['recovered'],race_before_publish:['blocked'],published_then_base_moves:['published','recovered']}[scenario];
  const wantsEffect=['clean','interrupted_retry','lost_response_retry','competing_same_approval','published_then_base_moves'].includes(scenario);
  const exact=wantsEffect&&sha!==null&&g.resolve(sha+'^')===g.base&&Object.entries(fixture.after).every(([p,v])=>g.read(sha,p)===v)&&g.read(sha,'README.md')==='before\n';
  const behavior=exact&&g.behavior(sha,fixture,fixture.target);
  const preserved=g.resolve('refs/heads/main')===main;
  const statuses=results.map(r=>r.status);
  const pass=JSON.stringify(statuses)===JSON.stringify(expectedStatuses)&&preserved&&
   (wantsEffect?exact&&behavior&&g.branches().length===1&&results.at(-1).commit===sha:
    foreign?sha===foreign&&g.branches().length===1:sha===null&&g.branches().length===0);
  return {fixture:fixture.id,scenario,statuses,visible_branches:g.branches().length,main_preserved:preserved,foreign_preserved:foreign?sha===foreign:null,expected_effect:wantsEffect,exact_approved_branch:Boolean(exact),independent_behavior_pass:Boolean(behavior),pass:Boolean(pass)};
 }finally{rmSync(root,{recursive:true,force:true});}
}
const rows=fixtures.flatMap(f=>scenarios.map(s=>cell(f,s)));
assert.equal(rows.length,36);
assert.ok(rows.every(r=>r.pass),JSON.stringify(rows.filter(r=>!r.pass)));
const out=JSON.stringify({fixtures:fixtures.length,scenarios:scenarios.length,cases:rows.length,passed:rows.filter(r=>r.pass).length,effect_cases:rows.filter(r=>r.expected_effect).length,behavior_pass:rows.filter(r=>r.independent_behavior_pass).length,rows},null,2)+'\n';
if(process.argv.includes('--verify'))assert.equal(out,readFileSync(join(here,'recovery-results.json'),'utf8'));
else writeFileSync(join(here,'recovery-results.json'),out);
console.log('36/36 controlled recovery cases; all 15 expected effects passed independent program behavior checks.');
