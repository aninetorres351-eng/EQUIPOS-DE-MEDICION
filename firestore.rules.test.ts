/**
 * Security Rule Verification Suite ("Dirty Dozen" Payloads)
 * Intended for Firebase Emulator / @firebase/rules-unit-testing verification.
 */
export const DIRTY_DOZEN_PAYLOADS = [
  {
    name: '1. Unauthenticated read on equipment',
    auth: null,
    operation: 'GET',
    path: 'workspaces/sepcon-main/equipment/eq-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified OAuth email spoofing bootstrapped admin',
    auth: {
      uid: 'spoof-uid',
      token: {
        email: 'aninetorres351@gmail.com',
        email_verified: false,
        firebase: { sign_in_provider: 'google.com' },
      },
    },
    operation: 'CREATE',
    path: 'workspaces/sepcon-main',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Self-admin privilege escalation on /users/{uid}',
    auth: {
      uid: 'user-2',
      token: {
        email: 'user2@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'CREATE',
    path: 'users/user-2',
    payload: { role: 'ADMIN' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Shadow ghost field injection on equipment create',
    auth: {
      uid: 'editor-1',
      token: {
        email: 'editor@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'CREATE',
    path: 'workspaces/sepcon-main/equipment/eq-2',
    payload: { isAdminApproved: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Blanket list query by unauthorized user on auditLogs',
    auth: {
      uid: 'outsider-1',
      token: {
        email: 'outsider@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      },
    },
    operation: 'LIST',
    path: 'workspaces/sepcon-main/auditLogs',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Cross-user PII read on /users/{otherUid}',
    auth: {
      uid: 'user-2',
      token: {
        email: 'user2@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'GET',
    path: 'users/user-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Path variable poisoning (>128 chars or invalid chars)',
    auth: {
      uid: 'admin-1',
      token: {
        email: 'aninetorres351@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      },
    },
    operation: 'CREATE',
    path: `workspaces/sepcon-main/equipment/${'x'.repeat(200)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Backdated client timestamp forgery on auditLog create',
    auth: {
      uid: 'editor-1',
      token: {
        email: 'editor@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'CREATE',
    path: 'workspaces/sepcon-main/auditLogs/log-1',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Password VIEWER write escalation on equipment update',
    auth: {
      uid: 'viewer-1',
      token: {
        email: 'viewer@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'UPDATE',
    path: 'workspaces/sepcon-main/equipment/eq-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Audit log history tampering or deletion',
    auth: {
      uid: 'editor-1',
      token: {
        email: 'editor@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'DELETE',
    path: 'workspaces/sepcon-main/auditLogs/log-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Oversized string DoW (>300 chars in descripcion)',
    auth: {
      uid: 'editor-1',
      token: {
        email: 'editor@sepcon.local',
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      },
    },
    operation: 'CREATE',
    path: 'workspaces/sepcon-main/equipment/eq-4',
    payload: { descripcion: 'A'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Unbounded allowedEmails array (>25 emails)',
    auth: {
      uid: 'admin-1',
      token: {
        email: 'aninetorres351@gmail.com',
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      },
    },
    operation: 'UPDATE',
    path: 'workspaces/sepcon-main',
    payload: {
      allowedEmails: Array.from({ length: 30 }, (_, i) => `u${i}@sepcon.com`),
    },
    expected: 'PERMISSION_DENIED',
  },
];
