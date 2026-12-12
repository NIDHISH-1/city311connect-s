# City311 Connect — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: Every user profile (`/users/{userId}`), private PII doc (`/users/{userId}/private/info`), report (`/reports/{reportId}`), timeline event, and media metadata doc must bind its owner/actor UID strictly to `request.auth.uid` on creation, and `residentId` / `uid` / `createdAt` are immutable after creation.
2. **Verified Email Requirement**: All authenticated reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Roles**: Regular users may only create `/users/{userId}` with `role == "resident"` and can never modify `role` or write to `/admins/{adminUid}`. Authority privileges come exclusively from `/admins/{request.auth.uid}` or the bootstrapped verified authority email (`kushwahnidhish@gmail.com`).
4. **PII Isolation**: User email addresses are stored exclusively in `/users/{userId}/private/info`, readable only by the owner or an Authority reviewer. No blanket `isSignedIn()` reads exist anywhere.
5. **Master Gate & Relational Integrity**: Subcollections `/reports/{reportId}/timeline/{eventId}` and `/reports/{reportId}/media/{mediaId}` verify the parent `/reports/{reportId}` exists (or `existsAfter` on atomic batch creation) and enforce ownership (`parent.residentId == request.auth.uid`) or `isAuthority()`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time` on creation/update; client-forged timestamps are rejected.
7. **Terminal State Locking**: Once a report reaches `status == "Closed"`, residents cannot modify it; only verified Authority operators may override or reopen.
8. **Payload & Path Hardening**: Every document ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars), every string has explicit `.size()` bounds matching `firebase-blueprint.json`, coordinates are constrained to NYC bounds (`40.49..40.92`, `-74.27..-73.68`), and shadow/unknown fields are rejected via `hasOnly()`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Action | Expected Result |
|---|---------------|-------------|----------------------------|-----------------|
| 1 | **Role Escalation on Registration** | `/users/res_alice` | `create` with `{ uid: "res_alice", displayName: "Alice", role: "authority", ... }` as non-authority | `PERMISSION_DENIED` |
| 2 | **Admin Allowlist Injection** | `/admins/res_alice` | `create` own admin doc as regular resident | `PERMISSION_DENIED` |
| 3 | **Email Spoofing (Unverified)** | `/reports` | `list` with `email: "kushwahnidhish@gmail.com"` and `email_verified: false` | `PERMISSION_DENIED` |
| 4 | **PII Blanket Read** | `/users/res_bob/private/info` | `get` as `res_alice` (non-owner resident) | `PERMISSION_DENIED` |
| 5 | **Identity Spoofing on Report Create** | `/reports/C311-20261211-0001` | `create` with `residentId: "res_bob"` while authenticated as `res_alice` | `PERMISSION_DENIED` |
| 6 | **Shadow Field Injection** | `/reports/C311-20261211-0002` | `create` valid report plus ghost field `isVerified: true` | `PERMISSION_DENIED` |
| 7 | **Status Shortcutting on Create** | `/reports/C311-20261211-0003` | `create` with `status: "Resolved"` or `priority: "Urgent"` as resident | `PERMISSION_DENIED` |
| 8 | **Unauthorized Authority Update** | `/reports/C311-20261211-0001` | `update` `assignedAgency: "NYPD"`, `priority: "Urgent"`, or `triageSummary` as resident | `PERMISSION_DENIED` |
| 9 | **Client-Forged Timestamp** | `/reports/C311-20261211-0004` | `create` with backdated `createdAt` (`!= request.time`) | `PERMISSION_DENIED` |
| 10 | **Cross-Resident List Scraping** | `/reports` | `list` without `where("residentId", "==", uid)` as resident | `PERMISSION_DENIED` |
| 11 | **ID Poisoning / Resource Exhaustion** | `/reports/<150-char-invalid$id>` | `create` with oversized or invalid characters in `reportId` or >1000-char `description` | `PERMISSION_DENIED` |
| 12 | **Orphaned / Forged Timeline Event** | `/reports/NONEXISTENT/timeline/evt_1` | `create` timeline event with `actorRole: "authority"` as resident or against non-existent parent | `PERMISSION_DENIED` |
