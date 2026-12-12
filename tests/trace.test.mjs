import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {asOf, distinct, focusRows, handoffText, prepare, reviewGroups, toCsv} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
const rows = prepare(readRequests(text));

const dprRows = focusRows(rows, {}, {agency: "DPR", problem: null});
const tlcRows = focusRows(rows, {}, {agency: "TLC", problem: null});
console.log("focus DPR (no borough):", dprRows.length);
console.log("focus TLC (no borough):", tlcRows.length);

assert.equal(dprRows.length, 94);
assert.equal(tlcRows.length, 50);
assert.ok(dprRows.every(r => r.unresolved && r.agency === "DPR"));
assert.ok(tlcRows.every(r => r.unresolved && r.agency === "TLC"));

const queensRows = rows.filter(r => r.borough === "QUEENS");
const queensReview = reviewGroups(queensRows, "agency");
console.log("QUEENS ranked agencies:", queensReview.groups.length);
for (const group of queensReview.groups) {
  const focused = focusRows(rows, {borough: "QUEENS"}, {agency: group.agency, problem: null});
  assert.equal(
    focused.length,
    group.unresolved,
    `QUEENS ${group.agency}: expected ${group.unresolved}, got ${focused.length}`,
  );
  assert.ok(focused.every(r => r.unresolved === true && r.borough === "QUEENS" && r.agency === group.agency));
}

const unFiltered = focusRows(rows, {}, null);
assert.equal(unFiltered.length, rows.length);
const problemFiltered = focusRows(rows, {borough: "BROOKLYN", problem: "Noise - Residential"}, null);
const expectedFiltered = rows.filter(r => r.borough === "BROOKLYN" && r.problem === "Noise - Residential");
assert.deepEqual(problemFiltered, expectedFiltered);

console.log("PART 1 TRACEABILITY PASSED");

// Part 2: CSV export and handoff summary
const fileAsOf = asOf(rows);
const dprCsv = toCsv(dprRows, fileAsOf);
assert.ok(!dprCsv.includes("\n") || dprCsv.split("\r\n").length === 95);
const dprLines = dprCsv.split("\r\n");
console.log("DPR CSV line count (header + 94 rows):", dprLines.length);
assert.equal(dprLines.length, 95);
assert.equal(
  dprLines[0],
  "Unique Key,Created Date,Closed Date,Agency,Problem,Borough,Status,Age (days)",
);

const specialCsv = toCsv([
  {
    id: "100",
    created: "08/04/2026 12:00:00 AM",
    closed: "",
    agency: "DPR",
    problem: 'Tree, "Fallen"\nBranch',
    borough: "=HYPERLINK(\"http://example.com\")",
    status: "+Open",
    unresolved: true,
    ageHours: 48,
  },
  {
    id: "-1",
    created: "08/04/2026 12:00:00 AM",
    closed: "08/04/2026 01:00:00 AM",
    agency: "@NYPD",
    problem: "Noise",
    borough: "QUEENS",
    status: "Closed",
    unresolved: false,
    ageHours: null,
  },
], fileAsOf);
const specialLines = specialCsv.split("\r\n");
assert.equal(specialLines.length, 3);
assert.ok(specialLines[1].includes('"Tree, ""Fallen""\nBranch"'), "comma, quote and newline escaped");
assert.ok(specialLines[1].includes('"\'=HYPERLINK(""http://example.com"")"'), "formula = prefixed with single quote inside CSV quotes");
assert.ok(specialLines[1].includes("'+Open"), "formula + prefixed with single quote");
assert.ok(specialLines[2].startsWith("'-1,"), "formula - prefixed with single quote");
assert.ok(specialLines[2].includes("'@NYPD"), "formula @ prefixed with single quote");
assert.ok(specialLines[1].endsWith(",2.0"), "unresolved Age (days) exported");
assert.ok(specialLines[2].endsWith(","), "resolved Age (days) empty");
const reparsed = readRequests(specialCsv);
assert.equal(reparsed[0].problem, 'Tree, "Fallen"\nBranch');
assert.equal(reparsed[0].borough, '\'=HYPERLINK("http://example.com")');
assert.equal(toCsv([{id: "1", created: "", closed: "", agency: "A", problem: "=1+1", borough: "B", status: "Open"}]).split("\r\n")[1], "1,,,A,'=1+1,B,Open,");

const allGroups = reviewGroups(rows, "agency").groups;
const dprGroup = allGroups.find(g => g.agency === "DPR");
const dprHandoff = handoffText(dprGroup, {
  borough: null,
  asOf: fileAsOf,
  dayCount: distinct(rows, "day").length,
});
console.log("DPR handoff:", dprHandoff);
assert.equal(
  dprHandoff,
  "DPR: 94 of 278 requests (33.8%) unresolved as of Dec 4, 2026 (latest date in file). Based on the first requests of 4 sampled days; not adjusted for population or full-day volume. Source: NYC Open Data 311.",
);
assert.doesNotMatch(dprHandoff, /\bage\b|\bold\b/i);

const scopedHandoff = handoffText(
  {agency: "DPR", problem: "Damaged Tree", total: 40, unresolved: 10, share: 0.25},
  {borough: "QUEENS", asOf: fileAsOf, dayCount: 4},
);
assert.ok(scopedHandoff.startsWith("DPR · Damaged Tree · QUEENS: 10 of 40 requests (25.0%) unresolved"));

console.log("PART 2 CSV EXPORT AND HANDOFF PASSED");

// Consistent Problem + Borough filtering across Review first, log, CSV, and handoff
const overgrownFilter = {borough: "", problem: "Overgrown Tree/Branches"};
const overgrownScoped = focusRows(rows, overgrownFilter, null);
const overgrownReviewDpr = reviewGroups(overgrownScoped, "agency").groups.find(g => g.agency === "DPR");
const overgrownLogDpr = focusRows(overgrownScoped, {}, {agency: "DPR", problem: null});
const overgrownCsvDpr = toCsv(overgrownLogDpr, fileAsOf).split("\r\n");
const overgrownHandoff = handoffText(
  {...overgrownReviewDpr, problem: overgrownFilter.problem},
  {borough: null, asOf: fileAsOf, dayCount: distinct(rows, "day").length},
);
console.log("Overgrown Tree/Branches DPR unresolved:", overgrownReviewDpr.unresolved, "of", overgrownReviewDpr.total);
assert.equal(overgrownReviewDpr.unresolved, 36);
assert.equal(overgrownLogDpr.length, 36);
assert.equal(overgrownCsvDpr.length - 1, 36);
assert.ok(overgrownHandoff.startsWith("DPR · Overgrown Tree/Branches: 36 of " + overgrownReviewDpr.total));

const queensProblemFilter = {borough: "QUEENS", problem: "Overgrown Tree/Branches"};
const queensScoped = focusRows(rows, queensProblemFilter, null);
const queensDprGroup = reviewGroups(queensScoped, "agency").groups.find(g => g.agency === "DPR");
const queensDprLog = focusRows(queensScoped, {}, {agency: "DPR", problem: null});
const queensDprCsv = toCsv(queensDprLog, fileAsOf).split("\r\n");
const queensDprHandoff = handoffText(
  {...queensDprGroup, problem: queensProblemFilter.problem},
  {borough: "QUEENS", asOf: fileAsOf, dayCount: distinct(rows, "day").length},
);
console.log("QUEENS + Overgrown Tree/Branches DPR unresolved:", queensDprGroup.unresolved, "of", queensDprGroup.total);
assert.equal(queensDprLog.length, queensDprGroup.unresolved);
assert.equal(queensDprCsv.length - 1, queensDprGroup.unresolved);
assert.ok(queensDprHandoff.startsWith(
  `DPR · Overgrown Tree/Branches · QUEENS: ${queensDprGroup.unresolved} of ${queensDprGroup.total}`,
));

console.log("PART 1 FILTER CONSISTENCY PASSED");
