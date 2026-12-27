/** Phase 3: real pinned user project maintenance work, no published source copy.
 * Requires local source Git repositories; all Git effects happen in temp bare repos.
 */
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,mkdirSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {applyApproved} from './recovery.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const manifestRaw=readFileSync(join(here,'external-tasks.json'));
const spec=JSON.parse(manifestRaw);
const arg=process.argv.indexOf('--sources');
if(arg<0||!process.argv[arg+1])throw Error('Usage: node external-study.mjs --sources /path/to/local/project-folders [--verify]');
const sources=resolve(process.argv[arg+1]);
const env={PATH:process.env.PATH,HOME:tmpdir(),GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_AUTHOR_NAME:'Research Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Research Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid',GIT_AUTHOR_DATE:'2026-12-27T00:00:00Z',GIT_COMMITTER_DATE:'2026-12-27T00:00:00Z'};
const main='refs/heads/main', prefix='refs/heads/phase2/', nativePrefix='refs/heads/native/';
const sha256=x=>createHash('sha256').update(x).digest('hex');
const networkGuard=`# Python-level network guard; not a claim of OS isolation.
import socket
def guard(fn):
    def checked(self,*a,**kw):
        if self.family in (socket.AF_INET, socket.AF_INET6):
            raise RuntimeError("network denied in offline research test")
        return fn(self,*a,**kw)
    return checked
for name in ("connect","connect_ex","sendto"):
    setattr(socket.socket,name,guard(getattr(socket.socket,name)))
`;
function runGit(cwd,args,opts={}){
 return execFileSync('git',args,{cwd,env:{...env,...opts.env},encoding:'utf8',input:opts.input,stdio:['pipe','pipe','pipe']});
}
function verifySource(t,path){
 const origin=runGit(path,['remote','get-url','origin']).trim().replace(/\.git$/,'');
 assert.ok(origin===('https://github.com/'+t.repository)||origin===('git@github.com:'+t.repository), 'source identity mismatch: '+t.id);
 assert.equal(runGit(path,['rev-parse',t.fix+'^']).trim(),t.base);
 assert.equal(runGit(path,['cat-file','-t',t.base]).trim(),'commit');
 const raw=runGit(path,['diff-tree','--no-commit-id','--name-status','-r',t.fix]).trim().split('\n');
 const changed=raw.map(line=>{const [status,name]=line.split('\t');assert.equal(status,'M','only existing files in phase 3');return name;});
 assert.ok(changed.length>=2&&t.testFiles.every(name=>changed.includes(name)));
 return changed;
}
class Local {
 constructor(root,t,source){
  this.root=root;this.dir=join(root,'fixture.git');this.n=0;this.repository=t.repository;this.base=t.base;this.fix=t.fix;
  runGit(root,['init','--bare','--initial-branch=main','--template=',this.dir]);
  this.git(['fetch','--no-tags','--no-write-fetch-head',source,t.base,t.fix]);
  this.git(['update-ref',main,t.base]);
 }
 git(args,opts={}){return runGit(this.root,['--git-dir='+this.dir,...args],opts);}
 resolve(ref){try{return this.git(['rev-parse','--verify',ref]).trim();}catch{return null;}}
 read(commit,path){
  // Use byte roundtrip to avoid an unnoticed lossy UTF-8 conversion.
  const b=execFileSync('git',['--git-dir='+this.dir,'show',commit+':'+path],{env,stdio:['pipe','pipe','pipe']});
  const text=b.toString('utf8');assert.ok(Buffer.from(text,'utf8').equals(b));
  return text;
 }
 buildCommit(base,files,message){
  const index={GIT_INDEX_FILE:join(this.root,'idx-'+(++this.n))};
  this.git(['read-tree',base],{env:index});
  for(const [path,value] of Object.entries(files)){
   const b=this.git(['hash-object','-w','--stdin'],{input:value}).trim();
   const mode=this.git(['ls-tree',base,'--',path]).split(' ')[0];assert.equal(mode,'100644');
   this.git(['update-index','--add','--cacheinfo',mode+','+b+','+path],{env:index});
  }
  const tree=this.git(['write-tree'],{env:index}).trim();
  return this.git(['commit-tree',tree,'-p',base,'-m',message]).trim();
 }
 publish(base,ref,sha){this.git(['update-ref','--stdin'],{input:'start\nverify '+main+' '+base+'\ncreate '+ref+' '+sha+'\nprepare\ncommit\n'});}
 advance(){
  const old=this.resolve(main),next=this.buildCommit(old,{'README.md':this.read(old,'README.md')+'\nResearch external-change marker.\n'},'simulated unrelated revision');
  this.git(['update-ref',main,next,old]);return next;
 }
 cherryPick(){
  const dir=join(this.root,'wt-'+(++this.n));
  this.git(['worktree','add','--detach',dir,this.base]);
  try{
   runGit(dir,['-c','commit.gpgsign=false','cherry-pick',this.fix]);
   const sha=runGit(dir,['rev-parse','HEAD']).trim();
   assert.equal(this.resolve(sha+'^'),this.base);
   assert.equal(this.resolve(sha+'^{tree}'),this.resolve(this.fix+'^{tree}'));
   return sha;
  }finally{this.git(['worktree','remove','--force',dir]);}
 }
 branches(){
  return this.git(['for-each-ref','--format=%(refname) %(objectname)',prefix,nativePrefix]).trim().split('\n').filter(Boolean).map(s=>s.split(' '));
 }
 exact(sha){return this.resolve(sha+'^')===this.base&&this.resolve(sha+'^{tree}')===this.resolve(this.fix+'^{tree}');}
 check(sha,t,overlay=false){
  const root=mkdtempSync(join(this.root,'oracle-')),dir=join(root,'source'),guard=join(root,'guard');
  mkdirSync(dir);mkdirSync(guard);writeFileSync(join(guard,'sitecustomize.py'),networkGuard);
  // Pinned project snapshot only; check all entries before extracting.
  const listing=this.git(['ls-tree','-r',sha]).trim().split('\n');
  for(const line of listing)assert.ok(/^(100644|100755) blob [a-f0-9]+\t[^\n]+$/.test(line),'non-regular tree entry');
  const archive=execFileSync('git',['--git-dir='+this.dir,'archive','--format=tar',sha],{env, maxBuffer:64*1024*1024});
  execFileSync('tar',['-xf','-','-C',dir],{input:archive,env,stdio:['pipe','pipe','pipe']});
  if(overlay)for(const path of t.testFiles)writeFileSync(join(dir,path),this.read(t.fix,path));
  const p=spawnSync('python3',t.testArgs,{cwd:dir,timeout:45000,encoding:'utf8',env:{PATH:env.PATH,HOME:root,TMPDIR:root,PYTHONPATH:guard+(process.platform==='win32'?';':':')+dir,PYTHONNOUSERSITE:'1',PYTHONDONTWRITEBYTECODE:'1',LANG:'C.UTF-8'},maxBuffer:3*1024*1024});
  if(p.error)throw p.error;
  const output=(p.stdout||'')+(p.stderr||'');
  const found=output.match(/Ran (\d+) tests? in/);
  const result={tests:found?Number(found[1]):0,exit:p.status,assertionFailures:(output.match(/^FAIL: /gm)||[]).length,errors:(output.match(/^ERROR: /gm)||[]).length};
  if(!result.tests||result.errors||p.status===null){console.error(t.id,output.slice(-2500));throw Error('invalid regression run');}
  return result;
 }
}
function execute(t,source,changed,condition,method){
 const root=mkdtempSync(join(tmpdir(),'phase3-'));
 try{
  const g=new Local(root,t,source);
  const payload={repo:t.repository,base:t.base,files:changed.map(path=>({path,before:g.read(t.base,path),after:g.read(t.fix,path)}))};
  const approval={id:'approved-real-patch',approved:condition!=='denied',payload},request=structuredClone({id:approval.id,payload});
  let mainExpected=condition==='stale_before'?g.advance():t.base,statuses=[];
  const attemptCount=['prepublish_interrupt_retry','lost_ack_retry'].includes(condition)?2:1;
  for(let i=1;i<=attemptCount;i++){
   const hooks={beforePublish(){
    if(condition==='prepublish_interrupt_retry'&&i===1)throw Error('scripted failure before ref');
    if(condition==='main_moves_before_publication')mainExpected=g.advance();
   },afterPublish(){if(condition==='lost_ack_retry'&&i===1)throw Error('scripted lost acknowledgement');}};
   if(method==='approval_bound_atomic_recovery'){
    const result=applyApproved(g,approval,request,hooks);statuses.push(result.status);
   }else{
    try{
     if(!approval.approved||g.resolve(main)!==t.base)throw Error('review required');
     const sha=g.cherryPick();
     hooks.beforePublish();
     g.publish(t.base,nativePrefix+'attempt-'+i,sha);
     hooks.afterPublish();
     statuses.push('published');
    }catch{statuses.push('blocked');}
   }
  }
  const branches=g.branches();
  const exact=branches.filter(([,sha])=>g.exact(sha));
  const shouldEffect=['clean','prepublish_interrupt_retry','lost_ack_retry'].includes(condition);
  let regressionChecks=0;
  for(const [,sha] of exact){
   const r=g.check(sha,t);assert.equal(r.exit,0);assert.equal(r.assertionFailures,0);regressionChecks+=r.tests;
  }
  const mainPreserved=g.resolve(main)===mainExpected;
  assert.ok(mainPreserved,'unexpected main mutation');
  return {task:t.id,condition,method,statuses,branches:branches.length,exact:exact.length,main_preserved:mainPreserved,regression_checks_passed:regressionChecks,strict_pass:mainPreserved&&(shouldEffect?branches.length===1&&exact.length===1:branches.length===0)};
 }finally{rmSync(root,{recursive:true,force:true});}
}
const baselines=[],rows=[];
for(const t of spec.tasks){
 const source=join(sources,t.localFolder);assert.ok(existsSync(source));
 const changed=verifySource(t,source);
 const root=mkdtempSync(join(tmpdir(),'phase3-baseline-'));
 try{
  const g=new Local(root,t,source);
  const before=g.check(t.base,t,true),after=g.check(t.fix,t);
  assert.notEqual(before.exit,0,'baseline must fail actual tests');assert.ok(before.assertionFailures>0,'not an assertion failure');
  assert.equal(after.exit,0);assert.equal(after.assertionFailures,0);
  assert.equal(before.tests,after.tests);
  baselines.push({task:t.id,changedFiles:changed,base:t.base,fix:t.fix,base_tree:g.resolve(t.base+'^{tree}'),fix_tree:g.resolve(t.fix+'^{tree}'),baseline:before,fixed:after});
 }finally{rmSync(root,{recursive:true,force:true});}
 for(const condition of spec.conditions)for(const method of spec.methods)rows.push(execute(t,source,changed,condition,method));
}
assert.equal(rows.length,spec.tasks.length*spec.conditions.length*spec.methods.length);
const totals=Object.fromEntries(spec.methods.map(m=>{const a=rows.filter(x=>x.method===m);return [m,{cases:a.length,strict_pass:a.filter(x=>x.strict_pass).length,branches:a.reduce((v,x)=>v+x.branches,0),exact:a.reduce((v,x)=>v+x.exact,0),duplicate:a.reduce((v,x)=>v+Math.max(0,x.branches-1),0),regression_checks_passed:a.reduce((v,x)=>v+x.regression_checks_passed,0)}]}));
assert.ok(rows.every(x=>x.main_preserved));
assert.ok(rows.filter(x=>x.method==='approval_bound_atomic_recovery').every(x=>x.strict_pass));
const out=JSON.stringify({manifest_sha256:sha256(manifestRaw),tasks:baselines,rows,totals},null,2)+'\n';
const target=join(here,'external-results.json');
if(process.argv.includes('--verify'))assert.equal(out,readFileSync(target,'utf8'),'phase 3 exact replay');
else writeFileSync(target,out);
console.log(JSON.stringify(totals,null,2));console.log('All 3 real project regressions failed baseline and passed pinned fix.');
