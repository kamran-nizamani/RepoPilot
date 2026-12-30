const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const origin = 'http://127.0.0.1:4178';
const evidence = {
  repository: 'fixture/first', branch: 'main',
  files: [{ path: 'example.js', content: 'const x = 1;' }],
  fileCount: 1, scannedFileCount: 1,
};
const proposal = {
  summary: 'Fixture proposal',
  patches: [{ path: 'example.js', oldText: 'const x = 1;', newText: 'const x = 2;' }],
  verification: [], risks: [],
};
const ready = { configuration: { gemini: true, githubWrite: true } };
let browser, server;
before(async () => {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '4178'], {
    stdio: 'ignore', env: { ...process.env, GEMINI_API_KEY: '', GITHUB_TOKEN: '', NEXT_TELEMETRY_DISABLED: '1' },
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(origin + '/api/health')).ok) break; } catch {}
    if (i === 99) throw Error('Agent server did not start');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});
after(async () => { try { await browser?.close(); } finally { server?.kill(); } });

async function fixture(overrides = {}) {
  const page = await browser.newPage();
  const calls = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    calls.push({ path: url.pathname, body: route.request().method() === 'POST' ? route.request().postDataJSON() : null });
    // Real local health is permitted only when explicitly selected. All
    // context/proposal/write requests are intercepted; nothing leaves the fixture.
    if (url.pathname === '/api/health' && overrides.health === 'local') return route.continue();
    const kind = url.pathname.split('/').at(-1);
    const requested = url.pathname === '/api/context' ? calls.at(-1).body.repoUrl.split('/').slice(-2).join('/') : evidence.repository;
    const defaults = { health: { json: ready }, context: { json: { ...evidence, repository: requested } }, propose: { json: { proposal } } };
    const response = overrides[kind] ?? defaults[kind];
    if (!response) return route.abort();
    return route.fulfill(typeof response === 'function' ? await response() : response);
  });
  await page.goto(origin + '/dashboard/agent');
  await page.getByPlaceholder('GitHub repository URL').fill('https://github.com/fixture/first');
  return { page, calls };
}
const run = p => p.getByRole('button', { name: 'Run agent →' });
const apply = p => p.getByRole('button', { name: 'Approve & create GitHub PR →' });
const row = (p, label) => p.locator('.rowline').filter({ has: p.getByText(label, { exact: true }) }).locator('b');
const statuses = async (p, runtime, retrieval, generation) => {
  assert.equal(await row(p, 'Check runtime').textContent(), runtime);
  assert.equal(await row(p, '1. Retrieve evidence').textContent(), retrieval);
  assert.equal(await row(p, '2. Generate proposal').textContent(), generation);
};

test('missing credentials and invalid health never claim evidence was retrieved', async () => {
  for (const [health, message, status] of [
    ['local', 'Gemini is not configured on RepoPilot.', 'BLOCKED'],
    [{ json: { configuration: { gemini: 'true' } } }, 'Runtime status could not be checked.', 'FAILED'],
  ]) {
    const { page, calls } = await fixture({ health });
    try {
      await run(page).click();
      await page.getByText(message, { exact: false }).waitFor();
      await statuses(page, status, 'WAITING', 'WAITING');
      assert.deepEqual(calls.map(c => c.path), ['/api/health']);
      assert.equal(await apply(page).count(), 0);
    } finally { await page.close(); }
  }
});

test('retrieval and proposal failures identify the failed step, not false completion', async () => {
  for (const [overrides, message, retrieval, generation] of [
    [{ context: { status: 404, json: { error: 'Fixture context failure' } } }, 'Fixture context failure', 'FAILED', 'WAITING'],
    [{ context: { json: { repository: 'fixture/first' } } }, 'Invalid repository evidence response.', 'FAILED', 'WAITING'],
    [{ propose: { status: 503, json: { error: 'Fixture proposal failure' } } }, 'Fixture proposal failure', 'DONE', 'FAILED'],
    [{ propose: { json: { proposal: {} } } }, 'Invalid patch proposal.', 'DONE', 'FAILED'],
  ]) {
    const { page, calls } = await fixture(overrides);
    try {
      await run(page).click();
      await page.getByText(message, { exact: true }).waitFor();
      await statuses(page, 'DONE', retrieval, generation);
      assert.equal(calls.some(c => c.path === '/api/apply'), false);
      assert.equal(await apply(page).count(), 0);
    } finally { await page.close(); }
  }
});

test('new inputs invalidate old proposals, evidence and prior approval', async () => {
  const { page, calls } = await fixture();
  try {
    for (const [locator, value] of [
      [page.getByPlaceholder('GitHub repository URL'), 'https://github.com/fixture/second'],
      [page.getByPlaceholder('Context search query'), 'different query'],
      [page.locator('textarea'), 'different prompt'],
    ]) {
      await run(page).click();
      await page.getByRole('heading', { name: 'Fixture proposal' }).waitFor();
      await statuses(page, 'DONE', 'DONE', 'DONE');
      assert.equal(await apply(page).isDisabled(), true);
      await page.getByRole('checkbox').check();
      assert.equal(await apply(page).isEnabled(), true);
      await locator.fill(value);
      assert.equal(await page.getByRole('heading', { name: 'Fixture proposal' }).count(), 0);
      assert.equal(await page.getByText('REPOSITORY EVIDENCE', { exact: true }).count(), 0);
      assert.equal(await apply(page).count(), 0);
    }
    assert.equal(calls.some(c => c.path === '/api/apply'), false);
  } finally { await page.close(); }
});

test('runtime checking locks inputs; a reviewed proposal applies only to retrieved repository', async () => {
  let release, started = false;
  const gate = new Promise(resolve => { release = resolve; });
  const { page, calls } = await fixture({
    health: async () => { started = true; await gate; return { json: ready }; },
    apply: { status: 400, json: { error: 'Synthetic apply intercepted' } },
  });
  try {
    await run(page).click();
    for (let i = 0; !started && i < 100; i++) await new Promise(r => setTimeout(r, 20));
    assert.equal(started, true);
    await statuses(page, 'RUNNING', 'WAITING', 'WAITING');
    assert.equal(await page.getByPlaceholder('GitHub repository URL').isDisabled(), true);
    release();
    await page.getByRole('heading', { name: 'Fixture proposal' }).waitFor();
    await statuses(page, 'DONE', 'DONE', 'DONE');
    assert.equal(await apply(page).isDisabled(), true);
    await page.getByRole('checkbox').check();
    await apply(page).click();
    await page.getByText('Synthetic apply intercepted', { exact: true }).waitFor();
    const writes = calls.filter(c => c.path === '/api/apply');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].body.repo, evidence.repository);
    assert.equal(writes[0].body.base, evidence.branch);
    assert.equal(writes[0].body.approved, true);
    assert.equal(await row(page, '4. GitHub write').textContent(), 'FAILED');
    await page.getByRole('button', { name: 'Reject proposal' }).click();
    assert.equal(await row(page, '2. Generate proposal').textContent(), 'REJECTED');
    assert.equal(await apply(page).count(), 0);
  } finally { release(); await page.close(); }
});

test('agent refuses repository evidence from a different repository before proposing or writing', async () => {
  const { page, calls } = await fixture({ context: { json: { ...evidence, repository: 'fixture/other' } } });
  try {
    await run(page).click();
    await page.getByText('Repository evidence did not match the requested repository.', { exact: true }).waitFor({timeout: 2500});
    await statuses(page, 'DONE', 'FAILED', 'WAITING');
    assert.deepEqual(calls.map(c => c.path), ['/api/health','/api/context']);
    assert.equal(await page.getByText('REPOSITORY EVIDENCE', {exact:true}).count(),0);
    assert.equal(await apply(page).count(),0);
  } finally { await page.close(); }
});
test('agent validates repository URL before contacting any API and normalizes valid input', async () => {
  const { page, calls } = await fixture({ context: { json: { ...evidence, repository: 'FIXTURE/FIRST' } } });
  try {
    const input = page.getByPlaceholder('GitHub repository URL');
    await input.fill('https://github.com@outside.example/fixture/first');
    await run(page).click();
    await page.getByText('Enter a public GitHub repository URL.', {exact:true}).waitFor({timeout:2500});
    assert.deepEqual(calls, []);
    await input.fill(' http://www.github.com/fixture/first.git/ ');
    await run(page).click();
    await page.getByRole('heading', { name:'Fixture proposal' }).waitFor({timeout:2500});
    assert.equal(calls.find(c=>c.path==='/api/context').body.repoUrl,'https://github.com/fixture/first');
    assert.equal(await apply(page).isDisabled(),true);
  }finally{await page.close();}
});

for (const [label, message] of [
  ['ambiguous anchor', 'Ambiguous patch for example.js: multiple matches for oldText. No write was made for that file; review approval branch repopilot/fixture for any earlier changes.'],
  ['invalid UTF-8', 'Existing file example.js is not valid UTF-8. No write was made for that file; review approval branch repopilot/fixture for any earlier changes.'],
]) test(label + ' exposes the branch to review, never reports a PR', async () => {
  const { page, calls } = await fixture({
    apply: { status: 409, json: { error: message, branch: 'repopilot/fixture' } },
  });
  try {
    await run(page).click();
    await page.getByRole('heading', { name: 'Fixture proposal' }).waitFor();
    await page.getByRole('checkbox').check();
    await apply(page).click();
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(await row(page, '4. GitHub write').textContent(), 'FAILED');
    assert.equal(await page.getByRole('heading', { name: 'Pull request created' }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Open pull request ↗' }).count(), 0);
    assert.equal(calls.filter(c => c.path === '/api/apply').length, 1);
  } finally { await page.close(); }
});
