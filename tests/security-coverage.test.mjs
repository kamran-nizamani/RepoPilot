import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanFiles } from '../app/api/security/scan-files.ts';

const candidates = (...paths) => paths.map(path => ({path}));

test('counts only successfully read responses, including an empty file', async () => {
  const result = await scanFiles(candidates('ok.js', 'empty.js', 'missing.js', 'network.js', 'broken.js'), async path => {
    if (path === 'missing.js') return new Response('not found', {status: 404});
    if (path === 'network.js') throw Error('offline');
    if (path === 'broken.js') return {ok: true, text: async () => {throw Error('read failed');}};
    return new Response(path === 'ok.js' ? 'eval(input)' : '');
  });
  assert.equal(result.eligible, 5);
  assert.equal(result.attempted, 5);
  assert.equal(result.scanned, 2);
  assert.equal(result.failed, 3);
  assert.deepEqual(result.findings.map(f => [f.path, f.line]), [['ok.js', 1]]);
});

test('reports file limit and text truncation separately', async () => {
  const paths = Array.from({length: 122}, (_, i) => `${i}.js`);
  const attempted = [];
  const result = await scanFiles(candidates(...paths), async path => {
    attempted.push(path);
    return new Response(path === '0.js' ? ' '.repeat(30_001) + 'eval(input)' : '');
  });
  assert.deepEqual(attempted, paths.slice(0, 120));
  assert.equal(result.eligible, 122);
  assert.equal(result.scanned, 120);
  assert.equal(result.failed, 0);
  assert.equal(result.truncatedFiles, 1);
  assert.equal(result.findings.length, 0);
});

test('makes all-failed and empty results distinguishable', async () => {
  const failed = await scanFiles(candidates('a.js'), async () => new Response('', {status: 403}));
  const empty = await scanFiles([], async () => {throw Error('unexpected fetch');});
  assert.equal(failed.scanned, 0);
  assert.equal(failed.failed, 1);
  assert.equal(empty.attempted, 0);
  assert.equal(empty.failed, 0);
});

test('reports omitted findings only when exceeding the cap', async () => {
  for (const count of [100, 101]) {
    const result = await scanFiles(candidates('a.js'), async () => new Response('eval(input)\n'.repeat(count)));
    assert.equal(result.findings.length, 100);
    assert.equal(result.findingsCapped, count > 100);
  }
});
