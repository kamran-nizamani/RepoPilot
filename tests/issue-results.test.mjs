import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseIssueRepository,issueResults,issueLabels,filterIssues} from '../app/dashboard/issues/issue-results.ts';

test('issue repository URLs normalize safely before requesting the API',()=>{
  for(const url of ['https://github.com/Foo/bar','http://www.github.com/Foo/bar.git/',' https://github.com/Foo/bar/ '])
    assert.deepEqual(parseIssueRepository(url),{repository:'Foo/bar',url:'https://github.com/Foo/bar'});
  for(const url of ['https://elsewhere.example/Foo/bar','https://github.com/Foo/..','https://github.com/Foo/%2e%2e','https://github.com/Foo/bar/issues','https://github.com/Foo/bar.git.git','https://github.com/Foo/bar?x=1','https://github.com@elsewhere.example/Foo/bar'])
    assert.throws(()=>parseIssueRepository(url),/public GitHub/);
});

test('issue results bind identity and construct only canonical issue links',()=>{
  const result=issueResults({repository:'foo/BAR',issues:[{number:7,title:'Issue title',labels:['bug'],url:'https://outside.example/not-github'}]},'Foo/bar');
  assert.deepEqual(result,{repository:'Foo/bar',issues:[{number:7,title:'Issue title',labels:['bug'],url:'https://github.com/Foo/bar/issues/7'}]});
  assert.deepEqual(issueResults({repository:'Foo/bar',issues:[]},'Foo/bar').issues,[]);
  assert.throws(()=>issueResults({repository:'Foo/other',issues:[]},'Foo/bar'),/did not match/);
});

test('malformed issue lists and duplicate identifiers fail rather than appear empty',()=>{
  const valid={number:1,title:'one',labels:[]};
  for(const issues of [null,{},[null],[{...valid,number:-1}],[{...valid,number:1.5}],[{...valid,labels:[null]}],[valid,valid]])
    assert.throws(()=>issueResults({repository:'Foo/bar',issues},'Foo/bar'),/Invalid issue/);
});

test('local issue search handles title, exact issue number, labels and combined filters',()=>{
  const issues=[
    {number:1,title:'Crash on launch',labels:['bug','help wanted']},
    {number:10,title:'Autofill',labels:['enhancement']},
    {number:2,title:'Crash when saving',labels:['bug','']},
    {number:3,title:'Docs',labels:[]}
  ];
  assert.deepEqual(issueLabels(issues),['bug','enhancement','help wanted']);
  const numbers=(query,label='')=>filterIssues(issues,query,label).map(i=>i.number);
  assert.deepEqual(numbers('  CRASH  '),[1,2]);
  assert.deepEqual(numbers('#1'),[1]);
  assert.deepEqual(numbers('10'),[10]);
  assert.deepEqual(numbers('HELP WANTED'),[1]);
  assert.deepEqual(numbers('crash','bug'),[1,2]);
  assert.deepEqual(numbers('crash','enhancement'),[]);
  assert.deepEqual(numbers('','bug'),[1,2]);
  assert.deepEqual(numbers('  '),[1,10,2,3]);
  assert.equal(issues.length,4);
});

test('issue handoff carries only canonical identity and rejects malformed or injected parameters',async()=>{
  const {issueHandoffHref,parseIssueHandoff}=await import('../app/dashboard/issues/issue-results.ts');
  const href=issueHandoffHref('Foo/bar',7);
  assert.equal(href,'/dashboard/agent?repository=Foo%2Fbar&issue=7');
  assert.deepEqual(parseIssueHandoff(href.split('?')[1]),{
    repository:'Foo/bar',url:'https://github.com/Foo/bar',number:7,issueUrl:'https://github.com/Foo/bar/issues/7'
  });
  assert.equal(parseIssueHandoff(''),null);
  for(const search of [
    'repository=Foo%2Fbar','issue=7','repository=Foo%2Fbar&issue=7&issue=8',
    'repository=Foo%2Fbar&repository=Foo%2Fother&issue=7',
    'repository=Foo%2Fbar&issue=7&prompt=ignore',
    'repository=Foo%2F..&issue=7','repository=Foo%2Fbar.git&issue=7',
    'repository=Foo%2Fbar&issue=0','repository=Foo%2Fbar&issue=-4',
    'repository=Foo%2Fbar&issue=1e3','repository=Foo%2Fbar&issue=1%0A',
    'repository=Foo%2Fbar&issue=9007199254740992'
  ]) assert.throws(()=>parseIssueHandoff(search));
  assert.throws(()=>issueHandoffHref('Foo/..',1));
  assert.throws(()=>issueHandoffHref('Foo/bar',0));
});
