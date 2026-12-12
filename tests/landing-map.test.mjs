import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {boroughCompare, prepare} from "../counts.js";
import {readRequests} from "../csv.js";
import {buildBoroughPillars, formatPillarSummary, pillarHeightPx} from "../landing-map.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIN_H = 24;
const MAX_H = 148;

// 1. Zero, negative, invalid, and empty input safety
assert.equal(pillarHeightPx(0, 100, {minHeight: MIN_H, maxHeight: MAX_H}), MIN_H);
assert.equal(pillarHeightPx(-10, 100, {minHeight: MIN_H, maxHeight: MAX_H}), MIN_H);
assert.equal(pillarHeightPx(50, 0, {minHeight: MIN_H, maxHeight: MAX_H}), MIN_H);
assert.equal(pillarHeightPx(Number.NaN, 100, {minHeight: MIN_H, maxHeight: MAX_H}), MIN_H);

assert.deepEqual(buildBoroughPillars([]), []);
assert.deepEqual(buildBoroughPillars(null), []);
assert.deepEqual(buildBoroughPillars([{borough: "UNSPECIFIED", total: 4, unresolved: 0}]), []);

// 2. Monotonic increase with square-root scaling and minimum height applied
const lowH = pillarHeightPx(16, 115, {minHeight: MIN_H, maxHeight: MAX_H});
const midH = pillarHeightPx(40, 115, {minHeight: MIN_H, maxHeight: MAX_H});
const highH = pillarHeightPx(115, 115, {minHeight: MIN_H, maxHeight: MAX_H});
assert.ok(lowH > MIN_H);
assert.ok(midH > lowH);
assert.ok(highH === MAX_H);

// Zero-value borough still gets minimum height when other boroughs are non-zero
const zeroRowPillars = buildBoroughPillars([
  {borough: "QUEENS", total: 100, unresolved: 0},
  {borough: "BROOKLYN", total: 100, unresolved: 25},
], "unresolved", {minHeight: MIN_H, maxHeight: MAX_H});
assert.equal(zeroRowPillars.find(p => p.borough === "QUEENS").heightPx, MIN_H);
assert.equal(zeroRowPillars.find(p => p.borough === "BROOKLYN").heightPx, MAX_H);

// 3. Verify against bundled data/requests.csv via readRequests, prepare, boroughCompare
const csvText = fs.readFileSync(path.join(ROOT, "data", "requests.csv"), "utf8");
const rows = prepare(readRequests(csvText));
const compare = boroughCompare(rows);

const unresolvedPillars = buildBoroughPillars(compare, "unresolved", {minHeight: MIN_H, maxHeight: MAX_H});
assert.equal(unresolvedPillars.length, 5);
assert.ok(unresolvedPillars.every(p => p.borough !== "UNSPECIFIED"));

const byName = new Map(unresolvedPillars.map(p => [p.borough, p]));
assert.equal(byName.get("BROOKLYN").total, 2485);
assert.equal(byName.get("BROOKLYN").unresolved, 101);
assert.equal(byName.get("QUEENS").total, 2129);
assert.equal(byName.get("QUEENS").unresolved, 115);
assert.equal(byName.get("BRONX").total, 1651);
assert.equal(byName.get("BRONX").unresolved, 24);
assert.equal(byName.get("MANHATTAN").total, 1460);
assert.equal(byName.get("MANHATTAN").unresolved, 40);
assert.equal(byName.get("STATEN ISLAND").total, 271);
assert.equal(byName.get("STATEN ISLAND").unresolved, 16);

// Check ordering strictly increases with value
assert.ok(byName.get("STATEN ISLAND").heightPx >= MIN_H);
assert.ok(byName.get("BRONX").heightPx > byName.get("STATEN ISLAND").heightPx);
assert.ok(byName.get("MANHATTAN").heightPx > byName.get("BRONX").heightPx);
assert.ok(byName.get("BROOKLYN").heightPx > byName.get("MANHATTAN").heightPx);
assert.equal(byName.get("QUEENS").heightPx, MAX_H);

// Requests total metric check
const totalPillars = buildBoroughPillars(compare, "total", {minHeight: MIN_H, maxHeight: MAX_H});
const totalByName = new Map(totalPillars.map(p => [p.borough, p]));
assert.equal(totalByName.get("BROOKLYN").heightPx, MAX_H);
assert.ok(totalByName.get("QUEENS").heightPx > totalByName.get("BRONX").heightPx);
assert.ok(totalByName.get("BRONX").heightPx > totalByName.get("MANHATTAN").heightPx);
assert.ok(totalByName.get("MANHATTAN").heightPx > totalByName.get("STATEN ISLAND").heightPx);
assert.ok(totalByName.get("STATEN ISLAND").heightPx > MIN_H);

const summary = formatPillarSummary(unresolvedPillars, "unresolved");
assert.match(summary, /Queens: 115 unresolved of 2,129/i);
assert.match(summary, /Brooklyn: 101 unresolved of 2,485/i);

console.log(
  "PASS: landing-map tests passed",
  unresolvedPillars.map(p => `${p.shortLabel}:${p.unresolved}/${p.total}(${p.heightPx}px)`).join(" "),
);
