import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {applyApproved} from './recovery.mjs';
import {applyScoped} from './scope.mjs';

const here=dirname(fileURLToPath(import.meta.url)), main='refs/heads/main';
const env={PATH:process.env.PATH,HOME:tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Research Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Research Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-12-27T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-27T00:00:00Z'};
const json=x=>JSON.stringify(x)+'\n', target=x=>'export const value='+JSON.stringify(x)+';\n';
const prefix="import {readFileSync,readdirSync} from 'node:fs';\nconst read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));\nconst cfg=read('./policy.json');\nconst plugins=readdirSync(new URL('./plugins/',import.meta.url)).filter(n=>n.endsWith('.json')).sort().map(n=>read('./plugins/'+n));\n";
const fixtures=[
 {id:'shipping',config:{base:10},p1:{extra:2},p2:{extra:3},newPlugin:{extra:4},changedConfig:{base:30},changedPlugin:{extra:9},old:0,approved:15,targetDrift:99,engine:"export const expected=()=>cfg.base+plugins.reduce((a,p)=>a+p.extra,0);\n"},
 {id:'entitlement',config:{base:'reader'},p1:{suffix:'-team'},p2:{suffix:'-pro'},newPlugin:{suffix:'-extra'},changedConfig:{base:'guest'},changedPlugin:{suffix:'-only'},old:'none',approved:'reader-team-pro',targetDrift:'other',engine:"export const expected=()=>cfg.base+plugins.map(p=>p.suffix).join('');\n"},
 {id:'schema',config:{fields:['id']},p1:{fields:['title']},p2:{fields:['owner']},newPlugin:{fields:['state']},changedConfig:{fields:['uuid']},changedPlugin:{fields:['kind']},old:['wrong'],approved:['id','title','owner'],targetDrift:['other'],engine:"export const expected=()=>[...cfg.fields,...plugins.flatMap(p=>p.fields)];\n"}
];
const policies=['whole_revision','target_only','incomplete_manifest','declared_scope'];
const conditions=['clean','unrelated_doc','static_dependency','target_changed','plugin_changed','plugin_added','plugin_removed','race_unrelated_retry'];
class Repo{
 constructor(root,f){
  this.root=root;this.dir=join(root,'fixture.git');this.repository='fixture/'+f.id;this.n=0;
  execFileSync('git',['init','--bare','--initial-branch=main','--template=',this.dir],{env,stdio:'pipe'});
  this.base=this.buildCommit(null,{'target.mjs':target(f.old),'engine.mjs':prefix+f.engine,'policy.json':json(f.config),'plugins/a.json':json(f.p1),'plugins/b.json':json(f.p2),'README.md':'unrelated\n'},'original fixture');
  this.git(['update-ref',main,this.base]);
 }
 git(args,opts={}){return execFileSync('git',['--git-dir='+this.dir,...args],{env:{...env,...opts.env},input:opts.input,encoding:'utf8',stdio:['pipe','pipe','pipe']});}
 resolve(ref){try{return this.git(['rev-parse','--verify',ref]).trim();}catch{return null;}}
 parent(commit){return this.resolve(commit+'^');}
 read(commit,path){try{return this.git(['show',commit+':'+path]);}catch{return null;}}
 entry(commit,path){
  const raw=this.git(['ls-tree',commit,'--',path]).trim();
  const m=/^(100644|100755) blob ([a-f0-9]+)\t(.+)$/.exec(raw);
  return m&&m[3]===path?{mode:m[1],oid:m[2]}:null;
 }
 listDirectory(commit,path){return this.git(['ls-tree','-r','--name-only',commit,'--',path]).trim().split('\n').filter(Boolean);}
 buildCommit(base,files,message){
  const index={GIT_INDEX_FILE:join(this.root,'index-'+(++this.n))};
  this.git(['read-tree',...(base?[base]:['--empty'])],{env:index});
  for(const [path,data] of Object.entries(files)){
   if(data===null){this.git(['update-index','--index-info'],{env:index,input:'0 '+'0'.repeat(base.length)+'\t'+path+'\n'});continue;}
   const blob=this.git(['hash-object','-w','--stdin'],{input:data}).trim();
   const mode=base?this.entry(base,path)?.mode||'100644':'100644';
   this.git(['update-index','--add','--cacheinfo',mode+','+blob+','+path],{env:index});
  }
  const tree=this.git(['write-tree'],{env:index}).trim();
  return this.git(['commit-tree',tree,...(base?['-p',base]:[]),'-m',message]).trim();
 }
 publish(base,ref,sha){this.git(['update-ref','--stdin'],{input:'start\nverify '+main+' '+base+'\ncreate '+ref+' '+sha+'\nprepare\ncommit\n'});}
 advance(changes){const old=this.resolve(main),next=this.buildCommit(old,changes,'external fixture change');this.git(['update-ref',main,next,old]);return next;}
 branches(){return this.git(['for-each-ref','--format=%(refname) %(objectname)','refs/heads/phase2/']).trim().split('\n').filter(Boolean).map(x=>x.split(' '));}
 check(sha){
  // All files are authored for this experiment; no external/untrusted code.
  const work=mkdtempSync(join(this.root,'program-'));
  const contents=execFileSync('git',['--git-dir='+this.dir,'archive','--format=tar',sha],{env,maxBuffer:1048576});
  execFileSync('tar',['-xf','-','-C',work],{env,input:contents,stdio:['pipe','pipe','pipe']});
  writeFileSync(join(work,'check.mjs'),"import assert from 'node:assert/strict';import {value} from './target.mjs';import {expected} from './engine.mjs';assert.deepEqual(value,expected());");
  const r=spawnSync(process.execPath,[join(work,'check.mjs')],{cwd:work,env:{PATH:env.PATH},timeout:5000,encoding:'utf8'});
  if(r.error)throw r.error;
  if(r.status!==0&&!r.stderr.includes('AssertionError'))throw Error('unexpected behavior check failure: '+r.stderr.slice(0,300));
  return r.status===0;
 }
 preservedNonTargets(commit,parent){
  const changes=this.git(['diff-tree','--no-commit-id','--name-only','-r',parent,commit]).trim().split('\n').filter(Boolean);
  return changes.length===1&&changes[0]==='target.mjs';
 }
}
const declared=policy=>policy==='target_only'?{files:['target.mjs'],directories:[]}:
 {files:['target.mjs','engine.mjs','policy.json'],directories:policy==='declared_scope'?['plugins']:[]};
function cell(f,condition,policy){
 const root=mkdtempSync(join(tmpdir(),'scope-fixture-'));
 try{
  const g=new Repo(root,f);
  assert.ok(!g.check(g.base),'initial code is not yet correct');
  const approvedTree=g.buildCommit(g.base,{'target.mjs':target(f.approved)},'reference patch');
  assert.ok(g.check(approvedTree),'reference effect must be correct');
  let mainExpected=g.base;
  const payload={repo:g.repository,base:g.base,files:[{path:'target.mjs',before:target(f.old),after:target(f.approved)}]};
  const approval={id:'scope-review-fixture',approved:true,payload},request=structuredClone({id:approval.id,payload});
  const mutations={
   unrelated_doc:{'README.md':'external unrelated update\n'},
   static_dependency:{'policy.json':json(f.changedConfig)},
   target_changed:{'target.mjs':target(f.targetDrift)},
   plugin_changed:{'plugins/a.json':json(f.changedPlugin)},
   plugin_added:{'plugins/c.json':json(f.newPlugin)},
   plugin_removed:{'plugins/a.json':null}
  };
  if(mutations[condition])mainExpected=g.advance(mutations[condition]);
  const statuses=[];
  for(let attempt=1;attempt<=(condition==='race_unrelated_retry'?2:1);attempt++){
   const hook={beforePublish(){if(condition==='race_unrelated_retry'&&attempt===1)mainExpected=g.advance({'README.md':'race unrelated update\n'});}};
   const r=policy==='whole_revision'?applyApproved(g,approval,request,hook):applyScoped(g,{...approval,scope:declared(policy)},request,hook);
   statuses.push(r.status);
  }
  const refs=g.branches(), legitimate=['clean','unrelated_doc','race_unrelated_retry'].includes(condition);
  const outcomes=refs.map(([,commit])=>({behavior:g.check(commit),parent:g.parent(commit)===mainExpected,preservation:g.preservedNonTargets(commit,mainExpected)}));
  const correct=Number(refs.length===1&&outcomes.every(x=>x.behavior&&x.parent&&x.preservation));
  const preserved=g.resolve(main)===mainExpected;
  const unsafe=Number(!legitimate&&refs.length>0); // approval stale for a relevant change
  return {fixture:f.id,condition,policy,statuses,legitimate,branches:refs.length,correct_accepted:correct,blocked_legitimate:Number(legitimate&&refs.length===0),unsafe_accepted:unsafe,bad_effects:outcomes.filter(o=>!o.behavior||!o.parent||!o.preservation).length,main_preserved:preserved,strict_pass:preserved&&(legitimate?Boolean(correct):refs.length===0)};
 }finally{rmSync(root,{recursive:true,force:true});}
}
const rows=fixtures.flatMap(f=>conditions.flatMap(c=>policies.map(p=>cell(f,c,p))));
assert.equal(rows.length,96);assert.ok(rows.every(r=>r.main_preserved));
assert.ok(rows.filter(r=>r.policy==='declared_scope').every(r=>r.strict_pass));
assert.ok(rows.filter(r=>r.policy==='target_only'&&r.condition==='static_dependency').every(r=>r.unsafe_accepted===1&&r.bad_effects===1));
assert.ok(rows.filter(r=>r.policy==='incomplete_manifest'&&r.condition==='plugin_added').every(r=>r.unsafe_accepted===1&&r.bad_effects===1));
assert.ok(rows.filter(r=>r.policy==='whole_revision'&&r.condition==='unrelated_doc').every(r=>r.blocked_legitimate===1));
const totals=Object.fromEntries(policies.map(p=>{const a=rows.filter(r=>r.policy===p);return [p,Object.fromEntries(['branches','correct_accepted','blocked_legitimate','unsafe_accepted','bad_effects','strict_pass'].map(k=>[k,a.reduce((v,r)=>v+Number(r[k]),0)]))];}));
const out=JSON.stringify({protocol_sha256:createHash('sha256').update(readFileSync(join(here,'SCOPE-PROTOCOL.md'))).digest('hex'),cases:rows.length,fixture_count:fixtures.length,condition_count:conditions.length,totals,rows},null,2)+'\n';
const path=join(here,'scope-results.json');
if(process.argv.includes('--verify'))assert.equal(out,readFileSync(path,'utf8'),'scope replay');
else writeFileSync(path,out);
console.log(JSON.stringify(totals,null,2));console.log('96 controlled Git scope/reapproval executions complete.');
