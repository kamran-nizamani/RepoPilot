import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runtimeConfiguration } from '../app/api/health/configuration.ts';

test('runtime diagnostics return only boolean credential presence', () => {
  assert.deepEqual(runtimeConfiguration({}), { gemini: false, githubWrite: false });
  assert.deepEqual(runtimeConfiguration({ GEMINI_API_KEY: ' ' }), { gemini: false, githubWrite: false });
  assert.deepEqual(runtimeConfiguration({ GEMINI_API_KEY: 'synthetic', GITHUB_TOKEN: ' ' }),
    { gemini: true, githubWrite: false });
  const result = runtimeConfiguration({ GEMINI_API_KEY: 'synthetic-ai-key', GITHUB_TOKEN: 'synthetic-git-key' });
  assert.deepEqual(result, { gemini: true, githubWrite: true });
  assert.ok(!JSON.stringify(result).includes('synthetic'));
});
