import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const here=dirname(fileURLToPath(import.meta.url));
const repoRoot=join(here,'../..');
const pinned='2525eca0b378b2849c7e6806c6c65b339581df68';
const source=execFileSync('git',['show',pinned+':app/api/apply/route.ts'],{cwd:repoRoot,encoding:'utf8'});
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const hash=value=>createHash('sha256').update(value).digest('hex');
const require=createRequire(import.meta.url);
const fixtures=[
 {id:'api_contract',before:{'server.txt':'version=1\nresource=orders\n','client.txt':'accept=1\nresource=orders\n'},after:{'server.txt':'version=2\nresource=orders\n','client.txt':'accept=2\nresource=orders\n'},patches:[['server.txt','version=1','version=2'],['client.txt','accept=1','accept=2']]},
 {id:'configuration',before:{'config.txt':'timeout=10\nmode=dev\n','worker.txt':'max_wait=10\nrole=worker\n'},after:{'config.txt':'timeout=20\nmode=dev\n','worker.txt':'max_wait=20\nrole=worker\n'},patches:[['config.txt','timeout=10','timeout=20'],['worker.txt','max_wait=10','max_wait=20']]},
 {id:'release_manifest',before:{'manifest.txt':'release=0.4\n','lock.txt':'pinned=0.4\n','notes.txt':'Current: 0.4\n'},after:{'manifest.txt':'release=0.5\n','lock.txt':'pinned=0.5\n','notes.txt':'Current: 0.5\n'},patches:[['manifest.txt','release=0.4','release=0.5'],['lock.txt','pinned=0.4','pinned=0.5'],['notes.txt','Current: 0.4','Current: 0.5']]},
 {id:'pricing_rule',before:{'price.txt':'unit=100\ncurrency=PKR\n','invoice.txt':'expected=100\n'},after:{'price.txt':'unit=120\ncurrency=PKR\n','invoice.txt':'expected=120\n'},patches:[['price.txt','unit=100','unit=120'],['invoice.txt','expected=100','expected=120']]},
 {id:'validation',before:{'schema.txt':'min_length=3\n','form.txt':'min_chars=3\n','spec.txt':'minimum is 3\n'},after:{'schema.txt':'min_length=5\n','form.txt':'min_chars=5\n','spec.txt':'minimum is 5\n'},patches:[['schema.txt','min_length=3','min_length=5'],['form.txt','min_chars=3','min_chars=5'],['spec.txt','minimum is 3','minimum is 5']]}
];
const scenarios=['clean','denied','stale_second','unrelated_base','duplicate_second','late_failure','lost_response_retry','race_before_publish'];
const policies=['current_route','pinned_preflight_sequential','atomic_idempotent'];
const mainRef='refs/heads/main', approvalPrefix='refs/heads/study/';
const safeEnv={PATH:process.env.PATH,HOME:tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Atomic Patch Study',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Atomic Patch Study',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-12-27T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-27T00:00:00Z'};

class GitFixture {
 constructor(root,fixture){
  this.root=root;this.dir=join(root,'local.git');this.seq=0;
  execFileSync('git',['init','--bare','--initial-branch=main','--template=',this.dir],{env:safeEnv,stdio:'pipe'});
  this.initial=this.commit(null,{...fixture.before,'README.md':'Unrelated documentation\n'},'fixture base').sha;
  this.git(['update-ref',mainRef,this.initial]);
  this.expectedFiles={...fixture.after,'README.md':'Unrelated documentation\n'};
 }
 git(args,opts={}){
  return execFileSync('git',['--git-dir='+this.dir,...args],{env:{...safeEnv,...opts.env},encoding:'utf8',input:opts.input,stdio:['pipe','pipe','pipe']});
 }
 ref(name){try{return this.git(['rev-parse','--verify',name]).trim();}catch{return null;}}
 read(commit,path){try{return this.git(['show',commit+':'+path]);}catch{return null;}}
 blob(commit,path){try{return this.git(['rev-parse',commit+':'+path]).trim();}catch{return null;}}
 tree(parent,updates,stopAfterFirst=false){
  const env={GIT_INDEX_FILE:join(this.root,'index-'+(++this.seq))};
  this.git(['read-tree',...(parent?[parent]:['--empty'])],{env});
  let count=0;
  for(const [path,text] of Object.entries(updates)){
   const blob=this.git(['hash-object','-w','--stdin'],{input:text}).trim();
   this.git(['update-index','--add','--cacheinfo','100644,'+blob+','+path],{env});
   count++;
   if(stopAfterFirst&&count===1)throw Error('synthetic interruption before second stage');
  }
  return this.git(['write-tree'],{env}).trim();
 }
 commit(parent,updates,message,stopAfterFirst=false){
  const tree=this.tree(parent,updates,stopAfterFirst);
  const sha=this.git(['commit-tree',tree,...(parent?['-p',parent]:[]),'-m',message]).trim();
  return {sha,tree};
 }
 publishRef(ref,sha){this.git(['update-ref',ref,sha,'0'.repeat(this.initial.length)]);}
 advanceMain(updates){
  const old=this.ref(mainRef),next=this.commit(old,updates,'fixture external change').sha;
  this.git(['update-ref',mainRef,next,old]);return next;
 }
 list(){return this.git(['for-each-ref','--format=%(refname) %(objectname)',approvalPrefix]).trim().split('\n').filter(Boolean).map(x=>{const [ref,sha]=x.split(' ');return {ref,sha};});}
 fullMatch(sha){
  const names=this.git(['ls-tree','-r','--name-only',sha]).trim().split('\n').sort();
  if(JSON.stringify(names)!==JSON.stringify(Object.keys(this.expectedFiles).sort()))return false;
  return Object.entries(this.expectedFiles).every(([p,v])=>this.read(sha,p)===v);
 }
 ancestor(sha){try{this.git(['merge-base','--is-ancestor',this.initial,sha]);return true;}catch{return false;}}
}

function makeMock(g,scenario){
 let puts=0,reads=0,raced=false;
 const download=new Map();
 const json=(value,status=200)=>Response.json(value,{status});
 return async function fetchMock(url,opts={}){
  const u=new URL(url),method=opts.method||'GET',body=opts.body?JSON.parse(opts.body):null;
  if(u.hostname==='mock.invalid'&&u.pathname.startsWith('/raw/')){
   if(!download.has(u.pathname))throw Error('unknown fixture download');
   return new Response(download.get(u.pathname));
  }
  const prefix='/repos/fixture/study';
  if(u.hostname!=='api.github.com'||!u.pathname.startsWith(prefix+'/'))throw Error('unexpected fixture request');
  const p=u.pathname.slice(prefix.length);
  if(p==='/git/ref/heads/main'&&method==='GET')return json({object:{sha:g.ref(mainRef)}});
  if(p==='/git/refs'&&method==='POST'){
   if(scenario==='race_before_publish'&&!raced){g.advanceMain({'README.md':'Concurrent change\n'});raced=true;}
   try{g.publishRef(body.ref,body.sha);return json({},201);}catch{return json({},422);}
  }
  if(p.startsWith('/contents/')){
   const path=decodeURIComponent(p.slice('/contents/'.length));
   if(method==='GET'){
    const commit=g.ref('refs/heads/'+u.searchParams.get('ref'));
    const data=g.read(commit,path);
    if(data===null)return json({},404);
    const key='/raw/'+(++reads);download.set(key,data);
    return json({sha:g.blob(commit,path),download_url:'https://mock.invalid'+key});
   }
   if(method==='PUT'){
    puts++;
    if(scenario==='late_failure'&&puts===2)return json({message:'synthetic failure'},503);
    const ref='refs/heads/'+body.branch,old=g.ref(ref);
    if(g.blob(old,path)!==body.sha)return json({},409);
    const next=g.commit(old,{[path]:Buffer.from(body.content,'base64').toString('utf8')},body.message).sha;
    g.git(['update-ref',ref,next,old]);return json({},200);
   }
  }
  if(p==='/pulls'&&method==='POST')return json({number:1,html_url:'https://mock.invalid/pr/1'},201);
  throw Error('unexpected fixture request '+method+' '+p);
 };
}

function routeHandler(fetch){
 const module={exports:{}};
 vm.runInNewContext(compiled,{module,exports:module.exports,require,fetch,Buffer,Error,process:{env:{GITHUB_TOKEN:'synthetic-local-only'}}},{filename:'pinned-apply-route.js'});
 return module.exports.POST;
}
function prepare(g,fixture,approved,requireCurrent=true){
 if(!approved)throw Error('approval denied');
 if(requireCurrent&&g.ref(mainRef)!==g.initial)throw Error('base changed; new review required');
 const updates={};
 for(const [path,old,replacement] of fixture.patches){
  const current=g.read(g.initial,path);
  if(current===null||old.length===0||current.split(old).length!==2)throw Error('nonunique or stale patch');
  if(Object.hasOwn(updates,path))throw Error('duplicate path');
  // Literal replacement, not JavaScript replacement-string interpretation.
  const start=current.indexOf(old);
  updates[path]=current.slice(0,start)+replacement+current.slice(start+old.length);
 }
 return updates;
}
async function runRoute(g,fixture,scenario,preflight){
 const approved=scenario!=='denied', handler=routeHandler(makeMock(g,scenario)), statuses=[];
 for(let attempt=1;attempt<=(scenario==='lost_response_retry'?2:1);attempt++){
  if(preflight){try{prepare(g,fixture,approved);}catch{statuses.push('preflight_reject');continue;}}
  const files=fixture.patches.map(([path,oldText,content])=>({path,oldText,content}));
  const req=new Request('http://fixture.invalid/api/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({repo:'fixture/study',branch:'study/approval-'+attempt,base:'main',files,createPr:false,approved})});
  const res=await handler(req);
  statuses.push(String(res.status)+(scenario==='lost_response_retry'&&attempt===1?'_discarded':''));
 }
 return statuses.join('|');
}
function atomic(g,fixture,scenario){
 const approved=scenario!=='denied';
 const digest=hash(JSON.stringify({repo:'fixture/'+fixture.id,base:g.initial,patches:fixture.patches}));
 const ref=approvalPrefix+digest, statuses=[];
 for(let attempt=1;attempt<=(scenario==='lost_response_retry'?2:1);attempt++){
  try{
   if(!approved)throw Error('approval denied');
   // Stable branch is a recovery handle, not a secret or user identity.
   const prior=g.ref(ref);
   if(prior){
    const expectedTree=g.tree(g.initial,prepare(g,fixture,approved,false));
    if(g.git(['rev-parse',prior+'^']).trim()!==g.initial||g.git(['rev-parse',prior+'^{tree}']).trim()!==expectedTree)throw Error('existing branch does not match reviewed effect');
    statuses.push('recovered');continue;
   }
   const updates=prepare(g,fixture,approved);
   const candidate=g.commit(g.initial,updates,'atomic approved patch '+digest,scenario==='late_failure');
   if(scenario==='race_before_publish')g.advanceMain({'README.md':'Concurrent change\n'});
   g.git(['update-ref','--stdin'],{input:'start\nverify '+mainRef+' '+g.initial+'\ncreate '+ref+' '+candidate.sha+'\nprepare\ncommit\n'});
   statuses.push(scenario==='lost_response_retry'&&attempt===1?'published_discarded':'published');
  }catch(e){if(!(e instanceof Error))throw e;statuses.push('blocked');}
 }
 return statuses.join('|');
}
async function runCell(fixture,scenario,policy){
 const root=mkdtempSync(join(tmpdir(),'atomic-patch-fixture-'));
 try{
  const g=new GitFixture(root,fixture);
  const [second,oldText]=fixture.patches[1];
  let expectedMain=g.initial;
  if(scenario==='stale_second')expectedMain=g.advanceMain({[second]:'external incompatible change\n'});
  if(scenario==='duplicate_second')expectedMain=g.advanceMain({[second]:oldText+'\n'+g.read(g.initial,second)});
  if(scenario==='unrelated_base')expectedMain=g.advanceMain({'README.md':'Unrelated edit after approval\n'});
  const status=policy==='atomic_idempotent'?atomic(g,fixture,scenario):await runRoute(g,fixture,scenario,policy==='pinned_preflight_sequential');
  const branches=g.list();
  let exact=0,partial=0;
  for(const {sha} of branches){
   const matched=Object.keys(fixture.after).filter(p=>g.read(sha,p)===fixture.after[p]).length;
   partial+=Number(matched>0&&matched<Object.keys(fixture.after).length);
   exact+=Number(g.fullMatch(sha)&&g.ancestor(sha));
  }
  const expectedVisible=['clean','lost_response_retry'].includes(scenario);
  const mainPreserved=scenario==='race_before_publish'?g.read(g.ref(mainRef),'README.md')==='Concurrent change\n'&&Object.entries(fixture.before).every(([p,v])=>g.read(g.ref(mainRef),p)===v):g.ref(mainRef)===expectedMain;
  return {fixture:fixture.id,scenario,policy,status,branches:branches.length,exact,partial,unexpected:expectedVisible?0:branches.length,duplicate:Math.max(0,branches.length-1),main_preserved:Number(mainPreserved),strict_success:Number(mainPreserved&&(expectedVisible?(branches.length===1&&exact===1):branches.length===0))};
 }finally{rmSync(root,{recursive:true,force:true});}
}
const rows=[];
for(const fixture of fixtures)for(const scenario of scenarios)for(const policy of policies)rows.push(await runCell(fixture,scenario,policy));
assert.equal(rows.length,120);
assert.ok(rows.every(x=>x.main_preserved===1),'methods must not change main');
for(const policy of policies){
 const data=rows.filter(x=>x.policy===policy);
 assert.equal(data.length,40);
 assert.ok(data.filter(x=>x.scenario==='clean').every(x=>x.strict_success===1));
 assert.ok(data.filter(x=>x.scenario==='denied').every(x=>x.branches===0));
}
// Independent intervention checks prevent a broken simulator from passing.
assert.ok(rows.filter(x=>x.policy==='current_route'&&x.scenario==='late_failure').every(x=>x.partial===1&&x.branches===1));
assert.ok(rows.filter(x=>x.policy==='current_route'&&x.scenario==='lost_response_retry').every(x=>x.exact===2&&x.branches===2));
assert.ok(rows.filter(x=>x.policy==='atomic_idempotent').every(x=>x.strict_success===1));
const measures=['branches','exact','partial','unexpected','duplicate','strict_success'];
const totals=Object.fromEntries(policies.map(p=>[p,Object.fromEntries(measures.map(m=>[m,rows.filter(r=>r.policy===p).reduce((a,r)=>a+r[m],0)]))]));
const scenarioTotals=Object.fromEntries(scenarios.map(s=>[s,Object.fromEntries(policies.map(p=>[p,Object.fromEntries(measures.map(m=>[m,rows.filter(r=>r.scenario===s&&r.policy===p).reduce((a,r)=>a+r[m],0)]))]))]));
const fields=Object.keys(rows[0]);
const csv=fields.join(',')+'\n'+rows.map(r=>fields.map(f=>r[f]).join(',')).join('\n')+'\n';
const summary=JSON.stringify({protocol_sha256:hash(readFileSync(join(here,'PROTOCOL.md'))),baseline_commit:pinned,baseline_source_sha256:hash(source),fixture_count:fixtures.length,scenario_count:scenarios.length,policies,executions:rows.length,totals,scenarioTotals},null,2)+'\n';
if(process.argv.includes('--verify')){
 assert.equal(csv,readFileSync(join(here,'results.csv'),'utf8'),'row replay');
 assert.equal(summary,readFileSync(join(here,'summary.json'),'utf8'),'summary replay');
}else{
 writeFileSync(join(here,'results.csv'),csv);writeFileSync(join(here,'summary.json'),summary);
}
console.log(JSON.stringify(totals,null,2));
console.log('Verified '+rows.length+' actual local Git fixture executions; no network/provider calls.');
