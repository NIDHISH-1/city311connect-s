import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "data", "requests.csv");
const outDir = path.join(root, "tests", "fixtures");

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some(cell => cell !== "")) rows.push(row);
      row = [];
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some(cell => cell !== "")) rows.push(row);
  }
  return rows;
}

function formatField(value) {
  if (/[",\r\n]/.test(value)) {
    return '"' + value.replace(/"/g, '""') + '"';
  }
  return value;
}

function formatCsv(rows, eol = "\r\n") {
  return rows.map(row => row.map(formatField).join(",")).join(eol) + eol;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function parseUsDate(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})\s+([AP]M)$/i.exec(text.trim());
  if (!m) throw new Error("Unexpected US date format: " + text);
  return {
    month: Number(m[1]),
    day: Number(m[2]),
    year: Number(m[3]),
    hour12: Number(m[4]),
    minute: Number(m[5]),
    second: Number(m[6]),
    period: m[7].toUpperCase(),
    timeOfDay: `${m[4]}:${m[5]}:${m[6]} ${m[7].toUpperCase()}`,
  };
}

function toIsoDate(text) {
  if (!text.trim()) return "";
  const d = parseUsDate(text);
  const hour24 = (d.hour12 % 12) + (d.period === "PM" ? 12 : 0);
  return `${d.year}-${pad2(d.month)}-${pad2(d.day)}T${pad2(hour24)}:${pad2(d.minute)}:${pad2(d.second)}.000`;
}

function shiftUsDate(text, days) {
  if (!text.trim()) return "";
  const d = parseUsDate(text);
  const shifted = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  const y = shifted.getUTCFullYear();
  const m = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  return `${m}/${day}/${y} ${d.timeOfDay}`;
}

fs.mkdirSync(outDir, {recursive: true});

const raw = fs.readFileSync(sourcePath, "utf8");
const [header, ...records] = parseCsv(raw);
const col = Object.fromEntries(header.map((name, i) => [name, i]));

function writeFixture(name, content) {
  fs.writeFileSync(path.join(outDir, name), content, "utf8");
}

// a. iso-api.csv
const isoHeader = ["unique_key", "created_date", "closed_date", "agency", "complaint_type", "borough", "status"];
const isoRows = records.map(r => [
  r[col["Unique Key"]],
  toIsoDate(r[col["Created Date"]]),
  toIsoDate(r[col["Closed Date"]]),
  r[col["Agency"]],
  r[col["Problem"]],
  r[col["Borough"]],
  r[col["Status"]],
]);
writeFixture("iso-api.csv", formatCsv([isoHeader, ...isoRows]));

// b. shifted-35d.csv
const shiftedRows = records.map(r => {
  const copy = [...r];
  copy[col["Created Date"]] = shiftUsDate(copy[col["Created Date"]], 35);
  copy[col["Closed Date"]] = shiftUsDate(copy[col["Closed Date"]], 35);
  return copy;
});
writeFixture("shifted-35d.csv", formatCsv([header, ...shiftedRows]));

// c. blank-closed-extra.csv
let emptied = 0;
const blankExtraRows = records.map(r => {
  const copy = [...r];
  if (emptied < 50 && copy[col["Status"]] === "Closed") {
    copy[col["Closed Date"]] = "";
    emptied++;
  }
  return copy;
});
writeFixture("blank-closed-extra.csv", formatCsv([header, ...blankExtraRows]));

// d. reordered-extra-cols.csv
const reorderedHeader = [
  "Status", "Borough", "Latitude", "Problem", "Agency",
  "Created Date", "Longitude", "Closed Date", "Unique Key",
];
const reorderedRows = records.map(r => [
  r[col["Status"]],
  r[col["Borough"]].toLowerCase(),
  "40.7128",
  r[col["Problem"]],
  r[col["Agency"]],
  r[col["Created Date"]],
  "-74.0060",
  r[col["Closed Date"]],
  r[col["Unique Key"]],
]);
writeFixture("reordered-extra-cols.csv", formatCsv([reorderedHeader, ...reorderedRows]));

// e. quoted-fields.csv
const quotedReplacements = new Map([
  [0, "Noise, Street/Sidewalk"],
  [10, 'Broken "Park" Bench'],
  [20, "Blocked\nDriveway"],
  [30, 'Water, "Main" Leak'],
  [40, 'Tree, "Fallen"\nBranch'],
]);
const quotedRows = records.map((r, idx) => {
  const copy = [...r];
  if (quotedReplacements.has(idx)) {
    copy[col["Problem"]] = quotedReplacements.get(idx);
  }
  return copy;
});
writeFixture("quoted-fields.csv", formatCsv([header, ...quotedRows]));

// f. missing-agency.csv
const agencyIdx = col["Agency"];
const missingAgencyHeader = header.filter((_, i) => i !== agencyIdx);
const missingAgencyRows = records.map(r => r.filter((_, i) => i !== agencyIdx));
writeFixture("missing-agency.csv", formatCsv([missingAgencyHeader, ...missingAgencyRows]));

// g. bom-lf.csv
const normalizedLf = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
writeFixture("bom-lf.csv", "\uFEFF" + normalizedLf);

// h. header-only.csv and empty.csv
writeFixture("header-only.csv", formatCsv([header]));
writeFixture("empty.csv", "");

// i. unreadable-and-z.csv: 10 rows with "not a date" Created Date, 5 rows with ISO ...Z timestamps
const unreadableAndZRows = records.map((r, idx) => {
  const copy = [...r];
  if (idx < 10) {
    copy[col["Created Date"]] = "not a date";
  } else if (idx < 15) {
    copy[col["Created Date"]] = toIsoDate(copy[col["Created Date"]]) + "Z";
    if (copy[col["Closed Date"]].trim()) {
      copy[col["Closed Date"]] = toIsoDate(copy[col["Closed Date"]]) + "Z";
    }
  }
  return copy;
});
writeFixture("unreadable-and-z.csv", formatCsv([header, ...unreadableAndZRows]));

console.log("Generated 10 fixture files in tests/fixtures/ from", records.length, "rows.");
