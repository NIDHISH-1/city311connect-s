import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {asOf, prepare, qualityNotes} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
const rows = prepare(readRequests(text));

const latest = asOf(rows);
const latestDay = latest === null ? null : new Date(latest).toISOString().slice(0, 10);
const unresolved = rows.filter(r => r.unresolved);
const badUnresolvedAges = unresolved.filter(r =>
  r.createdStamp !== null && (!Number.isFinite(r.ageHours) || r.ageHours < 0)
);
const resolvedWithAge = rows.filter(r => !r.unresolved && r.ageHours !== null);
const mismatch = rows.filter(r => r.statusMismatch);
const notes = qualityNotes(rows);

console.log("Total rows:", rows.length);
console.log("asOf date:", latestDay);
console.log("Unresolved count:", unresolved.length);
console.log("statusMismatch count:", mismatch.length);
console.log("Unresolved missing/negative ageHours (with valid created):", badUnresolvedAges.length);
console.log("Resolved rows with non-null ageHours:", resolvedWithAge.length);
console.log("qualityNotes:", JSON.stringify(notes));

assert.equal(latestDay, "2026-12-04");
assert.ok(Math.abs(unresolved.length - 296) <= 20, "unexpected unresolved count: " + unresolved.length);
assert.equal(badUnresolvedAges.length, 0);
assert.equal(resolvedWithAge.length, 0);
assert.equal(notes.statusMismatch, mismatch.length);
assert.equal(asOf([]), null);

console.log("PART 1 VERIFICATION PASSED");
