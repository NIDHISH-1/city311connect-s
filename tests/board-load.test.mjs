import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesDir = path.join(root, "tests", "fixtures");
if (!fs.existsSync(fixturesDir) || !fs.readdirSync(fixturesDir).some(name => name.endsWith(".csv"))) {
  execFileSync(process.execPath, [path.join(root, "tests", "make-fixtures.mjs")], {stdio: "inherit"});
}
const fixtureNames = fs.readdirSync(fixturesDir).filter(name => name.endsWith(".csv")).sort();

const elements = new Map();
function createEl(tag, id = "") {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: "",
    textContent: "",
    className: "",
    hidden: false,
    disabled: false,
    colSpan: 1,
    scope: "",
    title: "",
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
      for (const fn of listeners.get(type) || []) {
        await fn({preventDefault() {}, stopPropagation() {}});
      }
    },
    replaceChildren(...nodes) {
      this.children = nodes;
      if (this.tagName === "SELECT") {
        this.options = nodes;
        this.value = nodes[0]?.value ?? "";
      }
    },
    add(opt) {
      this.options.push(opt);
      this.children.push(opt);
    },
    append(...nodes) { this.children.push(...nodes); },
  };
  return el;
}

const getId = id => {
  if (!elements.has(id)) {
    const tag = ["borough", "problem", "review-group", "review-sort", "compare-agency"].includes(id)
      ? "select"
      : "div";
    elements.set(id, createEl(tag, id));
  }
  return elements.get(id);
};

const consoleErrors = [];
const originalConsoleError = console.error;
console.error = (...args) => {
  consoleErrors.push(args.join(" "));
  originalConsoleError(...args);
};

try {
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
  await new Promise(resolve => setTimeout(resolve, 30));

  assert.equal(getId("count").textContent, "8,000");
  assert.equal(getId("status").textContent, "8,000 requests loaded");
  assert.match(getId("as-of").textContent, /Dec 4, 2026/);
  assert.ok(getId("compare-rows").children.length === 6);

  // Test keyboard/click interaction on Compare boroughs + controls
  getId("review-group").value = "agency-problem";
  await getId("review-group").dispatch("change");
  assert.equal(getId("review-head").children[0].children[1].textContent, "Problem");

  getId("review-sort").value = "unresolved";
  await getId("review-sort").dispatch("change");

  getId("compare-agency").value = "NYPD";
  await getId("compare-agency").dispatch("change");
  assert.equal(getId("compare-head").children[0].children.length, 7);

  getId("compare-agency").value = "";
  await getId("compare-agency").dispatch("change");
  assert.equal(getId("compare-head").children[0].children.length, 8);

  // Click first borough row button (STATEN ISLAND)
  await getId("compare-rows").children[0].children[0].children[0].dispatch("click");
  assert.equal(getId("borough").value, "STATEN ISLAND");
  assert.equal(getId("count").textContent, "271");

  const upload = getId("upload");
  const loadFixture = async name => {
    const content = fs.readFileSync(path.join(fixturesDir, name), "utf8");
    upload.files = [{name, text: async () => content}];
    await upload.dispatch("change");
  };

  let lastGoodSource = getId("source-name").textContent;
  let lastGoodCount = getId("count").textContent;
  const loadedFixtures = [];
  for (const name of fixtureNames) {
    if (name === "header-only.csv" || name === "empty.csv") continue;
    await loadFixture(name);
    loadedFixtures.push(name);
    if (name === "missing-agency.csv") {
      assert.match(getId("status").textContent, /\bagency\b/i);
      assert.equal(getId("count").textContent, lastGoodCount);
      assert.equal(getId("source-name").textContent, lastGoodSource);
    } else {
      assert.equal(getId("count").textContent, "8,000");
      assert.equal(getId("status").textContent, "8,000 requests loaded");
      if (name === "shifted-35d.csv") assert.match(getId("as-of").textContent, /Jan 8, 2027/);
      if (name === "unreadable-and-z.csv") assert.equal(getId("quality-notes").hidden, false);
      lastGoodSource = name;
      lastGoodCount = "8,000";
    }
  }

  await loadFixture("header-only.csv");
  loadedFixtures.push("header-only.csv");
  assert.equal(getId("count").textContent, "0");
  assert.equal(getId("status").textContent, "0 requests loaded");

  await loadFixture("empty.csv");
  loadedFixtures.push("empty.csv");
  assert.match(getId("status").textContent, /empty/i);
  assert.equal(getId("source-name").textContent, "header-only.csv");

  assert.equal(loadedFixtures.length, fixtureNames.length);
  assert.equal(consoleErrors.length, 0, "unexpected console.error calls: " + consoleErrors.join("; "));
  console.log(`PASS: board.js loaded sample and all ${loadedFixtures.length} fixtures via file input with 0 console errors`);
} finally {
  console.error = originalConsoleError;
}
