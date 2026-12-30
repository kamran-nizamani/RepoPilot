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

async function applyFixture(t, replacement, fixture = {}) {
  const repository = 'fixture/repo', branch = 'repopilot/fixture', path = 'example.js';
  const oldText = fixture.oldText ?? 'const x = 1;';
  const prefix = '// before\n', suffix = '\n// after';
  const current = fixture.current ?? prefix + oldText + suffix;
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
      return fixture.missing ? new Response(null, { status: 404 }) : Response.json({ sha: 'fixture-file', download_url: 'https://fixture.invalid/raw' });
    if (url === 'https://fixture.invalid/raw' && method === 'GET')
      return new Response(current);
    if (url === base + '/contents/' + path && method === 'PUT') {
      const body = JSON.parse(options.body);
      assert.equal(body.branch, branch);
      assert.equal(body.sha, fixture.missing ? undefined : 'fixture-file');
      writes.push(Buffer.from(body.content, 'base64'));
      return Response.json({}, { status: 200 });
    }
    throw new Error('Unexpected fixture fetch: ' + method + ' ' + url);
  });
  const response = await POST(new Request('http://fixture.local/api/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo: repository, branch, base: 'main', approved: true, createPr: false,
      files: [{ path, oldText, content: replacement }, ...(fixture.extraFiles ?? [])],
    }),
  }));
  const body = await response.json();
  if (fixture.preflight) {
    assert.equal(response.status, 400, JSON.stringify(body));
    assert.match(body.error, /valid Unicode text/i);
    assert.deepEqual(calls, []);
    assert.deepEqual(writes, []);
  } else if (fixture.conflict) {
    assert.equal(response.status, 409, JSON.stringify(body));
    assert.match(body.error, fixture.conflict);
    assert.equal(body.branch, branch);
    assert.ok(body.error.includes(branch));
    assert.equal(calls.length, 4);
    assert.deepEqual(writes, []);
  } else {
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.equal(calls.length, fixture.missing ? 4 : 5);
    assert.deepEqual(writes, [Buffer.from(fixture.expected ?? prefix + replacement + suffix, 'utf8')]);
  }
}

test('approved replacement preserves literal JavaScript dollar sequences in outgoing file bytes', async t => {
  await applyFixture(t, "const text = \"$& $$ $` $' $1\";");
});

test('ordinary replacement and empty deletion still preserve untouched file content', async t => {
  await t.test('ordinary', child => applyFixture(child, 'const x = 2;'));
  await t.test('delete', child => applyFixture(child, ''));
});

test('approval rejects ambiguous oldText anchors without writing a file', async t => {
  await t.test('repeated', child => applyFixture(child, 'updated', {
    current: 'same\nother\nsame', oldText: 'same', conflict: /multiple matches/i,
  }));
  await t.test('overlapping', child => applyFixture(child, 'updated', {
    current: 'aaa', oldText: 'aa', conflict: /multiple matches/i,
  }));
  await t.test('empty in nonempty file', child => applyFixture(child, 'updated', {
    current: 'unchanged', oldText: '', conflict: /empty oldText/i,
  }));
  await t.test('empty file can be filled', child => applyFixture(child, '$& literal', {
    current: '', oldText: '', expected: '$& literal',
  }));
  await t.test('unique multiline anchor', child => applyFixture(child, 'replacement', {
    current: 'same\ncontext\nsame', oldText: 'context\nsame', expected: 'same\nreplacement',
  }));
});

test('approved text edits preserve exact surrounding UTF-8 bytes and reject lossy conversion', async t => {
  await t.test('BOM, CRLF, Sindhi, supplementary and genuine replacement character', child => applyFixture(child, 'const x = 2;', {
    current: '\uFEFF// سنڌي 🚀 �\r\nconst x = 1;\r\n',
    expected: '\uFEFF// سنڌي 🚀 �\r\nconst x = 2;\r\n',
  }));
  await t.test('invalid UTF-8 cannot be rewritten as replacement characters', child => applyFixture(child, 'const x = 2;', {
    current: Buffer.concat([Buffer.from([0xff]), Buffer.from('const x = 1;')]),
    conflict: /not valid UTF-8/i,
  }));
  await t.test('explicit empty new file remains supported', child => applyFixture(child, '', {
    missing: true, oldText: '', expected: '',
  }));
});

test('malformed approval text is rejected before creating an approval branch', async t => {
  for (const [label, replacement, fixture] of [
    ['unpaired high surrogate', 'a\uD800', {}],
    ['unpaired low surrogate', 'a\uDC00', { missing: true, oldText: '' }],
    ['malformed anchor', 'valid', { oldText: '\uD800' }],
    ['missing content', undefined, {}],
    ['non-string content', { text: 'not reviewed' }, {}],
    ['malformed later file', 'valid', { extraFiles: [{ path: 'later.js', oldText: '', content: '\uD800' }] }],
  ]) {
    await t.test(label, child => applyFixture(child, replacement, { ...fixture, preflight: true }));
  }
});
