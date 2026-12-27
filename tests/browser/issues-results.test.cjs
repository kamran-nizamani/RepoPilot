const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const origin='http://127.0.0.1:4179', first='https://github.com/fixture/first', second='https://github.com/fixture/second';
let browser,server;
before(async()=>{
  server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','4179'],{stdio:'ignore'});
  for(let i=0;i<100;i++){try{if((await fetch(origin+'/dashboard/issues')).ok)break}catch{} if(i===99)throw Error('Issues server did not start');await new Promise(r=>setTimeout(r,200));}
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
});
after(async()=>{try{await browser?.close()}finally{server?.kill()}});
function result(repoUrl){
  const repository=repoUrl.split('/').slice(-2).join('/');
  return {repository,issues:[{number:1,title:repository+' issue',labels:['bug'],url:repoUrl+'/issues/1'}]};
}
async function fixture(handler){
  const page=await browser.newPage();
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname!='/api/analyze')return route.continue();
    const url=route.request().postDataJSON().repoUrl;
    const response=await handler(url);
    await route.fulfill({status:response?.status||200,json:response?.json||result(url)}).catch(()=>{});
  });
  await page.goto(origin+'/dashboard/issues');
  await page.locator('input').first().fill(first);
  return page;
}
const input=page=>page.locator('input').first(), load=page=>page.getByRole('button',{name:'Load issues →'});
const issue=(page,repo)=>page.getByRole('link',{name:new RegExp('fixture/'+repo+' issue')});
test('repository change clears results and late responses cannot overwrite the next repository',async()=>{
  let held=false, started=0, release;
  const gate=new Promise(r=>release=r);
  const page=await fixture(async url=>{if(held&&url===first){started++;await gate;}});
  try{
    await load(page).click();await issue(page,'first').waitFor();
    await input(page).fill(second);
    assert.equal(await issue(page,'first').count(),0);
    await input(page).fill(first);held=true;await load(page).click();
    for(let i=0;i<100&&!started;i++)await new Promise(r=>setTimeout(r,20));assert.equal(started,1);
    await input(page).fill(second);await load(page).click();await issue(page,'second').waitFor();
    release();await page.waitForTimeout(200);
    assert.equal(await issue(page,'first').count(),0);assert.equal(await issue(page,'second').count(),1);
  }finally{release();await page.close();}
});
test('same-repo failed refresh clears previous issues and supports retry',async()=>{
  let fail=false;
  const page=await fixture(async()=>fail?{status:400,json:{error:'fixture failed'}}:undefined);
  try{
    await load(page).click();await issue(page,'first').waitFor();
    fail=true;await load(page).click();await page.getByText('fixture failed',{exact:true}).waitFor();
    assert.equal(await issue(page,'first').count(),0);
    fail=false;await load(page).click();await issue(page,'first').waitFor();
  }finally{await page.close();}
});
test('mismatched response is rejected, and a matching empty response is identified accurately',async()=>{
  let mismatch=true;
  const page=await fixture(async()=>({json:mismatch?result(second):{repository:'fixture/first',issues:[]}}));
  try{
    await load(page).click();await page.getByText('Issue results did not match the requested repository.',{exact:true}).waitFor({timeout:2000});
    assert.equal(await issue(page,'second').count(),0);
    mismatch=false;await load(page).click();
    await page.getByText('No open issues returned for fixture/first.',{exact:true}).waitFor();
    assert.equal(await page.getByText('Open issues returned',{exact:true}).count(),1);
  }finally{await page.close();}
});
