import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {boroughCompare, prepare} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const text = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
const rows = prepare(readRequests(text));

const all = boroughCompare(rows, {agency: null});
console.log("Compare boroughs (All agencies):");
for (const entry of all) {
  const med = entry.medianCloseHours === null ? "—" : entry.medianCloseHours.toFixed(2);
  const p90 = entry.p90CloseHours === null ? "—" : entry.p90CloseHours.toFixed(2);
  const nypd = entry.nypdShare === null ? "null" : (entry.nypdShare * 100).toFixed(2) + "%";
  console.log(
    `  ${entry.borough}: total=${entry.total}, unresolved=${entry.unresolved}, ` +
    `share=${(entry.shareUnresolved * 100).toFixed(2)}%, median=${med}h, p90=${p90}h, ` +
    `closedN=${entry.closedN}, nypdShare=${nypd}, smallSample=${entry.smallSample}`,
  );
}

const byName = new Map(all.map(e => [e.borough, e]));
assert.deepEqual(byName.get("BROOKLYN")?.total, 2485);
assert.deepEqual(byName.get("BROOKLYN")?.unresolved, 101);
assert.deepEqual(byName.get("QUEENS")?.total, 2129);
assert.deepEqual(byName.get("QUEENS")?.unresolved, 115);
assert.deepEqual(byName.get("BRONX")?.total, 1651);
assert.deepEqual(byName.get("BRONX")?.unresolved, 24);
assert.deepEqual(byName.get("MANHATTAN")?.total, 1460);
assert.deepEqual(byName.get("MANHATTAN")?.unresolved, 40);
assert.deepEqual(byName.get("STATEN ISLAND")?.total, 271);
assert.deepEqual(byName.get("STATEN ISLAND")?.unresolved, 16);
assert.deepEqual(byName.get("UNSPECIFIED")?.total, 4);
assert.deepEqual(byName.get("UNSPECIFIED")?.unresolved, 0);
assert.equal(byName.get("UNSPECIFIED")?.smallSample, true);
assert.equal(all[all.length - 1].borough, "UNSPECIFIED");

const ranked = all.filter(e => !e.smallSample);
for (let i = 1; i < ranked.length; i++) {
  assert.ok(ranked[i - 1].shareUnresolved >= ranked[i].shareUnresolved, "ranked must be share desc");
}

assert.ok(Math.abs(byName.get("BROOKLYN").medianCloseHours - 3.4) < 0.2);
assert.ok(Math.abs(byName.get("QUEENS").medianCloseHours - 3.4) < 0.2);
assert.ok(Math.abs(byName.get("BRONX").medianCloseHours - 3.6) < 0.2);
assert.ok(Math.abs(byName.get("MANHATTAN").medianCloseHours - 4.4) < 0.2);
assert.ok(Math.abs(byName.get("STATEN ISLAND").medianCloseHours - 21.8) < 0.5);

assert.ok(Math.abs(byName.get("BROOKLYN").nypdShare * 100 - 57) < 1.5);
assert.ok(Math.abs(byName.get("QUEENS").nypdShare * 100 - 60) < 1.5);
assert.ok(Math.abs(byName.get("BRONX").nypdShare * 100 - 64) < 1.5);
assert.ok(Math.abs(byName.get("MANHATTAN").nypdShare * 100 - 48) < 1.5);
assert.ok(Math.abs(byName.get("STATEN ISLAND").nypdShare * 100 - 37) < 1.5);

const nypdOnly = boroughCompare(rows, {agency: "NYPD"});
console.log("Compare boroughs (NYPD only):", nypdOnly.map(e => `${e.borough}:${e.total}`).join(", "));
assert.ok(nypdOnly.length > 0);
assert.ok(nypdOnly.every(e => e.nypdShare === null), "nypdShare must be null when agency is selected");

assert.deepEqual(boroughCompare([], {agency: null}), []);
assert.deepEqual(boroughCompare([], {agency: "NYPD"}), []);

console.log("PART 1 BOROUGH COMPARISON PASSED");
