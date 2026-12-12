import assert from "node:assert/strict";
import {
  canTransitionStatus,
  categoryToAgency,
  formatReportId,
  isInsideNycBounds,
  nearestBorough,
  nextReportId,
  REPORT_CATEGORIES,
  validateDescription,
  validateEmail,
  validateMediaSelection,
  validateName,
  validatePassword,
  validateResidentRegistration,
} from "../lib/report-rules.js";
import {
  createMemoryAdapter,
  createReportsStore,
  hashPassword,
} from "../store/reports-store.js";

// 1. Account & description validation
assert.equal(validateName("A"), "Name must be at least 2 characters.");
assert.equal(validateName("A".repeat(61)), "Name must be 60 characters or fewer.");
assert.equal(validateName("Maya Lin"), null);

assert.ok(validateEmail("not-an-email"));
assert.equal(validateEmail("maya@example.org"), null);

assert.ok(validatePassword("short7"));
assert.equal(validatePassword("longpass8"), null);

const regBad = validateResidentRegistration({
  name: "M",
  email: "bad",
  password: "123",
  confirmPassword: "456",
});
assert.equal(regBad.valid, false);
assert.ok(regBad.errors.name);
assert.ok(regBad.errors.email);
assert.ok(regBad.errors.password);
assert.ok(regBad.errors.confirmPassword);

assert.ok(validateDescription("Too short"));
assert.ok(validateDescription("x".repeat(1001)));
assert.equal(validateDescription("Streetlight flickering near intersection all week."), null);

// 2. Media validation (type + size limits, reject PDF and 20 MB video)
const pdfCheck = validateMediaSelection(
  [{name: "doc.pdf", type: "application/pdf", size: 50000}],
  "image",
  0,
);
assert.equal(pdfCheck.accepted.length, 0);
assert.equal(pdfCheck.errors.length, 1);
assert.match(pdfCheck.errors[0], /JPEG, PNG, or WebP/i);

const bigPhoto = validateMediaSelection(
  [{name: "huge.jpg", type: "image/jpeg", size: 6 * 1024 * 1024}],
  "image",
  0,
);
assert.equal(bigPhoto.accepted.length, 0);
assert.match(bigPhoto.errors[0], /5 MB/);

const validPhotos = validateMediaSelection(
  [
    {name: "1.jpg", type: "image/jpeg", size: 1000},
    {name: "2.png", type: "image/png", size: 2000},
    {name: "3.webp", type: "image/webp", size: 3000},
    {name: "4.jpg", type: "image/jpeg", size: 1000},
  ],
  "image",
  0,
);
assert.equal(validPhotos.accepted.length, 3);
assert.match(validPhotos.errors[0], /Up to 3 photos/);

const bigVideo = validateMediaSelection(
  [{name: "clip.mp4", type: "video/mp4", size: 20 * 1024 * 1024}],
  "video",
  0,
);
assert.equal(bigVideo.accepted.length, 0);
assert.match(bigVideo.errors[0], /15 MB/);

const okVideo = validateMediaSelection(
  [{name: "clip.webm", type: "video/webm", size: 2 * 1024 * 1024}],
  "video",
  0,
);
assert.equal(okVideo.accepted.length, 1);
assert.equal(okVideo.errors.length, 0);

// 3. Bounding box & nearest borough inference
assert.equal(isInsideNycBounds(40.7128, -74.006), true);
assert.equal(isInsideNycBounds(40.49, -74.27), true);
assert.equal(isInsideNycBounds(40.92, -73.68), true);
assert.equal(isInsideNycBounds(40.48, -74.0), false);
assert.equal(isInsideNycBounds(41.05, -73.9), false);
assert.equal(isInsideNycBounds(40.75, -74.5), false);
assert.equal(isInsideNycBounds(40.75, -73.6), false);

assert.equal(nearestBorough(40.7831, -73.9712), "MANHATTAN");
assert.equal(nearestBorough(40.6782, -73.9442), "BROOKLYN");
assert.equal(nearestBorough(40.7282, -73.7949), "QUEENS");
assert.equal(nearestBorough(40.8448, -73.8648), "BRONX");
assert.equal(nearestBorough(40.5795, -74.1502), "STATEN ISLAND");

// 4. Category -> agency mapping
assert.equal(REPORT_CATEGORIES.length, 9);
assert.equal(categoryToAgency("Street or pothole"), "DOT");
assert.equal(categoryToAgency("Noise"), "NYPD");
assert.equal(categoryToAgency("Illegal parking"), "NYPD");
assert.equal(categoryToAgency("Heat or hot water"), "HPD");
assert.equal(categoryToAgency("Missed trash pickup"), "DSNY");
assert.equal(categoryToAgency("Tree or park"), "DPR");
assert.equal(categoryToAgency("Water or sewer"), "DEP");
assert.equal(categoryToAgency("Building or construction"), "DOB");
assert.equal(categoryToAgency("Other"), null);

// 5. Report ID sequence & status transition rule
const day1 = new Date("2026-12-11T10:00:00Z");
const day2 = new Date("2026-12-12T08:00:00Z");
assert.equal(formatReportId(day1, 1), "C311-20261211-0001");
assert.equal(nextReportId([], day1), "C311-20261211-0001");
assert.equal(
  nextReportId([{id: "C311-20261211-0001"}, {id: "C311-20261211-0009"}], day1),
  "C311-20261211-0010",
);
assert.equal(nextReportId([{id: "C311-20261211-0009"}], day2), "C311-20261212-0001");

assert.equal(canTransitionStatus("Submitted", "In Review", "resident"), true);
assert.equal(canTransitionStatus("In Review", "Submitted", "resident"), false);
assert.equal(canTransitionStatus("Submitted", "Closed", "resident"), false);
assert.equal(canTransitionStatus("Resolved", "In Review", "resident"), false);

// 6. Store lifecycle & WebCrypto PBKDF2 accounts using in-memory adapter
const store = createReportsStore(createMemoryAdapter());
const u1 = await store.registerResident({
  name: "Elena Morales",
  email: "Elena@Example.org",
  password: "demoPassword123",
  confirmPassword: "demoPassword123",
});
assert.ok(u1.userId);

await assert.rejects(
  () => store.registerResident({
    name: "Duplicate",
    email: "elena@example.org",
    password: "demoPassword123",
    confirmPassword: "demoPassword123",
  }),
  /already registered/i,
);

const authed = await store.loginResident({email: "ELENA@example.org", password: "demoPassword123"});
assert.equal(authed.userId, u1.userId);

await assert.rejects(
  () => store.loginResident({email: "elena@example.org", password: "wrongPassword"}),
  /Invalid email or password/i,
);

// Verify PBKDF2 produces distinct 16-byte salts
const h1 = await hashPassword("samePassword123");
const h2 = await hashPassword("samePassword123");
assert.equal(h1.salt.length, 32);
assert.notEqual(h1.salt, h2.salt);
assert.notEqual(h1.passwordHash, h2.passwordHash);

const u2 = await store.registerResident({
  name: "Marcus Shaw",
  email: "marcus@example.org",
  password: "demoPassword456",
  confirmPassword: "demoPassword456",
});

const r1 = await store.createReport({
  residentId: u1.userId,
  residentName: u1.name,
  category: "Street or pothole",
  description: "Large pothole near crosswalk on 5th Ave.",
  latitude: 40.7484,
  longitude: -73.9857,
  addressLabel: "5th Ave & 34th St",
}, [{kind: "image", mime: "image/jpeg", size: 1234, name: "pothole.jpg", blob: new Blob(["img"])}], day1);

assert.equal(r1.id, "C311-20261211-0001");
assert.equal(r1.suggestedAgency, "DOT");
assert.equal(r1.borough, "MANHATTAN");
assert.equal(r1.status, "Submitted");
assert.equal(r1.timeline[0].note, "Report submitted");

const r2 = await store.createReport({
  residentId: u1.userId,
  residentName: u1.name,
  category: "Other",
  description: "Damaged public bench outside station entrance.",
  latitude: 40.6782,
  longitude: -73.9442,
}, [], new Date("2026-12-11T12:00:00Z"));
assert.equal(r2.id, "C311-20261211-0002");
assert.equal(r2.suggestedAgency, null);
assert.equal(r2.borough, "BROOKLYN");

await store.createReport({
  residentId: u2.userId,
  residentName: u2.name,
  category: "Tree or park",
  description: "Fallen branch blocking bike path in park.",
  latitude: 40.7282,
  longitude: -73.7949,
}, [], new Date("2026-12-11T14:00:00Z"));

const elenaReports = await store.listReportsByResident(u1.userId);
assert.equal(elenaReports.length, 2);
assert.equal(elenaReports[0].id, r2.id);
assert.equal(elenaReports[1].id, r1.id);

const allReports = await store.listAllReports();
assert.equal(allReports.length, 3);

const fetched = await store.getReport(r1.id);
assert.equal(fetched.id, r1.id);

const media = await store.getMedia(r1.id);
assert.equal(media.length, 1);
assert.equal(media[0].name, "pothole.jpg");

await store.appendTimeline(r1.id, {actorRole: "resident", note: "Added address landmark."});
const afterTimeline = await store.getReport(r1.id);
assert.equal(afterTimeline.timeline.length, 2);

const updated = await store.updateStatus(r1.id, "In Review", {actorRole: "resident", note: "Marked for review"});
assert.equal(updated.status, "In Review");
await assert.rejects(
  () => store.updateStatus(r1.id, "Submitted", {actorRole: "resident"}),
  /Invalid status transition/i,
);

console.log("RESIDENT RULES AND STORE TESTS PASSED");
