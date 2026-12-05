const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Store } = require("../src/store");

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "money-store-"));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "db.json");
}

test("a corrupt data file gives an error naming the file", () => {
  const file = tempFile();
  fs.writeFileSync(file, '{"users": [],}');
  assert.throws(
    () => new Store(file),
    (err) => err.message.includes(file),
  );
});

test("missing users or sessions arrays default to empty", () => {
  const file = tempFile();
  fs.writeFileSync(file, "{}");
  const store = new Store(file);
  assert.deepEqual(store.listUsers(), []);
  assert.deepEqual(store.listSessions("x"), []);
});

test("a failed write leaves the in-memory data unchanged", (t) => {
  const store = new Store(tempFile());
  const user = store.createUser("Alice");
  store.createSession(user.id, "First", { 5000: 1 });

  t.mock.method(fs, "renameSync", () => {
    throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
  });
  assert.throws(() => store.createUser("Bob"), /disk full/);
  assert.throws(() => store.updateSession(store.listSessions(user.id)[0].id, "Changed", {}));
  assert.throws(() => store.deleteUser(user.id));
  t.mock.restoreAll();

  assert.deepEqual(
    store.listUsers().map((u) => u.name),
    ["Alice"],
  );
  assert.equal(store.listSessions(user.id)[0].label, "First");
});

test("a briefly locked file is retried instead of failing", (t) => {
  const file = tempFile();
  const store = new Store(file);
  const realRename = fs.renameSync;
  let calls = 0;
  t.mock.method(fs, "renameSync", (from, to) => {
    calls++;
    if (calls < 3) throw Object.assign(new Error("locked"), { code: "EPERM" });
    return realRename(from, to);
  });
  store.createUser("Alice");
  t.mock.restoreAll();
  assert.equal(calls, 3);
  assert.equal(new Store(file).listUsers()[0].name, "Alice");
});
