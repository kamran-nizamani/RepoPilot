const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const origin = 'http://127.0.0.1:4177';
const first = 'https://github.com/fixture/first';
const second = 'https://github.com/fixture/second';
let browser, server;
before(async () => {
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '4177'], { stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(origin + '/dashboard')).ok) break; } catch {}
    if (i === 99) throw Error('Dashboard server did not start');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
});
after(async () => { try { await browser?.close(); } finally { server?.kill(); } });
function result(kind, repoUrl) {
  const repository = repoUrl.split('/').slice(-2).join('/');
  if (kind === 'analyze') return { repository, branch: 'main', description: 'fixture', stars: 0, forks: 0, openIssues: 0, files: 1, sizeKb: 1, visibleFiles: [], languages: {}, detected: [], commits: [], issues: [], security: [], plan: [] };
  if (kind === 'security') return { repository, branch: 'main', failed: 0, truncatedFiles: 0, treeTruncated: false, findingsCapped: false, findings: [{ severity: 'medium', path: repository.split('/')[1] + '.js', line: 1, id: 'fixture' }], scanned: 1, attempted: 1, eligible: 1 };
  return { repository, branch: 'main', totalDeclared: 1, manifests: [{ file: repository.split('/')[1] + '.json', count: 1 }] };
}
async function fixture(handler) {
  const page = await browser.newPage();
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const kind = url.pathname.match(/^\/api\/(analyze|risk|security|dependencies)$/)?.[1];
    if (!kind) return route.continue();
    const repoUrl = route.request().postDataJSON().repoUrl;
    if (kind === 'risk') {
      const [security, dependencies] = await Promise.all([
        handler('security', repoUrl), handler('dependencies', repoUrl),
      ]);
      const failure = [security, dependencies].find(x => x?.status >= 400);
      return route.fulfill(failure ? { status: failure.status, json: failure.json } : {
        status: 200, json: {
          security: security?.json || result('security', repoUrl),
          dependencies: dependencies?.json || result('dependencies', repoUrl),
        }
      }).catch(() => {});
    }
    const response = await handler(kind, repoUrl);
    await route.fulfill({ status: response?.status || 200, json: response?.json || result(kind, repoUrl) }).catch(() => {});
  });
  await page.goto(origin + '/dashboard');
  await page.getByPlaceholder('https://github.com/owner/repo').fill(first);
  return page;
}
const input = page => page.getByPlaceholder('https://github.com/owner/repo');
const analyze = page => page.getByRole('button', { name: 'Analyze repository →' });
const scan = page => page.getByRole('button', { name: 'Scan security + dependencies →' });
const repo = (page, name) => page.getByRole('heading', { name: 'fixture/' + name, exact: true });
const file = (page, name) => page.getByText('medium · ' + name + '.js:1', { exact: true });
test('switching URL removes all results and late responses cannot restore the old repository', async () => {
  let hold = false, release;
  const gate = new Promise(resolve => { release = resolve; });
  let started = 0;
  const page = await fixture(async (kind) => { if (hold) { started++; await gate; } });
  try {
    await analyze(page).click();
    await scan(page).click();
    await repo(page, 'first').waitFor();
    await file(page, 'first').waitFor();
    await input(page).fill(second);
    assert.equal(await repo(page, 'first').count(), 0);
    assert.equal(await file(page, 'first').count(), 0);
    await input(page).fill(first);
    hold = true;
    await analyze(page).click();
    await scan(page).click();
    for (let i = 0; started < 3 && i < 100; i++) await new Promise(r => setTimeout(r, 20));
    assert.equal(started, 3);
    await input(page).fill(second);
    // Complete fresh requests before releasing the stale ones.
    hold = false;
    await analyze(page).click();
    await scan(page).click();
    await repo(page, 'second').waitFor();
    await file(page, 'second').waitFor();
    release();
    await page.waitForTimeout(200);
    assert.equal(await repo(page, 'first').count(), 0);
    assert.equal(await file(page, 'first').count(), 0);
    assert.equal(await repo(page, 'second').count(), 1);
    assert.equal(await file(page, 'second').count(), 1);
  } finally { release(); await page.close(); }
});
test('failed same-repository refresh removes old results and leaves independent operations usable', async () => {
  let failAnalysis = false, failScan = false;
  const page = await fixture(async kind => {
    if (kind === 'analyze' && failAnalysis) return { status: 400, json: { error: 'fixture analysis failure' } };
    if (kind === 'dependencies' && failScan) return { status: 400, json: { error: 'fixture dependency failure' } };
  });
  try {
    await analyze(page).click();
    await scan(page).click();
    await repo(page, 'first').waitFor();
    await file(page, 'first').waitFor();
    failAnalysis = true;
    await analyze(page).click();
    await page.getByText('fixture analysis failure', { exact: true }).waitFor();
    assert.equal(await repo(page, 'first').count(), 0);
    assert.equal(await file(page, 'first').count(), 1);
    failScan = true;
    await scan(page).click();
    await page.getByText('fixture dependency failure', { exact: true }).waitFor();
    assert.equal(await file(page, 'first').count(), 0);
    assert.equal(await page.getByText('first.json', { exact: true }).count(), 0);
    assert.equal(await page.getByText('fixture analysis failure', { exact: true }).count(), 1);
    failAnalysis = false;
    await analyze(page).click();
    await repo(page, 'first').waitFor();
    assert.equal(await page.getByText('fixture dependency failure', { exact: true }).count(), 1);
    failScan = false;
    await scan(page).click();
    await file(page, 'first').waitFor();
    assert.equal(await page.getByText('fixture dependency failure', { exact: true }).count(), 0);
  } finally { await page.close(); }
});
test('all returned risk findings are reachable, filterable, and reset on refresh', async () => {
  const findings = Array.from({ length: 12 }, (_, i) => ({
    severity: i < 2 ? 'high' : 'medium', path: `fixture-${i}.js`, line: 1, id: 'fixture'
  }));
  const page = await fixture(async (kind, url) => {
    if (kind === 'security') return { json: { ...result(kind, url), findings,
      eligible: 15, attempted: 12, scanned: 12, findingsCapped: true } };
  });
  try {
    await scan(page).click();
    await page.getByText('high · fixture-0.js:1', { exact: true }).waitFor();
    assert.equal(await page.getByText('Showing 8 of 12 matching findings (12 returned).').count(), 1);
    assert.equal(await page.getByText('medium · fixture-11.js:1', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Show all 12 matching findings' }).click();
    await page.getByText('medium · fixture-11.js:1', { exact: true }).waitFor();
    await page.getByLabel('Filter by severity').selectOption('high');
    await page.getByText('Showing 2 of 2 matching findings (12 returned).').waitFor();
    assert.equal(await page.getByText('medium · fixture-11.js:1', { exact: true }).count(), 0);
    assert.equal(await page.getByText('high · fixture-0.js:1', { exact: true }).count(), 1);
    await page.getByLabel('Filter by severity').selectOption('low');
    await page.getByText('No returned findings match this filter.').waitFor();
    assert.match(await page.getByText(/Partial results:/).innerText(), /findings limit reached/);
    await scan(page).click();
    await page.getByText('Showing 8 of 12 matching findings (12 returned).').waitFor();
    assert.equal(await page.getByLabel('Filter by severity').inputValue(), 'all');
    await input(page).fill(second);
    assert.equal(await page.getByLabel('Filter by severity').count(), 0);
  } finally { await page.close(); }
});

test('downloads all returned risk metadata, never raw previews, and invalidates stale exports', async () => {
  let fail = false;
  const findings = Array.from({ length: 12 }, (_, i) => ({
    severity: i < 2 ? 'high' : 'medium', path: `fixture-${i}.js`, line: i + 1,
    id: 'fixture', message: 'Possible finding.', source: 'SYNTHETIC_RAW_SOURCE'
  }));
  const page = await fixture(async (kind, url) => {
    if (fail && kind === 'dependencies') return { status: 400, json: { error: 'fixture dependency failure' } };
    if (kind === 'security') return { json: { ...result(kind, url), findings,
      eligible: 20, attempted: 15, scanned: 12, failed: 3, truncatedFiles: 2,
      treeTruncated: true, findingsCapped: true } };
    if (kind === 'dependencies') return { json: { ...result(kind, url),
      manifests: [{ file: 'package.json', count: 1, preview: 'SYNTHETIC_RAW_MANIFEST' }] } };
  });
  try {
    await scan(page).click();
    await page.getByText('Showing 8 of 12 matching findings (12 returned).').waitFor();
    const button = page.getByRole('button', { name: 'Download risk report (JSON)' });
    assert.equal(await button.count(), 1, 'completed results should offer export');
    await page.getByLabel('Filter by severity').selectOption('high');
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    assert.equal(download.suggestedFilename(), 'repopilot-risk-report.json');
    const raw = await readFile(await download.path(), 'utf8');
    const report = JSON.parse(raw);
    assert.equal(report.schemaVersion, 1);
    assert.equal(report.security.repository, 'fixture/first');
    assert.equal(report.security.branch, 'main');
    assert.equal(report.security.findings.length, 12, 'filter must not omit findings');
    assert.deepEqual(report.security.coverage, {
      eligible: 20, attempted: 15, scanned: 12, failed: 3, truncatedFiles: 2,
      treeTruncated: true, findingsCapped: true, partial: true
    });
    assert.deepEqual(report.dependencies.manifests, [{ file: 'package.json', count: 1 }]);
    assert.equal(report.dependencies.repository, 'fixture/first');
    assert.equal(report.snapshotStatus, 'unknown');
    assert.equal(report.security.commitSha, null);
    assert.match(report.limitations.join(' '), /not guaranteed to be pinned/i);
    assert.match(report.limitations.join(' '), /not a full security audit/i);
    assert.doesNotMatch(raw, /SYNTHETIC_RAW|preview|source":/);
    fail = true;
    await scan(page).click();
    await page.getByText('fixture dependency failure', { exact: true }).waitFor();
    assert.equal(await button.count(), 0);
    fail = false;
    await scan(page).click();
    await button.waitFor();
    await input(page).fill(second);
    assert.equal(await button.count(), 0);
  } finally { await page.close(); }
});

test('risk scan identifies mismatched revisions and updates after a matching refresh', async () => {
  const firstSha = 'a'.repeat(40), secondSha = 'b'.repeat(40);
  let matching = false;
  const page = await fixture(async (kind, url) => {
    if (kind === 'security' || kind === 'dependencies') return { json: {
      ...result(kind, url), commitSha: kind === 'security' || matching ? firstSha : secondSha
    } };
  });
  try {
    await scan(page).click();
    await file(page, 'first').waitFor();
    const warning = page.getByText('Scans used different revisions. Refresh before comparing results.');
    assert.equal(await warning.count(), 1);
    const button = page.getByRole('button', { name: 'Download risk report (JSON)' });
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(report.snapshotStatus, 'different_revisions');
    assert.equal(report.security.commitSha, firstSha);
    assert.equal(report.dependencies.commitSha, secondSha);
    matching = true;
    await scan(page).click();
    await page.getByText('Both scans used the same commit.').waitFor();
    assert.equal(await warning.count(), 0);
    const [next] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const refreshed = JSON.parse(await readFile(await next.path(), 'utf8'));
    assert.equal(refreshed.snapshotStatus, 'same_revision');
    assert.equal(refreshed.dependencies.commitSha, firstSha);
    assert.match(refreshed.limitations.join(' '), /same immutable commit/);
  } finally { await page.close(); }
});

test('one dashboard scan makes one combined risk request', async () => {
  const requests = [];
  const page = await fixture(async () => {});
  page.on('request', req => {
    const kind = new URL(req.url()).pathname.match(/^\/api\/(risk|security|dependencies)$/)?.[1];
    if (kind) requests.push(kind);
  });
  try {
    await scan(page).click();
    await file(page, 'first').waitFor();
    assert.deepEqual(requests, ['risk']);
  } finally { await page.close(); }
});

test('manifest coverage warns about incomplete counts and exports only status metadata', async () => {
  const statuses = [
    { file: 'package.json', status: 'invalid' },
    { file: 'requirements.txt', status: 'unreadable', detail: 'PRIVATE_RESPONSE_BODY' },
    { file: 'pyproject.toml', status: 'not_found' },
    { file: 'go.mod', status: 'too_large' },
    { file: 'Cargo.toml', status: 'not_found' },
    { file: 'pom.xml', status: 'counted' },
  ];
  const coverage = { checked: 6, counted: 1, notFound: 2, incomplete: 3, statuses };
  const page = await fixture(async (kind, url) => {
    if (kind === 'dependencies') return { json: {
      ...result(kind, url), totalDeclared: 0, manifests: [{ file: 'pom.xml', count: 0 }], coverage
    } };
  });
  try {
    await scan(page).click();
    await file(page, 'first').waitFor();
    assert.equal(await page.getByText('Incomplete manifest results: 3 of 6 checks could not be counted.').count(), 1);
    assert.equal(await page.getByText('Invalid package.json', {exact: true}).count(), 1);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', {name: 'Download risk report (JSON)'}).click()]);
    const raw = await readFile(await download.path(), 'utf8');
    const report = JSON.parse(raw);
    assert.equal(report.dependencies.coverage.incomplete, 3);
    assert.equal(report.dependencies.coverage.statuses.length, 6);
    assert.doesNotMatch(raw, /PRIVATE_RESPONSE_BODY|detail/);
  } finally { await page.close(); }
});

test('refresh timing out clears old report and allows retry', async () => {
  let timeout = false;
  const page = await fixture(async kind => {
    if (timeout && kind === 'security') return {
      status: 504, json: {error: 'Risk scan timed out. No complete report was produced; try again.'}
    };
  });
  try {
    const button = page.getByRole('button', {name: 'Download risk report (JSON)'});
    await scan(page).click();
    await button.waitFor();
    timeout = true;
    await scan(page).click();
    await page.getByText('Risk scan timed out. No complete report was produced; try again.').waitFor();
    assert.equal(await button.count(), 0);
    timeout = false;
    await scan(page).click();
    await button.waitFor();
    assert.equal(await page.getByText(/Risk scan timed out/).count(), 0);
  } finally { await page.close(); }
});
