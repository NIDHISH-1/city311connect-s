import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {inferCategoryFromText, normalizeTriageResult, ruleBasedTriage, SEVERITY_LEVELS} from "../lib/triage.js";
import {createSqliteAdapter} from "../services/sqlite-adapter.js";
import {createReportsStore} from "../store/reports-store.js";
import {createApp} from "../server.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ONE_PX_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

// 1. Pure rule-based triage tests
assert.deepEqual(SEVERITY_LEVELS, ["Low", "Medium", "High", "Urgent"]);
assert.equal(inferCategoryFromText("Severe water main break flooding Avenue A", "Other"), "Water or sewer");
assert.equal(inferCategoryFromText("Unrelated mystery text", "Other"), "Other");

const urgentTriage = ruleBasedTriage(
  {
    category: "Other",
    borough: "BROOKLYN",
    addressLabel: "Flatbush Ave",
    description: "Broken pipe causing flooding in basement near live wire.",
  },
  2,
);
assert.equal(urgentTriage.suggestedCategory, "Water or sewer");
assert.equal(urgentTriage.suggestedAgency, "DEP");
assert.equal(urgentTriage.suggestedSeverity, "Urgent");
assert.equal(urgentTriage.source, "rule-based");
assert.match(urgentTriage.disclaimer, /no LLM API key configured/i);
assert.ok(urgentTriage.reasons.some(r => r.includes("2 attachments")));

const normalized = normalizeTriageResult(
  {
    suggestedCategory: "Not a Real Category",
    suggestedSeverity: "Extreme",
    summary: "Short custom summary.",
    photoAnalysis: "Photo shows a wide pothole spanning the crosswalk near the curb.",
    problemExplanation: "Road surface deterioration creating a vehicle and pedestrian trip hazard.",
    priorityRationale: "High priority recommended due to active street traffic and crosswalk exposure.",
    reasons: ["signal one"],
  },
  {category: "Noise", borough: "QUEENS", description: "Loud construction banging at midnight."},
  "llm-gemini",
  "Gemini AI briefing — requires human authority verification.",
  {analyzedPhotoCount: 2},
);
assert.equal(normalized.suggestedCategory, "Noise");
assert.equal(normalized.suggestedSeverity, "Low");
assert.equal(normalized.suggestedAgency, "NYPD");
assert.equal(normalized.summary, "Short custom summary.");
assert.match(normalized.photoAnalysis, /wide pothole/);
assert.match(normalized.problemExplanation, /trip hazard/);
assert.match(normalized.priorityRationale, /High priority/);
assert.equal(normalized.analyzedPhotoCount, 2);
assert.equal(normalized.source, "llm-gemini");

// 2. SQLite adapter + ReportsStore tests (in-memory DB + temp uploads)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "city311-stageb-"));
try {
  const unitUploads = path.join(tmpRoot, "unit-uploads");
  const adapter = createSqliteAdapter({dbPath: ":memory:", uploadsDir: unitUploads});
  const unitStore = createReportsStore(adapter);

  const account = await unitStore.registerResident({
    name: "Elena Morales",
    email: "elena@example.org",
    password: "resident-demo-99",
    confirmPassword: "resident-demo-99",
  });
  assert.ok(account.userId);
  await assert.rejects(
    unitStore.registerResident({
      name: "Elena Two",
      email: "ELENA@example.org",
      password: "resident-demo-99",
      confirmPassword: "resident-demo-99",
    }),
    /already registered/i,
  );

  const logged = await unitStore.loginResident({email: "elena@example.org", password: "resident-demo-99"});
  assert.equal(logged.userId, account.userId);

  const created = await unitStore.createReport({
    residentId: logged.userId,
    residentName: logged.name,
    category: "Street or pothole",
    description: "Deep unsafe hazard pothole at crosswalk causing traffic swerving.",
    borough: "MANHATTAN",
    latitude: 40.758,
    longitude: -73.9855,
    addressLabel: "W 46th St & Broadway",
  });
  assert.match(created.id, /^C311-\d{8}-0001$/);

  const triaged = await unitStore.runReportTriage(created.id);
  assert.equal(triaged.triage?.suggestedAgency, "DOT");
  assert.equal(triaged.triage?.suggestedSeverity, "High");

  const updated = await unitStore.updateAuthorityReport(created.id, {
    status: "Assigned",
    assignedAgency: "DOT",
    priority: "Urgent",
    note: "Dispatched asphalt repair crew.",
  });
  assert.equal(updated.status, "Assigned");
  assert.equal(updated.assignedAgency, "DOT");
  assert.equal(updated.priority, "Urgent");
  assert.equal(updated.timeline.length, 2);
  adapter.close();

  // 3. End-to-end HTTP server API tests on port 0
  const serverUploads = path.join(tmpRoot, "http-uploads");
  const app = createApp({
    rootDir: ROOT,
    dbPath: ":memory:",
    uploadsDir: serverUploads,
    env: {},
  });

  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  const {port} = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.backend, "node-sqlite");
    assert.equal(health.llmProvider, "rule-based");

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        name: "Devon Brooks",
        email: "devon@example.org",
        password: "demo-password-1",
        confirmPassword: "demo-password-1",
      }),
    });
    assert.equal(regRes.status, 201);
    const {user} = await regRes.json();
    assert.equal(user.email, "devon@example.org");

    // Reject disallowed attachment (PDF)
    const badMediaRes = await fetch(`${baseUrl}/api/reports`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        draft: {
          residentId: user.userId,
          residentName: user.name,
          category: "Noise",
          description: "Loud rooftop speaker playing after midnight every night.",
          latitude: 40.6782,
          longitude: -73.9442,
        },
        media: [
          {
            kind: "image",
            name: "evidence.pdf",
            mime: "application/pdf",
            dataBase64: Buffer.from("pdf-data").toString("base64"),
          },
        ],
      }),
    });
    assert.equal(badMediaRes.status, 400);

    // Submit valid report with 1px PNG photo
    const createRes = await fetch(`${baseUrl}/api/reports`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        draft: {
          residentId: user.userId,
          residentName: user.name,
          category: "Tree or park",
          description: "Large fallen tree limb blocking sidewalk entrance near playground.",
          latitude: 40.7282,
          longitude: -73.7949,
          addressLabel: "Queens Blvd Gate",
        },
        media: [
          {
            kind: "image",
            name: "tree-limb.png",
            mime: "image/png",
            dataBase64: ONE_PX_PNG_BASE64,
          },
        ],
      }),
    });
    assert.equal(createRes.status, 201);
    const {report} = await createRes.json();
    assert.equal(report.borough, "QUEENS");
    assert.equal(report.suggestedAgency, "DPR");
    assert.equal(report.triage?.source, "rule-based");
    assert.equal(report.triage?.suggestedSeverity, "High");

    const listRes = await fetch(`${baseUrl}/api/reports`);
    assert.equal(listRes.status, 200);
    const {reports} = await listRes.json();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].mediaCount, 1);

    const mediaRes = await fetch(`${baseUrl}/api/media/${encodeURIComponent(report.id)}`);
    assert.equal(mediaRes.status, 200);
    const {media} = await mediaRes.json();
    assert.equal(media.length, 1);
    assert.match(media[0].url, /^\/api\/uploads\//);

    const binRes = await fetch(`${baseUrl}${media[0].url}`);
    assert.equal(binRes.status, 200);
    assert.equal(binRes.headers.get("content-type"), "image/png");
    const bytes = new Uint8Array(await binRes.arrayBuffer());
    assert.equal(bytes.length, Buffer.from(ONE_PX_PNG_BASE64, "base64").length);

    const triageRes = await fetch(`${baseUrl}/api/reports/${encodeURIComponent(report.id)}/triage`, {
      method: "POST",
    });
    assert.equal(triageRes.status, 200);

    // Authority updates status, assigned agency, priority, timeline
    const patchRes = await fetch(`${baseUrl}/api/reports/${encodeURIComponent(report.id)}/status`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        actorRole: "authority",
        status: "Assigned",
        assignedAgency: "DPR",
        priority: "High",
        note: "Assigned to Queens Forestry crew.",
      }),
    });
    assert.equal(patchRes.status, 200);
    const {report: patched} = await patchRes.json();
    assert.equal(patched.status, "Assigned");
    assert.equal(patched.assignedAgency, "DPR");
    assert.equal(patched.priority, "High");
    assert.equal(patched.timeline.at(-1).note, "Assigned to Queens Forestry crew.");

    // Resident cannot skip status backwards
    const badResidentPatch = await fetch(`${baseUrl}/api/reports/${encodeURIComponent(report.id)}/status`, {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({actorRole: "resident", status: "Resolved"}),
    });
    assert.equal(badResidentPatch.status, 400);

    // Static assets served cleanly
    const dashRes = await fetch(`${baseUrl}/dashboard.html`);
    assert.equal(dashRes.status, 200);
    const intakeRes = await fetch(`${baseUrl}/intake.js`);
    assert.equal(intakeRes.status, 200);
  } finally {
    await app.close();
  }
} finally {
  fs.rmSync(tmpRoot, {recursive: true, force: true});
}

console.log("PASS: Stage B triage, SQLite adapter, HTTP server API, and upload round-trip tests passed");
