// JSON-file storage. Data is kept in memory and written to disk on every
// change, via a temp file + rename so a crash mid-write can't corrupt it.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

class Store {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = { users: [], sessions: [] };
    if (fs.existsSync(filePath)) {
      this.data = JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.filePath);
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
    this.data.users.push(user);
    this.save();
    return user;
  }

  deleteUser(id) {
    const before = this.data.users.length;
    this.data.users = this.data.users.filter((u) => u.id !== id);
    if (this.data.users.length === before) return false;
    this.data.sessions = this.data.sessions.filter((s) => s.userId !== id);
    this.save();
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
    this.data.sessions.push(session);
    this.save();
    return session;
  }

  updateSession(id, label, counts) {
    const session = this.getSession(id);
    if (!session) return null;
    session.label = label;
    session.counts = counts;
    session.updatedAt = new Date().toISOString();
    this.save();
    return session;
  }

  deleteSession(id) {
    const before = this.data.sessions.length;
    this.data.sessions = this.data.sessions.filter((s) => s.id !== id);
    if (this.data.sessions.length === before) return false;
    this.save();
    return true;
  }
}

module.exports = { Store };
