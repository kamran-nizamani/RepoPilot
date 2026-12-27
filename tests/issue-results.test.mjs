import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseIssueRepository,issueResults,issueLabels,filterIssues} from '../app/dashboard/issues/issue-results.ts';

test('issue repository URLs normalize safely before requesting the API',()=>{
  for(const url of ['https://github.com/Foo/bar','http://www.github.com/Foo/bar.git/',' https://github.com/Foo/bar/ '])
    assert.deepEqual(parseIssueRepository(url),{repository:'Foo/bar',url:'https://github.com/Foo/bar'});
  for(const url of ['https://elsewhere.example/Foo/bar','https://github.com/Foo/..','https://github.com/Foo/%2e%2e','https://github.com/Foo/bar/issues','https://github.com/Foo/bar?x=1','https://github.com@elsewhere.example/Foo/bar'])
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
