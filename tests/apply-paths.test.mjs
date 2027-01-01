import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';

const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === 'next/server' ? 'next/server.js' : specifier, context);
  },
});
const { POST } = await import('../app/api/apply/route.ts');
hook.deregister();

const baseUrl = 'https://api.github.com/repos/fixture/repo';
const branch = 'repopilot/fixture';
async function run(t, paths, { exists = false, repo = 'fixture/repo', expectedRepo = 'fixture/repo' } = {}) {
  const baseUrl = 'https://api.github.com/repos/' + expectedRepo;
  const previous = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'synthetic-only';
  t.after(() => {
    if (previous === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = previous;
  });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(String(input)), method = options.method || 'GET';
    calls.push([method, url.href, options.body ? JSON.parse(options.body) : null]);
    if (url.href === baseUrl + '/git/ref/heads/main') return Response.json({ object: { sha: 'fixture-base' } });
    if (url.href === baseUrl + '/git/refs') return Response.json({}, { status: 201 });
    if (url.href === 'https://fixture.invalid/raw') return new Response('old');
    if (method === 'GET') return exists
      ? Response.json({ sha: 'fixture-file', download_url: 'https://fixture.invalid/raw' })
      : new Response(null, { status: 404 });
    if (method === 'PUT') return Response.json({}, { status: 201 });
    throw Error('Unexpected fixture request');
  });
  const res = await POST(new Request('http://fixture.local/api/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repo, branch, approved: true, createPr: false,
      files: paths.map(path => ({ path, content: 'new', oldText: exists ? 'old' : '' })),
    }),
  }));
  return { status: res.status, body: await res.json(), calls };
}
test('literal Git path punctuation and Unicode reach the intended contents URL', async t => {
  for (const [path, encoded] of [
    ['dir/report#1?.txt', 'dir/report%231%3F.txt'],
    ['dir/%2F.txt', 'dir/%252F.txt'],
    ['dir/سنڌي + 🚀.txt', 'dir/%D8%B3%D9%86%DA%8C%D9%8A%20%2B%20%F0%9F%9A%80.txt'],
    ['dir/file..backup', 'dir/file..backup'],
  ]) {
    for (const exists of [false, true]) {
      await t.test(path + (exists ? ' existing' : ' new'), async child => {
        const { status, body, calls } = await run(child, [path], { exists });
        assert.equal(status, 200, JSON.stringify(body));
        const contents = calls.filter(([,url]) => url.includes('/contents/'));
        assert.deepEqual(contents.map(([method,url]) => [method,url]), [
          ['GET', baseUrl + '/contents/' + encoded + '?ref=' + encodeURIComponent(branch)],
          ['PUT', baseUrl + '/contents/' + encoded],
        ]);
        assert.equal(contents[1][2].content, Buffer.from('new').toString('base64'));
      });
    }
  }
});
test('invalid or repeated paths fail before creating a branch, even as a later file', async t => {
  for (const bad of [undefined, 42, {}, '', '/absolute', 'dir//file', 'dir/', 'dir/./file', 'dir/../file', 'dir/.git/config', 'dir/.GIT/config', 'dir\\file', 'nul\0file', 'line\nfile', 'bad\uD800', 'valid.txt']) {
    await t.test(String(bad), async child => {
      const { status, body, calls } = await run(child, ['valid.txt', bad]);
      assert.equal(status, 400, JSON.stringify(body));
      assert.match(body.error, /path/i);
      assert.deepEqual(calls, []);
    });
  }
});

test('approval rejects noncanonical repository identities before any remote request', async t => {
  for (const repo of [
    'fixture/other/../repo', 'fixture/%2e%2e/repo', 'fixture/./repo',
    'fixture/repo?ref=other', 'fixture/repo#other', 'fixture/repo/',
    'fixture/repo.git', 'fixture/repo.GIT', 'fixture/.', 'fixture/..',
    'fixture/repo\n', ' fixture/repo', 'fixture/repo ',
    'https://github.com/fixture/repo', 'fixture/repo/extra',
    'fixture\\repo', 42, ['fixture/repo'], { owner: 'fixture', name: 'repo' },
  ]) {
    await t.test(JSON.stringify(repo), async child => {
      const { status, body, calls } = await run(child, ['valid.txt'], { repo });
      assert.equal(status, 400, JSON.stringify(body));
      assert.match(body.error, /repository/i);
      assert.deepEqual(calls, []);
    });
  }
});

test('canonical repository names preserve the exact approved URL destination', async t => {
  for (const repo of ['fixture/repo', 'Example-Owner/Tool_v1.2-beta', 'fixture/.github']) {
    await t.test(repo, async child => {
      const { status, calls } = await run(child, ['valid.txt'], { repo, expectedRepo: repo });
      assert.equal(status, 200);
      assert.ok(calls.every(([, url]) => url.startsWith('https://api.github.com/repos/' + repo + '/')));
    });
  }
});
