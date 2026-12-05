const os = require("node:os");
const path = require("node:path");
const { defineConfig } = require("@playwright/test");

// The app under test gets its own port and a throwaway data file, so
// browser tests never touch data/db.json. Each test resets the data via
// the API, which is why tests run one at a time.
const PORT = 3199;

module.exports = defineConfig({
  testDir: "e2e",
  workers: 1,
  fullyParallel: false,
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
      DB_FILE: path.join(os.tmpdir(), "money-counter-e2e", "db.json"),
    },
  },
});
