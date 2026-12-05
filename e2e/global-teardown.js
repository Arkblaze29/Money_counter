const fs = require("node:fs");

// Deletes this run's throwaway data folder (set in playwright.config.js).
module.exports = async () => {
  const dir = process.env.MONEY_COUNTER_E2E_DIR;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
};
