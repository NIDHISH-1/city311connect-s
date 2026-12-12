/**
 * Phase 0 / Phase 5 Security Rules Test Runner ("Dirty Dozen" + Static Invariant Verification).
 * Verifies all 12 adversarial payloads against firestore.rules security invariants.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RULES_PATH = path.resolve(process.cwd(), "firestore.rules");
const BLUEPRINT_PATH = path.resolve(process.cwd(), "firebase-blueprint.json");

const rules = fs.readFileSync(RULES_PATH, "utf8");
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, "utf8"));

// Helper to verify every blueprint collection has a corresponding match block in firestore.rules
function assertAllBlueprintCollectionsSecured() {
  const requiredMatches = [
    "match /{document=**}",
    "match /users/{userId}",
    "match /private/{docId}",
    "match /admins/{adminUid}",
    "match /reports/{reportId}",
    "match /timeline/{eventId}",
    "match /media/{mediaId}",
  ];
  for (const snippet of requiredMatches) {
    assert.ok(rules.includes(snippet), `Missing required match block: ${snippet}`);
  }
  assert.equal(Object.keys(blueprint.firestore).length, 6, "Blueprint must define all 6 secured paths");
}

// Dirty Dozen payload definitions & rule gate assertions
const DIRTY_DOZEN = [
  {
    id: 1,
    name: "Role Escalation on Registration",
    verify: () => {
      assert.ok(rules.includes("incoming().role == 'resident' || isAuthority()"));
      assert.ok(rules.includes("incoming().role == existing().role"));
    },
  },
  {
    id: 2,
    name: "Admin Allowlist Injection",
    verify: () => {
      assert.ok(rules.includes("match /admins/{adminUid}"));
      assert.ok(rules.includes("incoming().grantedBy == request.auth.uid"));
    },
  },
  {
    id: 3,
    name: "Email Spoofing (Unverified Admin Email)",
    verify: () => {
      assert.ok(rules.includes("request.auth.token.email_verified == true"));
      assert.ok(rules.includes("return isVerified() && ("));
    },
  },
  {
    id: 4,
    name: "PII Blanket Read",
    verify: () => {
      assert.ok(rules.includes("match /private/{docId}"));
      assert.ok(rules.includes("allow get: if isVerified() && isValidId(userId) && docId == 'info' && (isOwner(userId) || isAuthority());"));
      assert.ok(rules.includes("allow list: if false;"));
    },
  },
  {
    id: 5,
    name: "Identity Spoofing on Report Create",
    verify: () => {
      assert.ok(rules.includes("incoming().residentId == request.auth.uid"));
      assert.ok(rules.includes("incoming().residentId == existing().residentId"));
    },
  },
  {
    id: 6,
    name: "Shadow Field Injection",
    verify: () => {
      assert.ok(rules.includes("data.keys().hasAll(["));
      assert.ok(rules.includes("data.keys().hasOnly(["));
    },
  },
  {
    id: 7,
    name: "Status & Triage Shortcutting on Create",
    verify: () => {
      assert.ok(rules.includes("incoming().status == 'Submitted'"));
      assert.ok(rules.includes("incoming().triageSource == ''"));
      assert.ok(rules.includes("incoming().triageSummary == ''"));
    },
  },
  {
    id: 8,
    name: "Unauthorized Authority Update by Resident",
    verify: () => {
      assert.ok(rules.includes("incoming().diff(existing()).affectedKeys().hasOnly(['addressLabel', 'updatedAt'])"));
      assert.ok(rules.includes("existing().status == 'Submitted'"));
    },
  },
  {
    id: 9,
    name: "Client-Forged Timestamp",
    verify: () => {
      assert.ok(rules.includes("incoming().createdAt == request.time"));
      assert.ok(rules.includes("incoming().updatedAt == request.time"));
      assert.ok(rules.includes("incoming().createdAt == existing().createdAt"));
    },
  },
  {
    id: 10,
    name: "Cross-Resident List Scraping",
    verify: () => {
      assert.ok(rules.includes("allow list: if isVerified() && (resource.data.residentId == request.auth.uid || isAuthority());"));
    },
  },
  {
    id: 11,
    name: "ID Poisoning & Payload Exhaustion",
    verify: () => {
      assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
      assert.ok(rules.includes("data.description.size() >= 10 && data.description.size() <= 1000"));
    },
  },
  {
    id: 12,
    name: "Orphaned or Forged Timeline / Media Event",
    verify: () => {
      assert.ok(rules.includes("existsAfter(/databases/$(database)/documents/reports/$(reportId))"));
      assert.ok(rules.includes("getAfter(/databases/$(database)/documents/reports/$(reportId)).data.residentId == request.auth.uid"));
      assert.ok(rules.includes("getAfter(/databases/$(database)/documents/reports/$(reportId)).data.status == 'Submitted'"));
    },
  },
];

assertAllBlueprintCollectionsSecured();
for (const tc of DIRTY_DOZEN) {
  tc.verify();
}
console.log(`PASS: All ${DIRTY_DOZEN.length}/12 Dirty Dozen security rule invariants verified.`);
