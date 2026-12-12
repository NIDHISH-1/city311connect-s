import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readRequests} from "../csv.js";
import {daily, elapsedStats, prepare, qualityNotes} from "../counts.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log("PASS:", name);
  } catch (error) {
    failures++;
    console.error("FAIL:", name);
    console.error(" ", error.message);
  }
}

await check("bundled sample", () => {
  const text = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
  const rows = prepare(readRequests(text));
  assert.equal(rows.length, 8000);
  const days = daily(rows);
  assert.deepEqual(days, [
    ["2026-08-04", 2000],
    ["2026-08-12", 2000],
    ["2026-08-21", 2000],
    ["2026-08-30", 2000],
  ]);
  const stats = elapsedStats(rows);
  assert.equal(stats.n, 7732);
  assert.ok(Math.abs(stats.median - 3.69) < 0.1);
  const quality = qualityNotes(rows);
  assert.equal(quality.blankClosed, 257);
  assert.equal(quality.badTimes, 11);
  assert.equal(quality.noBorough, 4);
  assert.equal(quality.flatDays, true);
});

await check("ISO-date file matches US format and case-insensitive aliases", () => {
  const isoCsv = [
    "UNIQUE_KEY,CREATED_DATE,CLOSED_DATE,Agency,Complaint_Type,Borough,Status",
    "1,2026-08-05T00:12:03.000,2026-08-05T02:12:03.000,NYPD,Noise - Street,BROOKLYN,Closed",
    "2,2026-08-06T14:30:00.000,2026-08-06T15:00:00.000,DOT,Street Light Condition,QUEENS,Closed",
  ].join("\n");
  const usCsv = [
    "Unique Key,Created Date,Closed Date,Agency,Problem,Borough,Status",
    "1,08/05/2026 12:12:03 AM,08/05/2026 02:12:03 AM,NYPD,Noise - Street,BROOKLYN,Closed",
    "2,08/06/2026 02:30:00 PM,08/06/2026 03:00:00 PM,DOT,Street Light Condition,QUEENS,Closed",
  ].join("\n");
  const isoRows = prepare(readRequests(isoCsv));
  const usRows = prepare(readRequests(usCsv));
  assert.equal(isoRows.length, 2);
  assert.deepEqual(
    isoRows.map(r => ({stamp: r.createdStamp, day: r.day, elapsed: r.elapsed})),
    usRows.map(r => ({stamp: r.createdStamp, day: r.day, elapsed: r.elapsed})),
  );
  assert.equal(isoRows[0].day, "2026-08-05");
  assert.equal(isoRows[0].elapsed, 2);
  assert.equal(isoRows[1].elapsed, 0.5);
});

await check("missing column throws clear error and preserves previous data in board.js", async () => {
  const badCsv = [
    "Unique Key,Created Date,Closed Date,Agency,Problem,Borough",
    "1,08/05/2026 12:12:03 AM,08/05/2026 02:12:03 AM,NYPD,Noise,BROOKLYN",
  ].join("\n");
  assert.throws(() => readRequests(badCsv), /status/i);

  const badFieldCountCsv = [
    "Unique Key,Created Date,Closed Date,Agency,Problem,Borough,Status",
    "1,08/05/2026 12:12:03 AM,08/05/2026 02:12:03 AM,NYPD,Noise,BROOKLYN",
  ].join("\n");
  assert.throws(() => readRequests(badFieldCountCsv), /row 2/i);

  // Exercise board.js DOM behavior on failed upload after sample load
  const elements = new Map();
  function createEl(tag, id = "") {
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      id,
      value: "",
      textContent: "",
      hidden: false,
      disabled: false,
      colSpan: 1,
      className: "",
      dataset: {},
      files: [],
      options: [],
      children: [],
      attributes: {},
      style: {},
      setAttribute(k, v) { this.attributes[k] = String(v); },
      removeAttribute(k) { delete this.attributes[k]; },
      closest() { return el; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      async dispatch(type) {
        for (const fn of listeners.get(type) || []) await fn({preventDefault() {}});
      },
      replaceChildren(...nodes) { this.children = nodes; this.value = ""; },
      add(opt) { this.options.push(opt); this.children.push(opt); },
      append(...nodes) { this.children.push(...nodes); },
    };
    return el;
  }
  const getId = id => {
    if (!elements.has(id)) elements.set(id, createEl("div", id));
    return elements.get(id);
  };
  const sampleText = fs.readFileSync(path.join(root, "data", "requests.csv"), "utf8");
  globalThis.document = {
    getElementById: getId,
    querySelectorAll: () => [],
    createElement: tag => createEl(tag),
    createElementNS: (_ns, tag) => createEl(tag),
  };
  globalThis.Option = class Option {
    constructor(text, value) { this.text = text; this.value = value; }
  };
  globalThis.fetch = async () => ({ok: true, text: async () => sampleText});

  await import("../board.js");
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(getId("count").textContent, "8,000");
  assert.equal(getId("source-name").textContent, "NYC Open Data · August request sample");

  const upload = getId("upload");
  upload.files = [{name: "missing-status.csv", text: async () => badCsv}];
  await upload.dispatch("change");
  assert.match(getId("status").textContent, /status/i);
  assert.equal(getId("count").textContent, "8,000");
  assert.equal(getId("source-name").textContent, "NYC Open Data · August request sample");
  assert.ok(getId("requests").children.length > 0);
});

await check("blank Closed Date produces null elapsed and quality note", () => {
  const csv = [
    "Unique Key,Created Date,Closed Date,Agency,Problem,Borough,Status",
    "1,08/05/2026 12:00:00 AM,,NYPD,Noise,BROOKLYN,Open",
  ].join("\n");
  const rows = prepare(readRequests(csv));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].elapsed, null);
  assert.equal(elapsedStats(rows), null);
  assert.equal(qualityNotes(rows).blankClosed, 1);
});

if (failures > 0) {
  console.error(failures + " check(s) failed.");
  process.exit(1);
}
console.log("All checks passed.");
