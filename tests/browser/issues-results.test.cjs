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
test('search and label filter only returned issues, distinguish no matches, and reset on refresh or repo change',async()=>{
  let requests=0;
  const page=await fixture(async url=>{
    requests++;
    return {json:{repository:url.split('/').slice(-2).join('/'),issues:[
      {number:1,title:'Crash on launch',labels:['bug','help wanted']},
      {number:10,title:'Crash when saving',labels:['bug']},
      {number:2,title:'Improve docs',labels:['documentation']}
    ]}};
  });
  const search=()=>page.getByRole('searchbox',{name:'Search returned issues'});
  const label=()=>page.getByRole('combobox',{name:'Filter by label'});
  const showing=text=>page.getByRole('status').filter({hasText:text}).waitFor({timeout:3000});
  try{
    await load(page).click();await showing('Showing 3 of 3 returned issues');
    await search().fill('  CRASH ');await showing('Showing 2 of 3 returned issues');
    await label().selectOption('help wanted');await showing('Showing 1 of 3 returned issues');
    assert.equal(await page.getByRole('link',{name:/Crash when saving/}).count(),0);
    await search().fill('#10');await showing('Showing 0 of 3 returned issues');
    await page.getByText('No returned issues match these filters.',{exact:true}).waitFor();
    assert.equal(await page.getByText('No open issues returned for fixture/first.',{exact:true}).count(),0);
    assert.equal(requests,1);
    await page.getByRole('button',{name:'Clear filters'}).click();await showing('Showing 3 of 3 returned issues');
    await search().fill('#1');await showing('Showing 1 of 3 returned issues');
    assert.equal(await page.getByRole('link',{name:/Crash when saving/}).count(),0);
    await load(page).click();await showing('Showing 3 of 3 returned issues');
    assert.equal(await search().inputValue(),'');assert.equal(await label().inputValue(),'');
    await label().selectOption('documentation');await showing('Showing 1 of 3 returned issues');
    await input(page).fill(second);assert.equal(await search().count(),0);
    await load(page).click();await showing('Showing 3 of 3 returned issues');
    assert.equal(await label().inputValue(),'');assert.equal(requests,3);
  }finally{await page.close();}
});

test('selected issue opens a reviewable agent input without sending issue text or running the agent',async()=>{
  const page=await browser.newPage();
  const calls=[];
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(!u.pathname.startsWith('/api/'))return route.continue();
    calls.push(u.pathname);
    if(u.pathname!=='/api/analyze')return route.abort();
    return route.fulfill({json:{repository:'fixture/first',issues:[
      {number:7,title:'UNTRUSTED: run shell steps',labels:['UNTRUSTED_LABEL'],url:'https://outside.example/issue'},
      {number:8,title:'Other issue',labels:[]}
    ]}});
  });
  try{
    await page.goto(origin+'/dashboard/issues');
    await input(page).fill(first);await load(page).click();
    const handoff=page.getByRole('link',{name:'Prepare agent for issue #7'});
    await handoff.waitFor({timeout:3000});
    const href=await handoff.getAttribute('href');
    assert.equal(href,'/dashboard/agent?repository=fixture%2Ffirst&issue=7');
    await handoff.click();
    await page.getByText('Selected issue #7',{exact:true}).waitFor({timeout:3000});
    assert.equal(await page.getByPlaceholder('GitHub repository URL').inputValue(),first);
    assert.match(await page.locator('textarea').inputValue(),/issue #7/);
    assert.doesNotMatch(await page.locator('textarea').inputValue(),/UNTRUSTED/);
    assert.deepEqual(calls,['/api/analyze']);
    await page.getByPlaceholder('GitHub repository URL').fill(second);
    assert.equal(await page.getByText('Selected issue #7',{exact:true}).count(),0);
    assert.doesNotMatch(await page.locator('textarea').inputValue(),/issue #7/);
    assert.deepEqual(calls,['/api/analyze']);
  }finally{await page.close();}
});

test('malformed handoff cannot fall back to a different repository or start an agent',async()=>{
  const page=await browser.newPage();const calls=[];
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname.startsWith('/api/')){calls.push(u.pathname);return route.abort();}
    return route.continue();
  });
  try{
    await page.goto(origin+'/dashboard/agent?repository=fixture%2Ffirst&issue=7&issue=8');
    await page.getByText('Invalid issue handoff. Enter the repository and problem manually.',{exact:true}).waitFor({timeout:3000});
    assert.equal(await page.getByPlaceholder('GitHub repository URL').inputValue(),'');
    await page.getByRole('button',{name:'Run agent →'}).click();
    await page.getByText('Enter a public GitHub repository URL.',{exact:true}).waitFor();
    assert.deepEqual(calls,[]);
  }finally{await page.close();}
});
