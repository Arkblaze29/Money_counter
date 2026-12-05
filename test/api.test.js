const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../server");
const { Store } = require("../src/store");

let server;
let base;
let dir;
let dbFile;

test.before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "money-counter-"));
  dbFile = path.join(dir, "db.json");
  server = createApp(new Store(dbFile)).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function api(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json, text, headers: res.headers };
}

test("full flow: users, sessions, isolation, CSV, persistence", async () => {
  const denoms = await api("GET", "/api/denominations");
  assert.equal(denoms.json.length, 12);

  // Users
  const alice = (await api("POST", "/api/users", { name: "  Alice " })).json;
  assert.equal(alice.name, "Alice");
  const bob = (await api("POST", "/api/users", { name: "Bob" })).json;
  assert.equal((await api("POST", "/api/users", { name: "alice" })).status, 409);
  assert.equal((await api("POST", "/api/users", { name: "" })).status, 400);
  assert.deepEqual(
    (await api("GET", "/api/users")).json.map((u) => u.name),
    ["Alice", "Bob"],
  );

  // Sessions are per user
  const created = await api("POST", `/api/users/${alice.id}/sessions`, {
    label: "Till close",
    counts: { 5000: 2, 10: 3, 20: 1 },
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.total, 10050);
  await api("POST", `/api/users/${bob.id}/sessions`, { label: "Bob's", counts: { 100: 1 } });

  const aliceSessions = (await api("GET", `/api/users/${alice.id}/sessions`)).json;
  assert.equal(aliceSessions.length, 1);
  assert.equal(aliceSessions[0].label, "Till close");

  // Validation
  const bad = await api("POST", `/api/users/${alice.id}/sessions`, { counts: { 5000: -1 } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /5000/);
  assert.equal((await api("GET", "/api/users/nope/sessions")).status, 404);

  // Update
  const updated = await api("PUT", `/api/sessions/${created.json.id}`, {
    label: "Till close (fixed)",
    counts: { 5000: 1 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.json.total, 5000);
  assert.equal(updated.json.createdAt, created.json.createdAt);

  // CSV
  const csv = await api("GET", `/api/users/${alice.id}/sessions.csv`);
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(csv.headers.get("content-disposition"), /money-counter-Alice\.csv/);
  assert.match(csv.text, /Till close \(fixed\).*,50\.00\r\n$/);

  // Data survives a "restart" (new Store reading the same file)
  const reloaded = new Store(dbFile);
  assert.equal(reloaded.listUsers().length, 2);
  assert.equal(reloaded.listSessions(alice.id)[0].label, "Till close (fixed)");

  // Deleting a user removes their sessions
  assert.equal((await api("DELETE", `/api/users/${bob.id}`)).status, 204);
  assert.equal(new Store(dbFile).data.sessions.length, 1);

  // Delete session
  assert.equal((await api("DELETE", `/api/sessions/${created.json.id}`)).status, 204);
  assert.equal((await api("DELETE", `/api/sessions/${created.json.id}`)).status, 404);
});

// fetch() won't let us set Host, so use http.request directly.
function getWithHost(host, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: server.address().port, path: urlPath, headers: { Host: host } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

test("requests addressed to another hostname are refused (DNS rebinding)", async () => {
  const port = server.address().port;
  assert.equal(await getWithHost(`evil.example:${port}`, "/api/users"), 403);
  assert.equal(await getWithHost(`evil.example:${port}`, "/"), 403);
  assert.equal(await getWithHost(`localhost:${port}`, "/api/users"), 200);
  assert.equal(await getWithHost(`[::1]:${port}`, "/api/users"), 200);
});

test("CSV file name keeps non-Latin user names", async () => {
  const user = (await api("POST", "/api/users", { name: "陈" })).json;
  const csv = await api("GET", `/api/users/${user.id}/sessions.csv`);
  assert.match(csv.headers.get("content-disposition"), /money-counter-%E9%99%88\.csv/);
});

test("malformed JSON gets a 400, not a crash", async () => {
  const res = await fetch(base + "/api/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(res.status, 400);
});
