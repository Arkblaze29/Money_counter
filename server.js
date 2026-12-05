const path = require("node:path");
const express = require("express");
const { Store } = require("./src/store");
const { DENOMINATIONS, sessionTotal, validateCounts, toCSV } = require("./src/money");

const MAX_NAME = 40;
const MAX_LABEL = 100;

function withTotal(session) {
  return { ...session, total: sessionTotal(session.counts) };
}

// Validates { label, counts } from a request body.
function parseSessionBody(body) {
  const label = typeof body?.label === "string" ? body.label.trim() : "";
  if (label.length > MAX_LABEL) {
    return { error: `label must be at most ${MAX_LABEL} characters` };
  }
  const result = validateCounts(body?.counts);
  if (!result.ok) return { error: result.error };
  return { label, counts: result.counts };
}

function createApp(store) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, "public")));

  app.get("/api/denominations", (req, res) => {
    res.json(DENOMINATIONS);
  });

  // ----- users -----
  app.get("/api/users", (req, res) => {
    res.json(store.listUsers());
  });

  app.post("/api/users", (req, res) => {
    const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
    if (!name || name.length > MAX_NAME) {
      return res.status(400).json({ error: `name must be 1 to ${MAX_NAME} characters` });
    }
    if (store.findUserByName(name)) {
      return res.status(409).json({ error: `a user named "${name}" already exists` });
    }
    res.status(201).json(store.createUser(name));
  });

  app.delete("/api/users/:id", (req, res) => {
    if (!store.deleteUser(req.params.id)) {
      return res.status(404).json({ error: "user not found" });
    }
    res.status(204).end();
  });

  // Loads the user named in :id into req.user, or answers 404.
  function requireUser(req, res, next) {
    req.user = store.getUser(req.params.id);
    if (!req.user) return res.status(404).json({ error: "user not found" });
    next();
  }

  // ----- sessions -----
  app.get("/api/users/:id/sessions", requireUser, (req, res) => {
    res.json(store.listSessions(req.user.id).map(withTotal));
  });

  app.get("/api/users/:id/sessions.csv", requireUser, (req, res) => {
    const safeName = req.user.name.replace(/[^\w-]+/g, "_");
    res.attachment(`money-counter-${safeName}.csv`);
    res.type("text/csv");
    res.send(toCSV(store.listSessions(req.user.id)));
  });

  app.post("/api/users/:id/sessions", requireUser, (req, res) => {
    const parsed = parseSessionBody(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const session = store.createSession(req.user.id, parsed.label, parsed.counts);
    res.status(201).json(withTotal(session));
  });

  app.put("/api/sessions/:id", (req, res) => {
    if (!store.getSession(req.params.id)) {
      return res.status(404).json({ error: "session not found" });
    }
    const parsed = parseSessionBody(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    res.json(withTotal(store.updateSession(req.params.id, parsed.label, parsed.counts)));
  });

  app.delete("/api/sessions/:id", (req, res) => {
    if (!store.deleteSession(req.params.id)) {
      return res.status(404).json({ error: "session not found" });
    }
    res.status(204).end();
  });

  // Malformed JSON bodies and anything unexpected.
  app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
      return res.status(400).json({ error: "request body is not valid JSON" });
    }
    console.error(err);
    res.status(500).json({ error: "internal server error" });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const store = new Store(process.env.DB_FILE || path.join(__dirname, "data", "db.json"));
  createApp(store).listen(port, "127.0.0.1", () => {
    console.log(`Money Counter running at http://localhost:${port}`);
  });
}

module.exports = { createApp };
