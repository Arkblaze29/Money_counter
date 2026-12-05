const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// Removes data folders left by earlier runs that were stopped before their
// teardown ran (Ctrl+C, crash). A folder is only removed once the run that
// made it (named by process id) has ended, so a run in progress is safe.
function isRunning(pid) {
  try {
    process.kill(pid, 0); // signal 0 only checks that the process exists
    return true;
  } catch (err) {
    return err.code === "EPERM"; // exists, but belongs to someone else
  }
}

module.exports = async () => {
  for (const entry of fs.readdirSync(os.tmpdir(), { withFileTypes: true })) {
    const match = /^money-counter-e2e-(\d+)$/.exec(entry.name);
    if (!entry.isDirectory() || !match) continue;
    const pid = Number(match[1]);
    if (pid === process.pid || isRunning(pid)) continue;
    fs.rmSync(path.join(os.tmpdir(), entry.name), { recursive: true, force: true });
  }
};
