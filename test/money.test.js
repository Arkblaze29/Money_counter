const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DENOMINATIONS,
  lineTotal,
  sessionTotal,
  formatSGD,
  validateCounts,
  toCSV,
} = require("../src/money");

test("DENOMINATIONS lists SGD notes and coins in cents, largest first", () => {
  const cents = DENOMINATIONS.map((d) => d.cents);
  // No $10000 note and no 5c coin.
  assert.deepEqual(cents, [100000, 10000, 5000, 1000, 500, 200, 100, 50, 20, 10]);
  assert.equal(DENOMINATIONS.filter((d) => d.kind === "note").length, 6);
  assert.equal(DENOMINATIONS.filter((d) => d.kind === "coin").length, 4);
});

test("lineTotal multiplies denomination by count", () => {
  assert.equal(lineTotal(5000, 3), 15000);
  assert.equal(lineTotal(10, 0), 0);
});

test("sessionTotal sums every line exactly, even with coins", () => {
  // 3 x 10c + 1 x 20c = 50c (would be 0.5000000000000001 with floats)
  assert.equal(sessionTotal({ 10: 3, 20: 1 }), 50);
  assert.equal(sessionTotal({ 5000: 2, 100: 1, 10: 1 }), 10110);
  assert.equal(sessionTotal({}), 0);
});

test("old saved counts with removed denominations ($10000, 5c) leave them out", () => {
  // Counts saved before the $10000 note and 5c coin were removed may still
  // hold those keys; they must not come back into totals or CSV exports.
  const counts = { 1000000: 4, 5000: 1, 5: 3 };
  assert.equal(sessionTotal(counts), 5000);
  const row = toCSV([{ createdAt: "2026-12-06T10:00:00.000Z", label: "Old", counts }])
    .trim()
    .split("\r\n")[1];
  assert.match(row, /,"?Old"?,0,0,1,0,0,0,0,0,0,0,50\.00$/);
});

test("formatSGD formats cents as dollars", () => {
  assert.equal(formatSGD(0), "$0.00");
  assert.equal(formatSGD(50), "$0.50");
  assert.equal(formatSGD(123450), "$1,234.50");
  assert.equal(formatSGD(1000000), "$10,000.00");
});

test("validateCounts fills missing denominations with 0", () => {
  const result = validateCounts({ 5000: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.counts["5000"], 2);
  assert.equal(result.counts["10"], 0);
  assert.equal(Object.keys(result.counts).length, DENOMINATIONS.length);
});

test("validateCounts rejects bad input", () => {
  assert.equal(validateCounts(null).ok, false);
  assert.equal(validateCounts([1, 2]).ok, false);
  assert.equal(validateCounts({ 300: 1 }).ok, false, "unknown denomination");
  assert.equal(validateCounts({ 1000000: 1 }).ok, false, "removed $10000 note");
  assert.equal(validateCounts({ 5: 1 }).ok, false, "removed 5c coin");
  assert.equal(validateCounts({ 5000: -1 }).ok, false, "negative");
  assert.equal(validateCounts({ 5000: 1.5 }).ok, false, "fraction");
  assert.equal(validateCounts({ 5000: "2" }).ok, false, "string");
  assert.equal(validateCounts({ 5000: 10_000_001 }).ok, false, "too large");
});

test("toCSV writes a header, one row per session, and escapes labels", () => {
  const csv = toCSV([
    {
      createdAt: "2026-12-06T10:00:00.000Z",
      label: 'Till "A", close',
      counts: { 5000: 2, 10: 3 },
    },
    {
      createdAt: "2026-12-06T11:00:00.000Z",
      label: "=SUM(A1)",
      counts: {},
    },
  ]);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Date,Label,\$1000,.*,10c,Total$/);
  const local = new Date("2026-12-06T10:00:00.000Z");
  const p = (n) => String(n).padStart(2, "0");
  // Built from local getters so it passes in any time zone, including
  // half-hour offsets like UTC+5:30.
  const when = `2026-12-${p(local.getDate())} ${p(local.getHours())}:${p(local.getMinutes())}`;
  assert.ok(lines[1].startsWith(`${when},"Till ""A"", close",0,0,2,`), lines[1]);
  assert.match(lines[1], /,100\.30$/);
  // Labels that would run as spreadsheet formulas are neutralised.
  assert.match(lines[2], /,"'=SUM\(A1\)",/);
});
