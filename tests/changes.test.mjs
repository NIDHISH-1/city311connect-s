import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {changeCandidates, commonWindow, dayWindowCounts, focusRows, handoffText, prepare} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shiftedPath = path.join(root, "tests", "fixtures", "shifted-35d.csv");
if (!fs.existsSync(shiftedPath)) {
  execFileSync(process.execPath, [path.join(root, "tests", "make-fixtures.mjs")], {stdio: "inherit"});
}

const sampleRows = prepare(readRequests(fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8")));
const win = commonWindow(sampleRows);
console.log("commonWindow:", JSON.stringify(win));
assert.ok(win);
assert.equal(win.startLabel, "12:00 AM");
assert.equal(win.endLabel, "4:33 AM");

const dayCounts = dayWindowCounts(sampleRows);
console.log("dayWindowCounts:", JSON.stringify(dayCounts));
assert.deepEqual(dayCounts, [
  {day: "2026-08-04", weekday: "Tue", count: 647},
  {day: "2026-08-12", weekday: "Wed", count: 677},
  {day: "2026-08-21", weekday: "Fri", count: 728},
  {day: "2026-08-30", weekday: "Sun", count: 2000},
]);

const candidates = changeCandidates(sampleRows);
console.log("changeCandidates:");
for (const c of candidates) {
  console.log(
    `  ${c.day} (${c.weekday}) | ${c.problem}: count=${c.count}, baseline=${c.baseline.toFixed(1)}, ratio=${c.ratio?.toFixed(1)}x`,
  );
}
assert.equal(candidates.length, 4);
assert.ok(candidates.every(c => c.day === "2026-08-30"));

const resNoise = candidates.find(c => c.problem === "Noise - Residential");
const streetNoise = candidates.find(c => c.problem === "Noise - Street/Sidewalk");
const commNoise = candidates.find(c => c.problem === "Noise - Commercial");
const vehNoise = candidates.find(c => c.problem === "Noise - Vehicle");
assert.ok(resNoise && resNoise.count === 695 && Math.abs(resNoise.baseline - 119.333) < 0.2 && !resNoise.lead);
assert.ok(streetNoise && streetNoise.count === 586 && Math.abs(streetNoise.baseline - 66.333) < 0.2 && !streetNoise.lead);
assert.ok(commNoise && commNoise.count === 127 && commNoise.baseline === 13 && !commNoise.lead);
assert.ok(vehNoise && vehNoise.count === 61 && vehNoise.baseline === 15 && vehNoise.lead === true);
assert.equal(candidates.some(c => c.problem === "Building/Use"), false);
assert.equal(candidates.some(c => c.problem === "Illegal Parking"), false);

const first = candidates[0];
const focused = focusRows(sampleRows, {}, {
  kind: "change",
  day: first.day,
  problem: first.problem,
  windowEnd: first.windowEnd,
});
assert.equal(focused.length, first.count);
assert.equal(focused.length, 695);

const changeHandoff = handoffText({kind: "change", ...first});
console.log("Change handoff:", changeHandoff);
assert.equal(
  changeHandoff,
  "Noise - Residential: 695 requests on Aug 30 (Sun) vs an average of 119 on other sampled days in the same 12:00 AM–4:33 AM window. Worth checking; this sample cannot show why.",
);

const shiftedRows = prepare(readRequests(fs.readFileSync(shiftedPath, "utf8")));
const shiftedCounts = dayWindowCounts(shiftedRows);
const shiftedCandidates = changeCandidates(shiftedRows);
console.log("shifted dayWindowCounts:", JSON.stringify(shiftedCounts));
assert.deepEqual(shiftedCounts.map(d => d.count), [647, 677, 728, 2000]);
assert.equal(shiftedCandidates[0].problem, first.problem);
assert.equal(shiftedCandidates[0].count, first.count);
assert.equal(
  (Date.parse(shiftedCandidates[0].day + "T00:00:00Z") - Date.parse(first.day + "T00:00:00Z")) / 86400000,
  35,
);

const queensCounts = dayWindowCounts(sampleRows, win, {borough: "QUEENS"});
const queensCandidates = changeCandidates(sampleRows, {window: win, filters: {borough: "QUEENS"}});
const queensRes = queensCandidates.find(c => c.problem === "Noise - Residential");
console.log("QUEENS dayWindowCounts:", JSON.stringify(queensCounts));
console.log("QUEENS top change:", JSON.stringify(queensRes));
assert.ok(queensCandidates.every(c => c.windowLabel === "12:00 AM–4:33 AM"));
assert.ok(queensRes && queensRes.count === 255 && queensRes.windowLabel === "12:00 AM–4:33 AM");
const queensBaseline = sampleRows.filter(
  r => r.borough === "QUEENS" && r.problem === "Noise - Residential" &&
    r.day !== "2026-08-30" &&
    (r.createdStamp - Date.parse(r.day + "T00:00:00Z")) <= win.endMs,
).length / 3;
assert.ok(Math.abs(queensRes.baseline - queensBaseline) < 1e-9);

const twoDays = sampleRows.filter(r => r.day === "2026-08-04" || r.day === "2026-08-12");
assert.deepEqual(changeCandidates(twoDays), []);

assert.equal(commonWindow([]), null);
assert.deepEqual(dayWindowCounts([]), []);
assert.deepEqual(changeCandidates([]), []);

console.log("PART 1 CHANGES WORTH CHECKING PASSED");
