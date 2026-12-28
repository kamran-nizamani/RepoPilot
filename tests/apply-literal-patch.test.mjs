import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';

// Resolve Next's extensionless import when exercising the actual route under
// Node 24, without starting Next or accessing GitHub.
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === 'next/server' ? 'next/server.js' : specifier, context);
  },
});
const { POST } = await import('../app/api/apply/route.ts');
hook.deregister();

async function applyFixture(t, replacement) {
  const repository = 'fixture/repo', branch = 'repopilot/fixture', path = 'example.js';
  const oldText = 'const x = 1;';
  const prefix = '// before\n', suffix = '\n// after';
  const calls = [], writes = [];
  const previous = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'synthetic-only';
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previous;
  });
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = String(input), method = options.method || 'GET';
    calls.push([method, url]);
    const base = 'https://api.github.com/repos/' + repository;
    if (url === base + '/git/ref/heads/main' && method === 'GET')
      return Response.json({ object: { sha: 'fixture-base' } });
    if (url === base + '/git/refs' && method === 'POST')
      return Response.json({}, { status: 201 });
    if (url === base + '/contents/' + path + '?ref=' + encodeURIComponent(branch) && method === 'GET')
      return Response.json({ sha: 'fixture-file', download_url: 'https://fixture.invalid/raw' });
    if (url === 'https://fixture.invalid/raw' && method === 'GET')
      return new Response(prefix + oldText + suffix);
    if (url === base + '/contents/' + path && method === 'PUT') {
      const body = JSON.parse(options.body);
      assert.equal(body.branch, branch);
      assert.equal(body.sha, 'fixture-file');
      writes.push(Buffer.from(body.content, 'base64').toString('utf8'));
      return Response.json({}, { status: 200 });
    }
    throw new Error('Unexpected fixture fetch: ' + method + ' ' + url);
  });
  const response = await POST(new Request('http://fixture.local/api/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: repository, branch, base: 'main', approved: true, createPr: false,
      files: [{ path, oldText, content: replacement }],
    }),
  }));
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(calls.length, 5);
  assert.deepEqual(writes, [prefix + replacement + suffix]);
}

test('approved replacement preserves literal JavaScript dollar sequences in outgoing file bytes', async t => {
  await applyFixture(t, "const text = \"$& $$ $` $' $1\";");
});

test('ordinary replacement and empty deletion still preserve untouched file content', async t => {
  await t.test('ordinary', child => applyFixture(child, 'const x = 2;'));
  await t.test('delete', child => applyFixture(child, ''));
});
