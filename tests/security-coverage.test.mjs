import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanFiles } from '../app/api/security/scan-files.ts';

const candidates = (...paths) => paths.map(path => ({path}));

test('counts only successfully read responses, including an empty file', async () => {
  const result = await scanFiles(candidates('ok.js', 'empty.js', 'missing.js', 'network.js', 'broken.js'), async path => {
    if (path === 'missing.js') return new Response('not found', {status: 404});
    if (path === 'network.js') throw Error('offline');
    if (path === 'broken.js') return new Response(new ReadableStream({start(controller) {controller.error(Error('read failed'));}}));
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

test('a later critical or high finding displaces lower severity when the result cap is full', async () => {
  const result = await scanFiles(candidates('many.js', 'sensitive.js', 'config.js'), async path => {
    if (path !== 'many.js') await new Promise(resolve => setTimeout(resolve, 10));
    // Artificial marker only, not usable credentials or key material.
    return new Response(path === 'many.js' ? 'eval(input)\n'.repeat(100) :
      path === 'sensitive.js' ? '-----BEGIN PRIVATE KEY-----' : 'password = "synthetic-only"');
  });
  assert.equal(result.scanned, 3);
  assert.equal(result.findings.length, 100);
  assert.equal(result.findingsCapped, true);
  assert.deepEqual(result.findings.slice(0, 2).map(f => [f.severity, f.path]),
    [['critical', 'sensitive.js'], ['high', 'config.js']]);
  assert.equal(result.findings.filter(f => f.severity === 'medium').length, 98);
  assert.equal(result.findings.at(-1).line, 98);
});

test('capped findings have deterministic path and line order despite asynchronous read completion', async () => {
  const run = async delayed => scanFiles(candidates('b.js', 'a.js'), async path => {
    if (path === delayed) await new Promise(resolve => setTimeout(resolve, 10));
    return new Response('eval(input)\n'.repeat(60));
  });
  const first = await run('a.js');
  const second = await run('b.js');
  assert.equal(first.findingsCapped, true);
  assert.deepEqual(first.findings, second.findings);
  assert.deepEqual(first.findings.slice(0, 60).map(f => [f.path, f.line]),
    Array.from({length: 60}, (_, i) => ['a.js', i + 1]));
  assert.deepEqual(first.findings.at(-1), second.findings.at(-1));
  assert.equal(first.findings.at(-1).path, 'b.js');
  assert.equal(first.findings.at(-1).line, 40);
});

test('stops consuming a large source response once its scan prefix is known', async () => {
  const encoder = new TextEncoder();
  let pulls = 0;
  let cancelled = false;
  const result = await scanFiles(candidates('large.js'), async () => new Response(new ReadableStream({
    pull(controller) {
      pulls++;
      if (pulls === 1) {
        controller.enqueue(encoder.encode('eval(input)\n' + ' '.repeat(32_000)));
      } else {
        controller.error(new Error('Unexpected read past the scan prefix'));
      }
    },
    cancel() { cancelled = true; },
  }, {highWaterMark: 0})));
  assert.equal(result.scanned, 1);
  assert.equal(result.failed, 0);
  assert.equal(result.truncatedFiles, 1);
  assert.deepEqual(result.findings.map(f => [f.path, f.line]), [['large.js', 1]]);
  assert.equal(pulls, 1);
  assert.equal(cancelled, true);
});

test('streaming prefix counts decoded UTF-16 characters and handles split UTF-8/BOM', async () => {
  const suffix = '\neval(input)';
  const bytes = new TextEncoder().encode('\uFEFF' + '€'.repeat(30_000 - suffix.length) + suffix);
  const chunks = [bytes.slice(0, 1), bytes.slice(1, 4), bytes.slice(4, 5000), bytes.slice(5000)];
  const exact = await scanFiles(candidates('unicode.js'), async () => new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  })));
  assert.equal(exact.scanned, 1);
  assert.equal(exact.truncatedFiles, 0);
  assert.deepEqual(exact.findings.map(f => [f.path, f.line]), [['unicode.js', 2]]);
});

test('source reads cap simultaneous response bodies at eight without skipping selected files', async () => {
  const paths = Array.from({length: 24}, (_, i) => String(i).padStart(2, '0') + '.js');
  let active = 0, peak = 0;
  const calls = [];
  const result = await scanFiles(candidates(...paths), async path => {
    calls.push(path);
    active++;
    peak = Math.max(peak, active);
    return new Response(new ReadableStream({
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
        if (path === '09.js') return controller.error(Error('fixture body failure'));
        const text = path === '23.js' ? 'password = "synthetic-only"' : 'eval(input)\n'.repeat(5);
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    }, { highWaterMark: 0 }));
  });
  assert.equal(peak, 8);
  assert.equal(active, 0);
  assert.deepEqual(calls, paths);
  assert.equal(result.eligible, 24);
  assert.equal(result.attempted, 24);
  assert.equal(result.scanned, 23);
  assert.equal(result.failed, 1);
  assert.equal(result.findingsCapped, true);
  assert.deepEqual(result.findings.slice(0,1).map(f => [f.severity, f.path]), [['high', '23.js']]);
  assert.equal(result.findings.length, 100);
});

test('non-success source responses are cancelled without reading their bodies', async () => {
  let cancelled = false, pulls = 0;
  const result = await scanFiles(candidates('missing.js'), async () => new Response(new ReadableStream({
    pull() { pulls++; },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }), { status: 429 }));
  assert.equal(result.failed, 1);
  assert.equal(result.scanned, 0);
  assert.equal(cancelled, true);
  assert.equal(pulls, 0);
});
