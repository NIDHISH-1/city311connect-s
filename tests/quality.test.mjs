import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {asOf, focusRows, prepare, qualityNotes, toCsv} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const unreadablePath = path.join(root, "tests", "fixtures", "unreadable-and-z.csv");
if (!fs.existsSync(unreadablePath)) {
  execFileSync(process.execPath, [path.join(root, "tests", "make-fixtures.mjs")], {stdio: "inherit"});
}

const sampleRows = prepare(readRequests(fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8")));
const sampleNotes = qualityNotes(sampleRows);
console.log("Sample quality notes:", JSON.stringify(sampleNotes));

assert.equal(sampleNotes.blankClosed, 257);
assert.equal(sampleNotes.badTimes, 11);
assert.equal(sampleNotes.noBorough, 4);
assert.equal(sampleNotes.statusMismatch, 39);

const sampleAsOf = asOf(sampleRows);
for (const issue of ["blankClosed", "badTimes", "noBorough", "statusMismatch"]) {
  const focused = focusRows(sampleRows, {}, {kind: "quality", issue});
  console.log(`  quality focus ${issue}: count=${focused.length}`);
  assert.equal(focused.length, sampleNotes[issue]);
  const csvLines = toCsv(focused, sampleAsOf).split("\r\n");
  assert.equal(csvLines.length, sampleNotes[issue] + 1);
}

const unreadableRows = prepare(readRequests(fs.readFileSync(unreadablePath, "utf8")));
const unreadableNotes = qualityNotes(unreadableRows);
console.log("Unreadable fixture unreadableCreated:", unreadableNotes.unreadableCreated);
assert.equal(unreadableNotes.unreadableCreated, 10);
const unreadableFocused = focusRows(unreadableRows, {}, {kind: "quality", issue: "unreadableCreated"});
assert.equal(unreadableFocused.length, 10);

console.log("PART 2 CLICKABLE QUALITY NOTES PASSED");
