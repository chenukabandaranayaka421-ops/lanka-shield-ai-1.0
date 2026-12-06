# Lanka Shield AI — Security Rules Specification

## 1. Role-Based Access Control (3 Tiers)
1. **Citizen (`citizen`)**:
   - Read public `provinces`, `districts`, `officialAlerts`, `hazardObservations`, and `verified` `communityReports`.
   - Submit `communityReports` strictly with `status: "unverified"`, `reporterUid == request.auth.uid`, valid Sri Lanka coordinates and district ID, and no reviewer attribution fields.
   - Manage only own `aiAnalyses`, `simulationRuns`, and non-role fields on own `users/{uid}` profile.
   - Strictly blocked from modifying `officialAlerts`, `districts`, `provinces`, `hazardObservations`, or report verification statuses.
2. **Reviewer (`reviewer`, verified via `/reviewers/{uid}` or admin)**:
   - List and read all `communityReports` (including `unverified`, `under_review`, `rejected`).
   - Update `communityReports` moderation status (`unverified`, `under_review`, `verified`, `rejected`) and `reviewerNotes` with `reviewedByUid == request.auth.uid`.
   - Write report-moderation `auditLogs` (`targetCollection == "communityReports"`) and view `auditLogs`.
   - Strictly blocked from modifying `officialAlerts`, `districts`, `provinces`, `hazardObservations`, user roles, or deleting reports.
3. **Admin (`admin`, bootstrapped or verified via `/admins/{uid}`)**:
   - Full moderation plus authority to create/update/archive `officialAlerts`, `provinces`, `districts`, and `hazardObservations`.
   - Manage `/reviewers/{uid}`, `/admins/{uid}`, and user role assignments in `/users/{uid}`.
   - Write full `auditLogs` (immutable; `update` and `delete` denied for everyone).

## 2. Data Invariants & The Dirty Dozen
1. **Self-Role Escalation**: `users/{uid}` create with `{ role: "admin" }` or `{ role: "reviewer" }` by non-admin -> `PERMISSION_DENIED`.
2. **Ghost Field Injection**: `communityReports/{id}` create with extra `{ isVerified: true }` -> `PERMISSION_DENIED`.
3. **Report Status Spoofing**: `communityReports/{id}` create with `{ status: "verified" }` or `reviewerNotes` by citizen -> `PERMISSION_DENIED`.
4. **UID Spoofing**: `communityReports/{id}` create with `reporterUid: "other-uid"` -> `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: `officialAlerts/{id}` create with past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
6. **Unverified Email Bypass**: Admin/Reviewer email with `email_verified: false` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Document ID > 128 chars or containing `/` or `$` -> `PERMISSION_DENIED`.
8. **PII Blanket Read**: Non-owner authenticated user reading `/users/{otherUid}` -> `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Attempting `update` or `delete` on `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
10. **Coordinate & District Out-of-Bounds**: `communityReports/{id}` with `lat: 85.0` or invalid `districtId` -> `PERMISSION_DENIED`.
11. **Reviewer Privilege Overreach**: Reviewer attempting to publish `officialAlerts/{id}` or grant `/admins/{uid}` -> `PERMISSION_DENIED`.
12. **Simulation Label Bypass**: `simulationRuns/{id}` create with `isSimulated: false` -> `PERMISSION_DENIED`.
