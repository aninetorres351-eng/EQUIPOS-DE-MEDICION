# Security Specification — Control de Equipos y Calibración SEPCON

## 1. Data Invariants
1. **Default Deny**: All unspecified Firestore paths (`/{document=**}`) deny read and write access.
2. **Authenticated Identity Gate**:
   - Reads and writes require an authenticated Firebase user (`request.auth != null`) with an email claim present in `request.auth.token.email`.
   - `email_verified == true` is NOT required so admin-created Email/Password users (whose accounts have `email_verified == false`) can read and edit according to their authorized role.
3. **Bootstrapped Admin Authority**: Only the bootstrapped admin (`aninetorres351@gmail.com`) or UIDs explicitly listed in `/admins/{uid}` can manage `/authorizedUsers`, approve `/accessRequests`, or alter `/workspaces/{workspaceId}` membership lists.
4. **PII Isolation**:
   - `/users/{userId}` can only be read (`get`) by `userId == request.auth.uid` or `isAdmin()`.
   - `/authorizedUsers/{emailLower}` can only be read (`get`) by the matching user (`emailLower == request.auth.token.email.lower()`) or `isAdmin()`.
   - `/accessRequests/{userId}` can only be read (`get`) by `userId == request.auth.uid` or `isAdmin()`.
   - `list` queries on `/users`, `/authorizedUsers`, and `/accessRequests` are restricted strictly to `isAdmin()`.
5. **Non-Privileged Role Integrity**: A standard user creating or updating `/users/{userId}` cannot set `role: 'ADMIN'` or escalate their own role.
6. **Master Gate & Workspace Membership**: Every `/equipment/{equipmentId}`, `/personnel/{personnelId}`, `/auditLogs/{logId}`, `/equipment/{equipmentId}/certificates/{certId}`, and `/chunks/{chunkId}` document under `/workspaces/{workspaceId}` requires the user to be an admin, listed in `/workspaces/{workspaceId}.editorEmails`, or hold `role == 'EDITOR'` in `/authorizedUsers/{emailLower}` for writes.
7. **Audit Log Immutability**: `/workspaces/{workspaceId}/auditLogs/{logId}` allows `create` only by workspace editors (`actorUid == request.auth.uid`, `actorEmail.lower() == userEmail()`, `createdAt == request.time`), forbids `delete` for all non-bootstrapped-admin clients (exclusively `aninetorres351@gmail.com` may purge history), and restricts `update` strictly to `isAdmin()` syncing `allowedEmails` only.
8. **Secure List Queries**: `allow list` on `/equipment`, `/personnel`, `/auditLogs`, `/equipment/{equipmentId}/certificates`, and `/chunks` never uses `get()` or `exists()` and strictly evaluates `resource.data.workspaceId == workspaceId` plus `isBootstrappedAdmin() || request.auth.token.email.lower() in resource.data.allowedEmails`.
9. **Strict Schema & Immutability**: All creates and updates invoke `isValid[Entity](incoming())`, enforce `keys().hasAll(...)` and `keys().hasOnly(...)`, validate string `.size()` (including `pdfBase64 <= 750000` chars and `sizeBytes <= 921600` bytes / 900 KB), regex IDs (`^[a-zA-Z0-9_-]+$`), bounded arrays (`<= 25` emails, `<= 50` certificate history entries), immutable ownership/creation fields (`createdByUid`, `createdAt`, `workspaceId` when present and valid on `existing()`, or safely backfilled to `request.auth.uid`/`request.time`/`workspaceId` for legacy pre-migration records), and server timestamps (`request.time`). Per-user `canViewHistory` (boolean) on `/authorizedUsers/{emailLower}` can only be created or modified by `isAdmin()`.

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: `auth = null` reading `/workspaces/sepcon-main/equipment/eq-1` -> **DENIED**.
2. **Missing Email Token Claim**: `auth = { uid: 'u1', token: {} }` writing `/workspaces/sepcon-main` -> **DENIED**.
3. **Self-Admin Escalation in `/users/{uid}`**: Standard user creates `/users/u2` with `role: 'ADMIN'` -> **DENIED**.
4. **Shadow Field Injection ("Ghost Field")**: Editor creates `/workspaces/sepcon-main/equipment/eq-1` with extra field `isAdminApproved: true` -> **DENIED**.
5. **Blanket List Scraping**: Unauthorized user lists `/workspaces/sepcon-main/equipment` or `/auditLogs` without matching `allowedEmails` -> **DENIED**.
6. **Cross-User PII Read**: Non-admin user `u2` reads `/users/u1` or lists `/authorizedUsers` -> **DENIED**.
7. **Path Variable Poisoning**: Request writes document ID `../bad_id` or 200-char string -> **DENIED**.
8. **Client Timestamp Forgery**: Payload passes backdated `createdAt` instead of `request.time` -> **DENIED**.
9. **Viewer Write Escalation**: Authorized `VIEWER` attempts to update equipment or create an audit log -> **DENIED**.
10. **Audit Log Tampering / Deletion**: Editor attempts to update `details` or delete `/workspaces/sepcon-main/auditLogs/log-1` -> **DENIED**.
11. **Oversized String DoW Attack**: Payload injects 5,000-character string into `descripcion`, `ubicacionActual`, or `details` -> **DENIED**.
12. **Unbounded Array Attack**: Payload submits 30 emails in `allowedEmails` (exceeding limit 25) -> **DENIED**.
