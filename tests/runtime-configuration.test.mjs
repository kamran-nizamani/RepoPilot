import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runtimeConfiguration } from '../app/api/health/configuration.ts';

test('runtime diagnostics return only boolean credential presence', () => {
  assert.deepEqual(runtimeConfiguration({}), { gemini: false, githubWrite: false, operatorAccess: false });
  assert.deepEqual(runtimeConfiguration({ GEMINI_API_KEY: ' ' }), { gemini: false, githubWrite: false, operatorAccess: false });
  assert.deepEqual(runtimeConfiguration({ GEMINI_API_KEY: 'synthetic', GITHUB_TOKEN: ' ' }),
    { gemini: true, githubWrite: false, operatorAccess: false });
  const result = runtimeConfiguration({ GEMINI_API_KEY: 'synthetic-ai-key', GITHUB_TOKEN: 'synthetic-git-key' });
  assert.deepEqual(result, { gemini: true, githubWrite: true, operatorAccess: false });
  assert.ok(!JSON.stringify(result).includes('synthetic'));
});

test('operator config presence is boolean and requires a 64-character hex token',()=>{
  for(const token of ['', 'short', 'a'.repeat(63), 'a'.repeat(65), 'z'.repeat(64), 'a1'.repeat(32)+'\n']){
    assert.equal(runtimeConfiguration({REPOPILOT_OPERATOR_TOKEN:token}).operatorAccess,false);
  }
  const value='a1'.repeat(32);
  const result=runtimeConfiguration({REPOPILOT_OPERATOR_TOKEN:value});
  assert.equal(result.operatorAccess,true);
  assert.ok(!JSON.stringify(result).includes(value));
});
