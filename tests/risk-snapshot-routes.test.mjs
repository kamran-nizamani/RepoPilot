import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";

// Node 24 can run the actual route modules without Next's bundler. Resolve
// only the route's normal extensionless imports; leave application code alone.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes("/app/api/")) {
      if (specifier === "next/server") return next("next/server.js", context);
      if (/^\.\.?\//.test(specifier) && !/\.[a-z]+$/i.test(specifier)) {
        return next(specifier + ".ts", context);
      }
    }
    return next(specifier, context);
  },
});
const { POST: security } = await import("../app/api/security/route.ts");
const { POST: dependencies } = await import("../app/api/dependencies/route.ts");
const { POST: risk } = await import("../app/api/risk/route.ts");
hooks.deregister();

const repoUrl = "https://github.com/fixture/repo";
const api = "https://api.github.com/repos/fixture/repo";
const raw = "https://raw.githubusercontent.com/fixture/repo";
const branch = "release/main";
const commit = "a".repeat(40), treeSha = "b".repeat(40);
const request = (url = repoUrl, signal) => new Request("http://localhost/api/risk", {
  method: "POST", body: JSON.stringify({ repoUrl: url }), signal
});

function setup(t, { branchStatus = 200, invalidRevision = false, wrongTree = false, movingBranch = false, manifestFailure = false, manifestResponses = {}, sourcePaths = ["src/app.js"], sourceResponse } = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(String(url));
    const json = (value, status = 200) => Response.json(value, { status });
    if (url === api) return json({ default_branch: branch });
    if (url === api + "/branches/" + encodeURIComponent(branch))
      return json({ name: branch, commit: { sha: invalidRevision ? "main" : movingBranch && calls.filter(x => x === url).length > 1 ? "d".repeat(40) : commit,
        commit: { tree: { sha: treeSha } } } }, branchStatus);
    if (url === api + "/git/trees/" + treeSha + "?recursive=1")
      return json({ sha: wrongTree ? "c".repeat(40) : treeSha, truncated: false,
        tree: sourcePaths.map(path => ({ type: "blob", path })) });
    // Model the previous branch-based reads as a different revision.
    if (url === api + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1")
      return json({ tree: [{ type: "blob", path: "src/app.js" }], truncated: false });
    if (sourceResponse && String(url).startsWith(raw + "/" + commit + "/src/"))
      return sourceResponse(String(url), options);
    if (url === raw + "/" + commit + "/src/app.js")
      return new Response("eval(input)");
    const manifest = String(url).split("/").at(-1);
    if (String(url).startsWith(raw + "/" + commit + "/") && Object.hasOwn(manifestResponses, manifest))
      return manifestResponses[manifest](options);
    if (url === raw + "/" + commit + "/package.json") {
      if (manifestFailure) throw Error("Manifest transport failed");
      return json({ dependencies: { example: "1.0.0" }, description: "SYNTHETIC_RAW_MANIFEST" });
    }
    if (String(url).startsWith(raw + "/")) return new Response("not found", { status: 404 });
    throw Error("Unexpected mocked request: " + url);
  });
  return calls;
}

test("security route reads the resolved tree and source from one immutable revision", async t => {
  const calls = setup(t);
  const res = await security(request());
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.commitSha, commit);
  assert.equal(result.branch, branch);
  assert.equal(result.scanned, 1);
  assert.equal(result.findings[0].path, "src/app.js");
  assert.deepEqual(calls, [
    api, api + "/branches/" + encodeURIComponent(branch),
    api + "/git/trees/" + treeSha + "?recursive=1", raw + "/" + commit + "/src/app.js"
  ]);
});

test("dependencies route pins every manifest read to the resolved revision", async t => {
  const calls = setup(t);
  const res = await dependencies(request());
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.commitSha, commit);
  assert.equal(result.totalDeclared, 1);
  assert.equal(result.manifests[0].file, "package.json");
  assert.equal(calls.length, 8);
  assert.ok(calls.slice(2).every(url => url.startsWith(raw + "/" + commit + "/")));
});

test("unavailable or malformed revisions fail without falling back to moving refs", async t => {
  for (const route of [security, dependencies, risk]) {
    for (const opts of [{ branchStatus: 404 }, { invalidRevision: true }]) {
      const calls = setup(t, opts);
      const res = await route(request());
      assert.equal(res.status, 500);
      assert.match((await res.json()).error, /revision/);
      assert.equal(calls.length, 2);
      t.mock.restoreAll();
    }
  }
});

test("security rejects a tree with conflicting identity before reading source", async t => {
  const calls = setup(t, { wrongTree: true });
  const res = await security(request());
  assert.equal(res.status, 500);
  assert.match((await res.json()).error, /tree did not match/);
  assert.equal(calls.length, 3);
});

test("risk endpoints reject malformed repository path inputs before network access", async t => {
  const calls = setup(t);
  for (const url of ["https://github.com/fixture/..", "https://github.com/fixture/%2e%2e",
    "https://github.com/fixture/repo/extra", "https://github.com/fixture@elsewhere/repo",
    "https://example.org/fixture/repo"]) {
    for (const route of [security, dependencies, risk])
      assert.equal((await route(request(url))).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("combined risk route resolves a moving branch only once and pins both readers", async t => {
  const calls = setup(t, { movingBranch: true });
  const response = await risk(request());
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.security.commitSha, commit);
  assert.equal(result.dependencies.commitSha, commit);
  assert.equal(result.security.scanned, 1);
  assert.equal(result.dependencies.totalDeclared, 1);
  assert.deepEqual(result.dependencies.manifests, [{ file: "package.json", count: 1 }]);
  assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_RAW_MANIFEST|preview/);
  assert.equal(calls.filter(url => url === api).length, 1);
  assert.equal(calls.filter(url => url === api + "/branches/" + encodeURIComponent(branch)).length, 1);
  const rawCalls = calls.filter(url => url.startsWith(raw));
  assert.equal(rawCalls.length, 7);
  assert.ok(rawCalls.every(url => url.startsWith(raw + "/" + commit + "/")));
});

test("combined route rejects a mismatched tree but identifies a manifest transport failure", async t => {
  setup(t, { wrongTree: true });
  const response = await risk(request());
  assert.equal(response.status, 500);
  const result = await response.json();
  assert.match(result.error, /tree did not match/);
  assert.equal(result.security, undefined);
  assert.equal(result.dependencies, undefined);
  t.mock.restoreAll();
  setup(t, { manifestFailure: true });
  const partial = await risk(request());
  assert.equal(partial.status, 200);
  const report = await partial.json();
  assert.equal(report.dependencies.coverage.incomplete, 1);
  assert.equal(report.dependencies.coverage.statuses[0].status, "unreadable");
  assert.equal(report.security.scanned, 1);
});

test("manifest coverage distinguishes incomplete reads from valid zero and not found", async t => {
  const manifestResponses = {
    "package.json": () => new Response("{broken"),
    "requirements.txt": () => new Response("", { status: 429 }),
    "pyproject.toml": () => new Response("# no counted entries"),
    "go.mod": () => new Response("missing", { status: 404 }),
    "Cargo.toml": () => { throw Error("fixture transport failure"); },
    "pom.xml": () => new Response("x".repeat(262145)),
  };
  setup(t, { manifestResponses });
  const res = await risk(request());
  assert.equal(res.status, 200);
  const { dependencies: d, security: s } = await res.json();
  assert.equal(s.scanned, 1);
  assert.equal(d.totalDeclared, 0);
  assert.deepEqual(d.manifests, [{ file: "pyproject.toml", count: 0 }]);
  assert.deepEqual(d.coverage, {
    checked: 6, counted: 1, notFound: 1, incomplete: 4,
    statuses: [
      { file: "package.json", status: "invalid" },
      { file: "requirements.txt", status: "unreadable" },
      { file: "pyproject.toml", status: "counted" },
      { file: "go.mod", status: "not_found" },
      { file: "Cargo.toml", status: "unreadable" },
      { file: "pom.xml", status: "too_large" },
    ],
  });
});

test("standalone dependency route counts valid empty package objects but rejects invalid shapes", async t => {
  for (const [text, status, count] of [
    ["{}", "counted", 0],
    ['{"dependencies":{"a":"1"},"devDependencies":{"a":"2","b":"3"}}', "counted", 2],
    ["[]", "invalid", 0],
    ["null", "invalid", 0],
    ['{"dependencies":[]}', "invalid", 0],
    ['{"dependencies":{"a":1}}', "invalid", 0],
  ]) {
    setup(t, { manifestResponses: { "package.json": () => new Response(text) } });
    const response = await dependencies(request());
    assert.equal(response.status, 200);
    const report = await response.json();
    assert.equal(report.coverage.statuses[0].status, status);
    assert.equal(report.totalDeclared, count);
    assert.equal(report.manifests.length, status === "counted" ? 1 : 0);
    if (status === "counted") assert.equal(report.manifests[0].preview, text);
    t.mock.restoreAll();
  }
});

test("manifest byte budget cancels oversized streams and accepts exact byte limit", async t => {
  let cancelled = false, pulls = 0;
  const stream = new ReadableStream({
    pull(controller) {
      pulls++;
      controller.enqueue(new Uint8Array(131073).fill(120));
    },
    cancel() { cancelled = true; },
  });
  setup(t, { manifestResponses: {
    "requirements.txt": () => new Response(stream),
    "go.mod": () => new Response("é".repeat(131072)),
  } });
  const response = await dependencies(request());
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(report.coverage.statuses[1].status, "too_large");
  assert.equal(report.coverage.statuses[3].status, "counted");
  assert.ok(cancelled);
  assert.ok(pulls <= 3);
});

test("combined risk route limits source concurrency including response consumption", async t => {
  let active = 0, peak = 0;
  const sourcePaths = Array.from({length: 20}, (_, i) => "src/" + i + ".js");
  setup(t, {sourcePaths, sourceResponse() {
    active++;
    peak = Math.max(peak, active);
    return new Response(new ReadableStream({
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, 5));
        active--;
        controller.enqueue(new TextEncoder().encode("eval(input)"));
        controller.close();
      },
    }, {highWaterMark: 0}));
  }});
  const response = await risk(request());
  assert.equal(response.status, 200);
  const report = await response.json();
  assert.equal(peak, 8);
  assert.equal(active, 0);
  assert.equal(report.security.attempted, 20);
  assert.equal(report.security.scanned, 20);
  assert.equal(report.security.findings.length, 20);
  assert.equal(report.dependencies.totalDeclared, 1);
});

test("cancelled client request starts no GitHub work", async t => {
  const calls = setup(t);
  const controller = new AbortController();
  controller.abort();
  for (const route of [risk, security, dependencies]) {
    const response = await route(request(repoUrl, controller.signal));
    assert.equal(response.status, 499);
  }
  assert.deepEqual(calls, []);
});

test("deadline before snapshot resolution fails closed with no GitHub reads", async t => {
  const calls = setup(t);
  t.mock.method(AbortSignal, "timeout", ms => {
    assert.equal(ms, 25_000);
    return AbortSignal.abort(new DOMException("fixture deadline", "TimeoutError"));
  });
  for (const route of [risk, security, dependencies]) {
    const response = await route(request());
    assert.equal(response.status, 504);
    assert.match((await response.json()).error, /timed out/i);
  }
  assert.deepEqual(calls, []);
});

test("deadline aborts active response bodies and stops queued pinned reads", async t => {
  const deadline = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  const paths = Array.from({length: 20}, (_, i) => "src/" + i + ".js");
  let active = 0, started = 0, aborted = 0;
  const calls = setup(t, {sourcePaths: paths, sourceResponse(url, opts) {
    started++;
    if (!opts?.signal) return new Response("eval(input)");
    active++;
    const signal = opts.signal;
    const stream = new ReadableStream({
      start(controller) {
        const stop = () => {
          active--; aborted++;
          controller.error(signal.reason);
        };
        if (signal.aborted) stop();
        else signal.addEventListener("abort", stop, {once: true});
      }
    });
    if (started === 8) queueMicrotask(() => deadline.abort(new DOMException("fixture deadline", "TimeoutError")));
    return new Response(stream);
  }});
  const response = await risk(request());
  assert.equal(response.status, 504);
  const result = await response.json();
  assert.match(result.error, /timed out/i);
  assert.equal(result.security, undefined);
  assert.equal(result.dependencies, undefined);
  assert.equal(started, 8);
  assert.equal(aborted, 8);
  assert.equal(active, 0);
  assert.equal(calls.filter(x => x.includes("/src/")).length, 8);
});

test("fatal tree identity failure cancels an in-flight manifest body before returning", async t => {
  let started = false, completed = false;
  const calls = setup(t, {wrongTree: true, manifestResponses: {
    "package.json": opts => {
      started = true;
      if (!opts?.signal) return new Response("{}");
      const signal = opts.signal;
      return new Response(new ReadableStream({
        start(controller) {
          const stop = () => {
            completed = true;
            controller.error(signal.reason);
          };
          if (signal.aborted) stop();
          else signal.addEventListener("abort", stop, {once: true});
        }
      }));
    },
  }});
  const response = await risk(request());
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /tree did not match/);
  assert.ok(started);
  assert.ok(completed);
  assert.equal(calls.filter(x => x.startsWith(raw)).length, 1);
});

test("client abort during metadata lookup propagates to the upstream request", async t => {
  const client = new AbortController();
  let aborted = false;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    const signal = options?.signal;
    if (!signal) return Response.json({ default_branch: "main" });
    return await new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, {once: true});
      queueMicrotask(() => client.abort());
    });
  });
  const response = await risk(request(repoUrl, client.signal));
  assert.equal(response.status, 499);
  assert.equal(calls, 1);
  assert.equal(aborted, true);
});
