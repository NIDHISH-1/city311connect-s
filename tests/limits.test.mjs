import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {prepare, sampleFacts} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesDir = path.join(root, "tests", "fixtures");
const shiftedPath = path.join(fixturesDir, "shifted-35d.csv");
const headerOnlyPath = path.join(fixturesDir, "header-only.csv");

if (!fs.existsSync(shiftedPath) || !fs.existsSync(headerOnlyPath)) {
  execFileSync(process.execPath, [path.join(root, "tests", "make-fixtures.mjs")], {stdio: "inherit"});
}

const sampleRows = prepare(readRequests(fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8")));
const facts = sampleFacts(sampleRows);

console.log("Sample facts:", JSON.stringify({
  dayCount: facts.dayCount,
  total: facts.total,
  asOf: new Date(facts.asOf).toISOString().slice(0, 10),
  days: facts.days,
  quality: facts.quality,
}));

assert.equal(facts.dayCount, 4);
assert.equal(facts.total, 8000);
assert.deepEqual(
  facts.days.map(d => [d.day, d.count]),
  [
    ["2026-08-04", 2000],
    ["2026-08-12", 2000],
    ["2026-08-21", 2000],
    ["2026-08-30", 2000],
  ],
);
assert.ok(facts.days.every(d => d.startTime === "12:00 AM"), "all windows start at 12:00 AM");
const aug30 = facts.days.find(d => d.day === "2026-08-30");
assert.ok(aug30 && /^4:3[234] AM$/.test(aug30.endTime), "Aug 30 endTime near 4:33 AM: " + aug30?.endTime);

const shiftedRows = prepare(readRequests(fs.readFileSync(shiftedPath, "utf8")));
const shiftedFacts = sampleFacts(shiftedRows);
console.log("Shifted-35d facts:", JSON.stringify({
  dayCount: shiftedFacts.dayCount,
  total: shiftedFacts.total,
  asOf: new Date(shiftedFacts.asOf).toISOString().slice(0, 10),
  days: shiftedFacts.days,
}));

assert.equal(shiftedFacts.dayCount, 4);
assert.equal(shiftedFacts.total, 8000);
assert.equal(shiftedFacts.asOf, facts.asOf + 35 * 86400000);
assert.deepEqual(
  shiftedFacts.days.map((d, i) => ({
    dayDiff: (Date.parse(d.day + "T00:00:00Z") - Date.parse(facts.days[i].day + "T00:00:00Z")) / 86400000,
    count: d.count,
    window: d.window,
  })),
  facts.days.map(d => ({dayDiff: 35, count: d.count, window: d.window})),
);

const headerOnlyRows = prepare(readRequests(fs.readFileSync(headerOnlyPath, "utf8")));
const headerFacts = sampleFacts(headerOnlyRows);
assert.equal(headerFacts.dayCount, 0);
assert.equal(headerFacts.total, 0);
assert.deepEqual(headerFacts.days, []);
assert.equal(headerFacts.asOf, null);

console.log("PART 2 LIMITS PANEL PASSED");
