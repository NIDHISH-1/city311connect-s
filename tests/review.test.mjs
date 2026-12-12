import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {prepare, reviewGroups} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
const rows = prepare(readRequests(text));

const byAgency = reviewGroups(rows, "agency");
console.log("Agency groups count (>=20):", byAgency.groups.length, "smallGroups:", byAgency.smallGroups);
for (const g of byAgency.groups) {
  console.log(
    `  ${g.agency}: total=${g.total}, unresolved=${g.unresolved}, share=${(g.share * 100).toFixed(1)}%, oldestDays=${g.oldestHours !== null ? (g.oldestHours / 24).toFixed(1) : "—"}, medianDays=${g.medianAgeHours !== null ? (g.medianAgeHours / 24).toFixed(1) : "—"}`
  );
}

assert.ok(byAgency.groups.every(g => g.total >= 20), "no group below 20 requests");
const dpr = byAgency.groups.find(g => g.agency === "DPR");
const tlc = byAgency.groups.find(g => g.agency === "TLC");
const hpd = byAgency.groups.find(g => g.agency === "HPD");
assert.ok(dpr, "DPR must be listed");
assert.ok(tlc, "TLC must be listed");
assert.ok(hpd, "HPD must be listed");
assert.ok(Math.abs(dpr.total - 278) <= 5, "DPR total ~ 278: " + dpr.total);
assert.ok(Math.abs(dpr.unresolved - 94) <= 5, "DPR unresolved ~ 94: " + dpr.unresolved);
assert.equal(tlc.total, 65);
assert.ok(tlc.total >= 20);

for (let i = 1; i < byAgency.groups.length; i++) {
  const prev = byAgency.groups[i - 1];
  const curr = byAgency.groups[i];
  assert.ok(
    prev.share > curr.share ||
    (prev.share === curr.share && (prev.oldestHours ?? -1) >= (curr.oldestHours ?? -1)),
    "default sort order must be share desc, then oldestHours desc"
  );
}

const byProblem = reviewGroups(rows, "agency-problem");
console.log("Agency+problem groups count (>=20):", byProblem.groups.length, "smallGroups:", byProblem.smallGroups);
assert.ok(byProblem.groups.every(g => g.total >= 20 && typeof g.problem === "string"));

const empty = reviewGroups([], "agency");
assert.deepEqual(empty, {groups: [], smallGroups: 0});

const emptyAgency = reviewGroups([{agency: "  ", problem: "Noise", unresolved: true, ageHours: 10}], "agency");
assert.deepEqual(emptyAgency, {groups: [], smallGroups: 0});

console.log("PART 2 VERIFICATION PASSED");
