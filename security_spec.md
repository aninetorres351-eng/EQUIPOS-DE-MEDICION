# Security Specification — Control de Equipos y Calibración SEPCON

## 1. Data Invariants
1. **Default Deny**: All unspecified Firestore paths (`/{document=**}`) deny read and write access.
2. **Identity & Provider Gate**:
   - Bootstrapped Admin (`aninetorres351@gmail.com`) and OAuth users require `request.auth.token.email_verified == true`.
   - Admin-provisioned internal Email/Password users (`request.auth.token.firebase.sign_in_provider == 'password'`) are permitted based on their explicit entry in `/authorizedUsers/{emailLower}` and `/workspaces/{workspaceId}` (`allowedEmails` / `editorEmails`) without requiring `email_verified == true`.
   - Unverified non-password tokens are strictly denied.
3. **Bootstrapped Admin Authority**: Only the bootstrapped admin (`aninetorres351@gmail.com`) or UIDs explicitly listed in `/admins/{uid}` can manage `/authorizedUsers`, approve `/accessRequests`, or alter `/workspaces/{workspaceId}` membership lists.
4. **PII Isolation**:
   - `/users/{userId}` can only be read (`get`) by `userId == request.auth.uid` or `isAdmin()`.
   - `/authorizedUsers/{emailLower}` can only be read (`get`) by the matching user (`emailLower == request.auth.token.email.lower()`) or `isAdmin()`.
   - `/accessRequests/{userId}` can only be read (`get`) by `userId == request.auth.uid` or `isAdmin()`.
   - `list` queries on `/users`, `/authorizedUsers`, and `/accessRequests` are restricted strictly to `isAdmin()`.
5. **Non-Privileged Role Integrity**: A standard user creating or updating `/users/{userId}` cannot set `role: 'ADMIN'` or escalate their own role.
6. **Master Gate & Workspace Membership**: Every `/equipment/{equipmentId}`, `/personnel/{personnelId}`, and `/auditLogs/{logId}` document under `/workspaces/{workspaceId}` requires the parent `/workspaces/{workspaceId}` document to exist on writes and requires `isWorkspaceEditor(workspaceId)` (admin or listed in workspace `editorEmails`) for creates/edits.
7. **Audit Log Immutability**: `/workspaces/{workspaceId}/auditLogs/{logId}` allows `create` only by workspace editors (`actorUid == request.auth.uid`, `actorEmail.lower() == userEmail()`, `createdAt == request.time`), forbids `delete` for all clients, and restricts `update` strictly to `isAdmin()` syncing `allowedEmails` only (all historical event fields are immutable).
8. **Secure List Queries**: `allow list` on `/equipment`, `/personnel`, and `/auditLogs` never uses `get()` or `exists()` and strictly evaluates `resource.data.workspaceId == workspaceId` plus `isBootstrappedAdmin() || request.auth.token.email.lower() in resource.data.allowedEmails`.
9. **Strict Schema & Immutability**: All creates and updates invoke `isValid[Entity](incoming())`, enforce `keys().hasAll(...)` and `keys().hasOnly(...)`, validate string `.size()`, regex IDs (`^[a-zA-Z0-9_-]+$`), bounded arrays (`<= 25`), immutable ownership/creation fields (`createdByUid`, `createdAt`, `workspaceId`), and server timestamps (`request.time`).

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: `auth = null` reading `/workspaces/sepcon-main/equipment/eq-1` -> **DENIED**.
2. **Unverified OAuth Email Spoofing**: `auth = { uid: 'u1', token: { email: 'aninetorres351@gmail.com', email_verified: false, firebase: { sign_in_provider: 'google.com' } } }` writing `/workspaces/sepcon-main` -> **DENIED**.
3. **Self-Admin Escalation in `/users/{uid}`**: Standard user creates `/users/u2` with `role: 'ADMIN'` -> **DENIED**.
4. **Shadow Field Injection ("Ghost Field")**: Editor creates `/workspaces/sepcon-main/equipment/eq-1` with extra field `isAdminApproved: true` -> **DENIED**.
5. **Blanket List Scraping**: Unauthorized user lists `/workspaces/sepcon-main/equipment` or `/auditLogs` without matching `allowedEmails` -> **DENIED**.
6. **Cross-User PII Read**: Non-admin user `u2` reads `/users/u1` or lists `/authorizedUsers` -> **DENIED**.
7. **Path Variable Poisoning**: Request writes document ID `../bad_id` or 200-char string -> **DENIED**.
8. **Client Timestamp Forgery**: Payload passes backdated `createdAt` instead of `request.time` -> **DENIED**.
9. **Viewer Write Escalation**: Authorized password `VIEWER` attempts to update equipment or create an audit log -> **DENIED**.
10. **Audit Log Tampering / Deletion**: Editor attempts to update `details` or delete `/workspaces/sepcon-main/auditLogs/log-1` -> **DENIED**.
11. **Oversized String DoW Attack**: Payload injects 5,000-character string into `descripcion` or `details` -> **DENIED**.
12. **Unbounded Array Attack**: Payload submits 30 emails in `allowedEmails` (exceeding limit 25) -> **DENIED**.
