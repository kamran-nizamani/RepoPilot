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
const token = "a1".repeat(32);
const ready = { configuration: { gemini: true, githubWrite: true, operatorAccess: true } };
let browser, server;
before(async () => {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '4178'], {
    stdio: 'ignore', env: { ...process.env, GEMINI_API_KEY: '', GITHUB_TOKEN: '', REPOPILOT_OPERATOR_TOKEN:'', NEXT_TELEMETRY_DISABLED: '1' },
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
    calls.push({ path: url.pathname, body: route.request().method() === 'POST' ? route.request().postDataJSON() : null, auth: route.request().headers().authorization });
    // Real local health is permitted only when explicitly selected. All
    // context/proposal/write requests are intercepted; nothing leaves the fixture.
    if (url.pathname === '/api/health' && overrides.health === 'local') return route.continue();
    const kind = url.pathname.split('/').at(-1);
    const defaults = { health: { json: ready }, context: { json: evidence }, propose: { json: { proposal } } };
    const response = overrides[kind] ?? defaults[kind];
    if (!response) return route.abort();
    return route.fulfill(typeof response === 'function' ? await response() : response);
  });
  await page.goto(origin + '/dashboard/agent');
  await page.getByPlaceholder('GitHub repository URL').fill('https://github.com/fixture/first');
  await page.getByLabel('Operator access token').fill(token);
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
    [{ json: { configuration: { ...ready.configuration, operatorAccess:false } } }, 'Operator access is not configured;', 'BLOCKED'],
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
    assert.equal(writes[0].auth,'Bearer '+token);
    assert.equal(calls.find(c=>c.path==='/api/propose').auth,'Bearer '+token);
    assert.equal(calls.find(c=>c.path==='/api/context').auth,undefined);
    assert.equal(calls.find(c=>c.path==='/api/health').auth,undefined);
    assert.ok(!JSON.stringify(writes[0].body).includes(token));
    assert.ok(!await page.evaluate(v=>JSON.stringify(localStorage).includes(v)||JSON.stringify(sessionStorage).includes(v),token));
    assert.equal(await row(page, '4. GitHub write').textContent(), 'FAILED');
    await page.getByRole('button', { name: 'Reject proposal' }).click();
    assert.equal(await row(page, '2. Generate proposal').textContent(), 'REJECTED');
    assert.equal(await apply(page).count(), 0);
  } finally { release(); await page.close(); }
});

test('operator input is masked, required, and changes invalidate a reviewed proposal', async()=>{
 const {page,calls}=await fixture();
 try {
  const input=page.getByLabel('Operator access token');
  assert.equal(await input.getAttribute('type'),'password');
  await input.fill('');
  await run(page).click();
  await page.getByText('Enter your 64-character operator access token.',{exact:true}).waitFor();
  assert.equal(calls.length,0);
  await input.fill(token);
  await run(page).click();
  await page.getByRole('heading',{name:'Fixture proposal'}).waitFor();
  await page.getByRole('checkbox').check();
  assert.equal(await apply(page).isEnabled(),true);
  await input.fill('b2'.repeat(32));
  assert.equal(await apply(page).count(),0);
  assert.equal(await page.getByRole('heading',{name:'Fixture proposal'}).count(),0);
  assert.equal(calls.filter(c=>c.path==='/api/apply').length,0);
 }finally{await page.close();}
});
