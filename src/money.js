// Pure money logic. All amounts are integer cents so coin totals stay exact.

const DENOMINATIONS = [
  { cents: 1000000, label: "$10000", kind: "note" },
  { cents: 100000, label: "$1000", kind: "note" },
  { cents: 10000, label: "$100", kind: "note" },
  { cents: 5000, label: "$50", kind: "note" },
  { cents: 1000, label: "$10", kind: "note" },
  { cents: 500, label: "$5", kind: "note" },
  { cents: 200, label: "$2", kind: "note" },
  { cents: 100, label: "$1", kind: "coin" },
  { cents: 50, label: "50c", kind: "coin" },
  { cents: 20, label: "20c", kind: "coin" },
  { cents: 10, label: "10c", kind: "coin" },
  { cents: 5, label: "5c", kind: "coin" },
];

const MAX_COUNT = 10_000_000;

function lineTotal(cents, count) {
  return cents * count;
}

function sessionTotal(counts) {
  let total = 0;
  for (const d of DENOMINATIONS) {
    total += lineTotal(d.cents, counts[d.cents] || 0);
  }
  return total;
}

function formatSGD(cents) {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars}.${rest}`;
}

// Returns { ok: true, counts } with every denomination present,
// or { ok: false, error } describing the first problem found.
function validateCounts(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "counts must be an object" };
  }
  const known = new Set(DENOMINATIONS.map((d) => String(d.cents)));
  for (const [key, value] of Object.entries(input)) {
    if (!known.has(key)) {
      return { ok: false, error: `unknown denomination: ${key}` };
    }
    if (!Number.isInteger(value) || value < 0 || value > MAX_COUNT) {
      return {
        ok: false,
        error: `count for ${key} must be a whole number from 0 to ${MAX_COUNT}`,
      };
    }
  }
  const counts = {};
  for (const d of DENOMINATIONS) {
    counts[d.cents] = input[d.cents] || 0;
  }
  return { ok: true, counts };
}

function csvField(value) {
  let text = String(value);
  // Stop spreadsheets from running a label as a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  if (/[",\r\n']/.test(text)) text = '"' + text.replace(/"/g, '""') + '"';
  return text;
}

// "2026-12-06 00:26" in the machine's local time zone, which spreadsheets
// read as a date (an ISO string in UTC can land on the wrong day).
function localDateTime(iso) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function toCSV(sessions) {
  const header = ["Date", "Label", ...DENOMINATIONS.map((d) => d.label), "Total"];
  const rows = sessions.map((s) => [
    localDateTime(s.createdAt),
    s.label,
    ...DENOMINATIONS.map((d) => s.counts[d.cents] || 0),
    formatSGD(sessionTotal(s.counts)).replace(/[$,]/g, ""),
  ]);
  return [header, ...rows].map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

module.exports = {
  DENOMINATIONS,
  MAX_COUNT,
  lineTotal,
  sessionTotal,
  formatSGD,
  validateCounts,
  toCSV,
};
