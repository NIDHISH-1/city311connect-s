import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {prepare, shiftBriefing} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const rows = prepare(readRequests(fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8")));

const briefing = shiftBriefing(rows);
console.log("Shift briefing (all):\n" + briefing);

assert.match(briefing, /Dec 4, 2026/);
assert.match(briefing, /TLC 50 of 65 \(76\.9%\)/);
assert.match(briefing, /DPR 94 of 278 \(33\.8%\)/);
assert.match(briefing, /DHS 17 of 147 \(11\.6%\)/);
assert.match(briefing, /Noise - Residential on Aug 30 \(Sun\)/);
assert.match(briefing, /One day vs 3 other sampled days \(Tue, Wed, Fri\); cause unknown\./);
assert.match(briefing, /4 sampled days, 12:00 AM–4:33 AM window/);
assert.match(briefing, /not adjusted for population/i);
assert.doesNotMatch(briefing, /days old/i);
assert.doesNotMatch(briefing, /\bage\b/i);

const queensBriefing = shiftBriefing(rows, {borough: "QUEENS"});
console.log("\nShift briefing (QUEENS):\n" + queensBriefing);
assert.match(queensBriefing, /\(QUEENS\)/);
assert.match(queensBriefing, /DPR 48 of 95 \(50\.5%\)/);
assert.match(queensBriefing, /Noise - Residential on Aug 30 \(Sun\) — 255 vs .* in 12:00 AM–4:33 AM\. One day vs 3 other sampled days \(Tue, Wed, Fri\); cause unknown\./);
assert.match(queensBriefing, /4 sampled days, 12:00 AM–4:33 AM window/);
assert.doesNotMatch(queensBriefing, /days old/i);

const emptyBriefing = shiftBriefing([]);
assert.match(emptyBriefing, /no dated requests loaded/i);

const streetQueens = shiftBriefing(rows, {borough: "QUEENS", problem: "Noise - Street/Sidewalk"});
console.log("\nShift briefing (QUEENS + Noise - Street/Sidewalk):\n" + streetQueens);
assert.match(
  streetQueens,
  /Top desks to review \(min 20 requests\): none, no unresolved requests among desks with at least 20 requests in this view\./,
);
assert.doesNotMatch(streetQueens, /\b0 of\b/);
assert.match(streetQueens, /One day vs 3 other sampled days \(Tue, Wed, Fri\); cause unknown\./);
assert.match(streetQueens, /\(lead, not a finding\)/);

console.log("PART 3 SHIFT BRIEFING PASSED");
