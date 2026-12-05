const os = require("node:os");
const path = require("node:path");
const { defineConfig } = require("@playwright/test");

// The app under test gets its own port and a throwaway data file, so
// browser tests never touch data/db.json. Each test resets the data via
// the API, which is why tests run one at a time.
const PORT = 3199;

// One data folder per run (named after the runner's process id), so nothing
// else can share it; e2e/global-teardown.js deletes it afterwards, and
// e2e/global-setup.js clears folders left by runs that were stopped. This file
// is also loaded by worker processes with other ids, but only the main
// process starts the server and runs the teardown.
const DATA_DIR = path.join(os.tmpdir(), `money-counter-e2e-${process.pid}`);
process.env.MONEY_COUNTER_E2E_DIR = DATA_DIR;

module.exports = defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
  globalSetup: "./e2e/global-setup.js",
  globalTeardown: "./e2e/global-teardown.js",
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: "chromium",
  },
  webServer: {
    command: "node server.js",
    url: `http://localhost:${PORT}/api/denominations`,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      DB_FILE: path.join(DATA_DIR, "db.json"),
    },
  },
});
