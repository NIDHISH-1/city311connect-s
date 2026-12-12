import {spawnSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const testsDir = path.dirname(fileURLToPath(import.meta.url));
const makeScript = path.join(testsDir, "make-fixtures.mjs");

console.log("=== Generating fixtures ===");
const gen = spawnSync(process.execPath, [makeScript], {stdio: "inherit"});
if (gen.status !== 0) process.exit(gen.status ?? 1);

const testFiles = fs.readdirSync(testsDir)
  .filter(name => name.endsWith(".test.mjs"))
  .sort();

let failed = 0;
for (const file of testFiles) {
  console.log(`\n=== Running ${file} ===`);
  const res = spawnSync(process.execPath, [path.join(testsDir, file)], {stdio: "inherit"});
  if (res.status !== 0) failed++;
}

console.log(`\nSummary: ${testFiles.length - failed}/${testFiles.length} test files passed.`);
if (failed > 0) process.exit(1);
