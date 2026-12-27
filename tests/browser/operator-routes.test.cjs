// Real local HTTP entrypoints; no upstream network or valid provider keys.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const net=require('node:net');
const {once}=require('node:events');
const token='a1'.repeat(32), wrong='b2'.repeat(32);
async function server(configured,fn){
  const listener=net.createServer();
  listener.listen(0,'127.0.0.1');
  await once(listener,'listening');
  const port=listener.address().port;
  await new Promise((resolve,reject)=>listener.close(e=>e?reject(e):resolve()));
  const origin='http://127.0.0.1:'+port;
  const p=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p',String(port)],{
    stdio:['ignore','pipe','pipe'],env:{...process.env,REPOPILOT_OPERATOR_TOKEN:configured,GEMINI_API_KEY:'synthetic-invalid-key',GITHUB_TOKEN:'synthetic-invalid-token',NEXT_TELEMETRY_DISABLED:'1'}
  });
  let output='';
  p.stdout.on('data',d=>{output=(output+d).slice(-3000)});
  p.stderr.on('data',d=>{output=(output+d).slice(-3000)});
  try{
    for(let i=0;i<200;i++){
      try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
      if(p.exitCode!==null||i===199)throw Error('Server did not start: '+output);
      await new Promise(r=>setTimeout(r,100));
    }
    await fn(origin);
  }finally{if(p.exitCode===null){p.kill();await once(p,'exit');}}
}
const paths=['/api/agent','/api/propose','/api/apply'];
const post=(origin,path,body,auth)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},body});
test('real credential-backed routes fail closed before parsing or contacting providers',async()=>{
  await server('',async origin=>{
    for(const path of paths){
      const r=await post(origin,path,'not JSON','Bearer '+token);
      assert.equal(r.status,503);
      assert.equal(r.headers.get('cache-control'),'no-store');
      assert.match((await r.json()).error,/privileged operations are disabled/);
    }
    const config=(await (await fetch(origin+'/api/health')).json()).configuration;
    assert.equal(config.operatorAccess,false);
  });
  await server(token,async origin=>{
    const health=await (await fetch(origin+'/api/health')).json();
    assert.equal(health.configuration.operatorAccess,true);
    assert.ok(!JSON.stringify(health).includes(token));
    for(const path of paths){
      for(const auth of [undefined,'Bearer '+wrong]){
        const r=await post(origin,path,'not JSON',auth);
        assert.equal(r.status,401);assert.equal(r.headers.get('cache-control'),'no-store');
      }
      // Authenticated *invalid* input is allowed to reach validation only. No
      // valid provider or GitHub operation is requested in this test.
      const r=await post(origin,path,JSON.stringify({approved:true,files:[]}),'Bearer '+token);
      assert.equal(r.status,400);
    }
    const noApproval=await post(origin,'/api/apply',JSON.stringify({repo:'fixture/first',files:[]}),'Bearer '+token);
    assert.equal(noApproval.status,403);
  });
});
