// JSON-file storage. Data is kept in memory and written to disk on every
// change, via a temp file + rename so a crash mid-write can't corrupt it.
// Each change is made on a copy, and the copy only replaces the in-memory
// data once it is safely on disk, so a failed write changes nothing.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

// Windows can briefly lock a file (antivirus, search indexer) so the
// rename fails; these errors are worth a few retries.
const RETRYABLE = new Set(["EPERM", "EBUSY", "EACCES"]);
const RENAME_ATTEMPTS = 5;
const RENAME_DELAY_MS = 50;

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function loadFile(filePath) {
  if (!fs.existsSync(filePath)) return { users: [], sessions: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    throw new Error(
      `Could not read ${filePath}: ${err.message}. Fix or move the file and start again.`,
      { cause: err },
    );
  }
  if (data === null || typeof data !== "object") {
    throw new Error(`Could not read ${filePath}: expected a JSON object.`);
  }
  return {
    users: Array.isArray(data.users) ? data.users : [],
    sessions: Array.isArray(data.sessions) ? data.sessions : [],
  };
}

class Store {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = loadFile(filePath);
  }

  write(data) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    for (let attempt = 1; ; attempt++) {
      try {
        fs.renameSync(tmp, this.filePath);
        return;
      } catch (err) {
        if (!RETRYABLE.has(err.code) || attempt >= RENAME_ATTEMPTS) throw err;
        sleepSync(RENAME_DELAY_MS);
      }
    }
  }

  // Runs change(next) on a copy of the data, saves the copy, then keeps it.
  // If saving throws, this.data is untouched.
  mutate(change) {
    const next = structuredClone(this.data);
    const result = change(next);
    this.write(next);
    this.data = next;
    return result;
  }

  // ----- users -----
  listUsers() {
    return [...this.data.users].sort((a, b) => a.name.localeCompare(b.name));
  }

  getUser(id) {
    return this.data.users.find((u) => u.id === id);
  }

  findUserByName(name) {
    const lower = name.toLowerCase();
    return this.data.users.find((u) => u.name.toLowerCase() === lower);
  }

  createUser(name) {
    const user = { id: randomUUID(), name, createdAt: new Date().toISOString() };
    this.mutate((data) => data.users.push(user));
    return user;
  }

  deleteUser(id) {
    if (!this.getUser(id)) return false;
    this.mutate((data) => {
      data.users = data.users.filter((u) => u.id !== id);
      data.sessions = data.sessions.filter((s) => s.userId !== id);
    });
    return true;
  }

  // ----- sessions -----
  listSessions(userId) {
    return this.data.sessions
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getSession(id) {
    return this.data.sessions.find((s) => s.id === id);
  }

  createSession(userId, label, counts) {
    const now = new Date().toISOString();
    const session = { id: randomUUID(), userId, label, createdAt: now, updatedAt: now, counts };
    this.mutate((data) => data.sessions.push(session));
    return session;
  }

  updateSession(id, label, counts) {
    if (!this.getSession(id)) return null;
    return this.mutate((data) => {
      const session = data.sessions.find((s) => s.id === id);
      session.label = label;
      session.counts = counts;
      session.updatedAt = new Date().toISOString();
      return session;
    });
  }

  deleteSession(id) {
    if (!this.getSession(id)) return false;
    this.mutate((data) => {
      data.sessions = data.sessions.filter((s) => s.id !== id);
    });
    return true;
  }
}

module.exports = { Store };
