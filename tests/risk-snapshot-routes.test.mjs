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
hooks.deregister();

const repoUrl = "https://github.com/fixture/repo";
const api = "https://api.github.com/repos/fixture/repo";
const raw = "https://raw.githubusercontent.com/fixture/repo";
const branch = "release/main";
const commit = "a".repeat(40), treeSha = "b".repeat(40);
const request = (url = repoUrl) => new Request("http://localhost/api/risk", {
  method: "POST", body: JSON.stringify({ repoUrl: url })
});

function setup(t, { branchStatus = 200, invalidRevision = false, wrongTree = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(String(url));
    const json = (value, status = 200) => Response.json(value, { status });
    if (url === api) return json({ default_branch: branch });
    if (url === api + "/branches/" + encodeURIComponent(branch))
      return json({ name: branch, commit: { sha: invalidRevision ? "main" : commit,
        commit: { tree: { sha: treeSha } } } }, branchStatus);
    if (url === api + "/git/trees/" + treeSha + "?recursive=1")
      return json({ sha: wrongTree ? "c".repeat(40) : treeSha, truncated: false,
        tree: [{ type: "blob", path: "src/app.js" }] });
    // Model the previous branch-based reads as a different revision.
    if (url === api + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1")
      return json({ tree: [{ type: "blob", path: "src/app.js" }], truncated: false });
    if (url === raw + "/" + commit + "/src/app.js")
      return new Response("eval(input)");
    if (url === raw + "/" + commit + "/package.json")
      return json({ dependencies: { example: "1.0.0" } });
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
  for (const route of [security, dependencies]) {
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
    for (const route of [security, dependencies])
      assert.equal((await route(request(url))).status, 400);
  }
  assert.deepEqual(calls, []);
});
