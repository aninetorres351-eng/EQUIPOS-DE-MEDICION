import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  DocumentReference,
  DocumentSnapshot,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AuditAction,
  AuditLogEntry,
  BarcodeScanRecord,
  EquipmentCertificate,
  EquipmentItem,
  EquipmentSection,
  EstadoActual,
  FrecuenciaCalibracion,
  PersonnelMember,
  UbicacionActual,
} from '../types/equipment';
import {
  inferEstado2,
  inferEstadoFromVencimiento,
  matchImportedEquipmentList,
  normalizeSerieKey,
} from './equipmentHelpers';

export const WORKSPACE_ID = 'sepcon-main';
export const BOOTSTRAP_ADMIN_EMAIL = 'aninetorres351@gmail.com';
export const MAX_WORKSPACE_MEMBERS = 25;

// Exact boundary limits mirrored from firebase-blueprint.json
export const BLUEPRINT_MAX = {
  codigoSical: 120,
  descripcion: 300,
  tipo: 80,
  unidad: 40,
  serie: 120,
  marca: 120,
  modelo: 120,
  fecha: 20,
  estadoActual2: 120,
  certificado: 160,
  grEnvio: 120,
  grRecepcion: 120,
  ubicacionActual: 120,
  certificadoPdfUrl: 1000,
  certificadoPdfNombre: 255,
  certificadoPdfFecha: 20,
  certificadoStoragePath: 400,
  uploadedAt: 40,
  dni: 30,
  nombreApellido: 200,
  cargo: 160,
  area: 160,
  contenedor: 40,
  estante: 40,
  letra: 20,
  columna: 40,
  displayName: 160,
  email: 254,
  equipmentId: 128,
  auditDetails: 1000,
  timestampIso: 40,
  scannedCode: 160,
} as const;

export type TeamRole = 'ADMIN' | 'EDITOR' | 'VIEWER';

export interface WorkspaceDoc {
  name: string;
  ownerUid: string;
  ownerEmail: string;
  allowedEmails: string[];
  editorEmails: string[];
}

export interface AuthorizedMemberDoc {
  email: string;
  displayName: string;
  role: 'EDITOR' | 'VIEWER';
  canViewHistory?: boolean;
  addedByUid: string;
}

export interface AccessRequestDoc {
  uid: string;
  email: string;
  displayName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export function isQuotaExceededError(err: unknown): boolean {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code?: unknown }).code || '').toLowerCase();
    if (code.includes('resource-exhausted')) return true;
  }
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return msg.includes('resource-exhausted') || msg.includes('quota');
}

export function sanitizeDocId(rawId: string, fallbackPrefix = 'doc'): string {
  const trimmed = rawId.trim();
  if (
    trimmed.length >= 1 &&
    trimmed.length <= 128 &&
    /^[a-zA-Z0-9_-]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  const cleaned = trimmed
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 110);
  if (cleaned.length > 0 && /^[a-zA-Z0-9_-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

const utf8Encoder = new TextEncoder();

export function clampUtf8(val: unknown, maxBytes: number): string {
  if (val === null || val === undefined) return '';
  let str = String(val);
  if (utf8Encoder.encode(str).length <= maxBytes) {
    return str;
  }
  let lo = 0;
  let hi = Math.min(str.length, maxBytes);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (utf8Encoder.encode(str.slice(0, mid)).length <= maxBytes) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  str = str.slice(0, lo);
  // Avoid leaving a dangling high surrogate
  if (str.length > 0) {
    const last = str.charCodeAt(str.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      str = str.slice(0, -1);
    }
  }
  return str;
}

function clampStr(val: unknown, max: number): string {
  return clampUtf8(val, max);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase().slice(0, BLUEPRINT_MAX.email);
}

function validFreq(val: unknown): FrecuenciaCalibracion {
  const s = String(val || '').toUpperCase();
  if (
    s === 'ANUAL' ||
    s === 'SEMESTRAL' ||
    s === 'TRIMESTRAL' ||
    s === 'MENSUAL' ||
    s === 'NO APLICA'
  ) {
    return s;
  }
  return 'ANUAL';
}

function validEstado(val: unknown): EstadoActual {
  const s = String(val || '').toUpperCase();
  if (s === 'VIGENTE' || s === 'POR CALIBRAR' || s === 'VENCIDO') {
    return s;
  }
  return 'POR CALIBRAR';
}

function validUbicacion(val: unknown): UbicacionActual {
  const s = clampStr(
    String(val || '').trim().toUpperCase(),
    BLUEPRINT_MAX.ubicacionActual
  );
  if (!s || s === 'ALM MALV') return 'ALMACEN';
  return s;
}

export function validSeccion(val: unknown): EquipmentSection {
  return String(val || '').trim().toUpperCase() === 'PIPING'
    ? 'PIPING'
    : 'MASTER';
}

function ensureAllowedEmailsList(allowedEmails: string[]): string[] {
  const set = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
  allowedEmails.forEach((e) => {
    const clean = normalizeEmail(e);
    if (clean) set.add(clean);
  });
  return Array.from(set).slice(0, MAX_WORKSPACE_MEMBERS);
}

function resolveCompactCertificateUrl(
  rawUrl: unknown,
  certId: string
): string {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (
    trimmed &&
    !trimmed.startsWith('data:') &&
    !trimmed.startsWith('blob:') &&
    trimmed.length <= BLUEPRINT_MAX.certificadoPdfUrl
  ) {
    return trimmed;
  }
  return `firestore:${certId}`;
}

function buildCompactCertificatePath(
  safeEquipoId: string,
  safeCertId: string
): string {
  const fullPath = `workspaces/${WORKSPACE_ID}/equipment/${safeEquipoId}/certificates/${safeCertId}`;
  if (fullPath.length <= BLUEPRINT_MAX.certificadoStoragePath) {
    return fullPath;
  }
  return `certificates/${safeCertId}`.slice(
    0,
    BLUEPRINT_MAX.certificadoStoragePath
  );
}

function sanitizeCertificateHistory(item: EquipmentItem): EquipmentCertificate[] {
  const rawList = Array.isArray(item.certificadosHistorial)
    ? item.certificadosHistorial
    : [];
  const safeEquipoId = sanitizeDocId(item.id, 'eq');

  const sanitized = rawList
    .filter(
      (c): c is EquipmentCertificate =>
        Boolean(c && typeof c === 'object' && c.fileName && (c.url || c.id))
    )
    .slice(0, 50)
    .map((c, idx) => {
      const safeCertId = sanitizeDocId(c.id || `cert-${idx}`, 'cert');
      const rawStoragePath =
        typeof c.storagePath === 'string' ? c.storagePath.trim() : '';
      const storagePath =
        rawStoragePath &&
        !rawStoragePath.startsWith('equipos/') &&
        rawStoragePath.length <= BLUEPRINT_MAX.certificadoStoragePath
          ? rawStoragePath
          : buildCompactCertificatePath(safeEquipoId, safeCertId);

      return {
        id: safeCertId,
        fileName:
          clampStr(c.fileName, BLUEPRINT_MAX.certificadoPdfNombre) ||
          'certificado.pdf',
        url: resolveCompactCertificateUrl(c.url, safeCertId),
        storagePath,
        calibrationDate: clampStr(
          c.calibrationDate,
          BLUEPRINT_MAX.certificadoPdfFecha
        ),
        uploadedAt:
          clampStr(c.uploadedAt, BLUEPRINT_MAX.uploadedAt) ||
          new Date().toISOString().slice(0, BLUEPRINT_MAX.uploadedAt),
        uploadedBy: clampStr(c.uploadedBy || '', BLUEPRINT_MAX.displayName),
        sizeBytes:
          Number.isFinite(Number(c.sizeBytes)) && Number(c.sizeBytes) >= 0
            ? Number(c.sizeBytes)
            : 0,
      };
    });

  if (sanitized.length === 0 && item.certificadoPdfUrl) {
    const legacyCertId = sanitizeDocId(`cert-${item.id || '0'}`, 'cert');
    sanitized.push({
      id: legacyCertId,
      fileName:
        clampStr(item.certificadoPdfNombre, BLUEPRINT_MAX.certificadoPdfNombre) ||
        'certificado.pdf',
      url: resolveCompactCertificateUrl(item.certificadoPdfUrl, legacyCertId),
      storagePath: buildCompactCertificatePath(safeEquipoId, legacyCertId),
      calibrationDate: clampStr(
        item.certificadoPdfFecha || item.fechaCalibracion,
        BLUEPRINT_MAX.certificadoPdfFecha
      ),
      uploadedAt: new Date().toISOString().slice(0, BLUEPRINT_MAX.uploadedAt),
      uploadedBy: '',
      sizeBytes: 0,
    });
  }

  return sanitized;
}

export function buildEquipmentFields(
  item: EquipmentItem,
  allowedEmails: string[]
) {
  const history = sanitizeCertificateHistory(item);
  const currentCert = history[0] || null;
  const cleanDni = clampStr(item.dni, BLUEPRINT_MAX.dni);
  const cleanNombre = clampStr(item.nombreApellido, BLUEPRINT_MAX.nombreApellido);
  const isAssigned = cleanDni.trim() !== '' || cleanNombre.trim() !== '';
  const resolvedUbicacion = isAssigned
    ? 'ASIGNADO'
    : validUbicacion(item.ubicacionActual);

  const cleanVencimiento = clampStr(
    item.vencimientoCalibracion,
    BLUEPRINT_MAX.fecha
  );
  const storedEstado = validEstado(item.estadoActual);
  const resolvedEstado: EstadoActual = cleanVencimiento.trim()
    ? inferEstadoFromVencimiento(cleanVencimiento)
    : storedEstado;
  const rawEstado2 = clampStr(item.estadoActual2, BLUEPRINT_MAX.estadoActual2);
  const resolvedEstado2 =
    resolvedEstado !== storedEstado &&
    (rawEstado2.trim() === '' ||
      rawEstado2.trim().toUpperCase() ===
        inferEstado2(storedEstado, resolvedUbicacion))
      ? clampStr(
          inferEstado2(resolvedEstado, resolvedUbicacion),
          BLUEPRINT_MAX.estadoActual2
        )
      : rawEstado2;

  return {
    workspaceId: WORKSPACE_ID,
    allowedEmails: ensureAllowedEmailsList(allowedEmails),
    indice: Number.isFinite(Number(item.indice)) ? Number(item.indice) : 1,
    codigoSical: clampStr(item.codigoSical, BLUEPRINT_MAX.codigoSical),
    descripcion: clampStr(item.descripcion, BLUEPRINT_MAX.descripcion),
    tipo: clampStr(item.tipo || 'BIENES', BLUEPRINT_MAX.tipo),
    unidad: clampStr(item.unidad || 'UND', BLUEPRINT_MAX.unidad),
    cantidad: Number.isFinite(Number(item.cantidad))
      ? Number(item.cantidad)
      : 1,
    serie: clampStr(item.serie, BLUEPRINT_MAX.serie),
    marca: clampStr(item.marca, BLUEPRINT_MAX.marca),
    modelo: clampStr(item.modelo, BLUEPRINT_MAX.modelo),
    frecuenciaCalibracion: validFreq(item.frecuenciaCalibracion),
    fechaCalibracion: clampStr(item.fechaCalibracion, BLUEPRINT_MAX.fecha),
    vencimientoCalibracion: cleanVencimiento,
    estadoActual: resolvedEstado,
    estadoActual2: resolvedEstado2,
    certificado: clampStr(item.certificado, BLUEPRINT_MAX.certificado),
    grEnvio: clampStr(item.grEnvio, BLUEPRINT_MAX.grEnvio),
    fechaEnvio: clampStr(item.fechaEnvio, BLUEPRINT_MAX.fecha),
    grRecepcion: clampStr(item.grRecepcion, BLUEPRINT_MAX.grRecepcion),
    fechaRecepcion: clampStr(item.fechaRecepcion, BLUEPRINT_MAX.fecha),
    ubicacionActual: resolvedUbicacion,
    dni: cleanDni,
    nombreApellido: cleanNombre,
    cargo: clampStr(item.cargo, BLUEPRINT_MAX.cargo),
    area: clampStr(item.area, BLUEPRINT_MAX.area),
    fechaAsignacion: clampStr(item.fechaAsignacion, BLUEPRINT_MAX.fecha),
    contenedor: clampStr(item.contenedor, BLUEPRINT_MAX.contenedor),
    estante: clampStr(item.estante, BLUEPRINT_MAX.estante),
    letra: clampStr(item.letra, BLUEPRINT_MAX.letra),
    columna: clampStr(item.columna, BLUEPRINT_MAX.columna),
    certificadoPdfUrl: currentCert ? currentCert.url : '',
    certificadoPdfNombre: currentCert ? currentCert.fileName : '',
    certificadoPdfFecha: currentCert ? currentCert.calibrationDate : '',
    certificadosHistorial: history,
    seccion: validSeccion(item.seccion),
  };
}

export function buildPersonnelFields(
  person: PersonnelMember,
  allowedEmails: string[]
) {
  return {
    workspaceId: WORKSPACE_ID,
    allowedEmails: ensureAllowedEmailsList(allowedEmails),
    dni: clampStr(person.dni, BLUEPRINT_MAX.dni),
    nombreApellido: clampStr(person.nombreApellido, BLUEPRINT_MAX.nombreApellido),
    cargo: clampStr(person.cargo, BLUEPRINT_MAX.cargo),
    area: clampStr(person.area, BLUEPRINT_MAX.area),
    estado: person.estado === 'INACTIVO' ? ('INACTIVO' as const) : ('ACTIVO' as const),
  };
}

export function isBootstrapAdminUser(user: User | null): boolean {
  if (!user?.email) return false;
  return normalizeEmail(user.email) === BOOTSTRAP_ADMIN_EMAIL;
}

export async function initializeUserAndCheckAccess(user: User): Promise<{
  authorized: boolean;
  role: TeamRole | null;
  canViewHistory: boolean;
  displayName: string;
  workspace: WorkspaceDoc | null;
  accessRequest: AccessRequestDoc | null;
}> {
  const emailLower = normalizeEmail(user.email || '');
  const isAdmin = isBootstrapAdminUser(user);

  // 1. Check authorizedUsers first (if not Admin) so we know their Admin-assigned name
  let authMember: AuthorizedMemberDoc | null = null;
  if (!isAdmin && emailLower) {
    const authPath = `authorizedUsers/${emailLower}`;
    try {
      const authSnap = await getDoc(doc(db, 'authorizedUsers', emailLower));
      if (authSnap.exists()) {
        authMember = authSnap.data() as AuthorizedMemberDoc;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, authPath);
    }
  }

  const resolvedDisplayName = clampStr(
    authMember?.displayName ||
      user.displayName ||
      (isAdmin ? 'Administradora SEPCON' : user.email || 'Usuario'),
    BLUEPRINT_MAX.displayName
  );

  // 2. Ensure user profile doc exists (never write on sign-in for existing profiles)
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const existingUserSnap = await getDoc(userRef);
    if (!existingUserSnap.exists()) {
      const photoURL = clampStr(user.photoURL || '', 500);
      await setDoc(userRef, {
        uid: user.uid,
        email: clampStr(user.email || emailLower, BLUEPRINT_MAX.email),
        displayName: resolvedDisplayName,
        photoURL,
        role: isAdmin ? 'ADMIN' : 'MEMBER',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
    console.warn('No se pudo crear el perfil de usuario por límite de cuota:', error);
  }

  // 3. If Admin, ensure shared SEPCON workspace exists
  const wsPath = `workspaces/${WORKSPACE_ID}`;
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);

  if (isAdmin) {
    try {
      const wsSnap = await getDoc(wsRef);
      if (!wsSnap.exists()) {
        const initialWorkspace: WorkspaceDoc = {
          name: 'Control de Equipos y Calibración 2026 SEPCON',
          ownerUid: user.uid,
          ownerEmail: BOOTSTRAP_ADMIN_EMAIL,
          allowedEmails: [BOOTSTRAP_ADMIN_EMAIL],
          editorEmails: [BOOTSTRAP_ADMIN_EMAIL],
        };
        await setDoc(wsRef, {
          ...initialWorkspace,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return {
          authorized: true,
          role: 'ADMIN',
          canViewHistory: true,
          displayName: resolvedDisplayName,
          workspace: initialWorkspace,
          accessRequest: null,
        };
      }
      const data = wsSnap.data() as WorkspaceDoc;
      return {
        authorized: true,
        role: 'ADMIN',
        canViewHistory: true,
        displayName: resolvedDisplayName,
        workspace: {
          ...data,
          allowedEmails: ensureAllowedEmailsList(data.allowedEmails || []),
          editorEmails: ensureAllowedEmailsList(data.editorEmails || []),
        },
        accessRequest: null,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, wsPath);
    }
  }

  // 4. For teammates: verify workspace membership
  if (authMember) {
    try {
      const wsSnap = await getDoc(wsRef);
      if (wsSnap.exists()) {
        const wsData = wsSnap.data() as WorkspaceDoc;
        const allowed = ensureAllowedEmailsList(wsData.allowedEmails || []);
        const editors = ensureAllowedEmailsList(wsData.editorEmails || []);
        if (allowed.includes(emailLower)) {
          const effectiveRole: TeamRole = editors.includes(emailLower)
            ? 'EDITOR'
            : authMember.role === 'EDITOR'
              ? 'EDITOR'
              : 'VIEWER';
          return {
            authorized: true,
            role: effectiveRole,
            canViewHistory: authMember.canViewHistory === true,
            displayName: resolvedDisplayName,
            workspace: {
              ...wsData,
              allowedEmails: allowed,
              editorEmails: editors,
            },
            accessRequest: null,
          };
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, wsPath);
    }
  }

  // 5. Not yet authorized -> check existing access request
  const reqPath = `accessRequests/${user.uid}`;
  try {
    const reqSnap = await getDoc(doc(db, 'accessRequests', user.uid));
    return {
      authorized: false,
      role: null,
      canViewHistory: false,
      displayName: resolvedDisplayName,
      workspace: null,
      accessRequest: reqSnap.exists()
        ? (reqSnap.data() as AccessRequestDoc)
        : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, reqPath);
  }
}

export async function submitAccessRequest(user: User): Promise<AccessRequestDoc> {
  const path = `accessRequests/${user.uid}`;
  const payload: AccessRequestDoc = {
    uid: user.uid,
    email: clampStr(user.email || '', BLUEPRINT_MAX.email),
    displayName: clampStr(
      user.displayName || user.email || 'Usuario',
      BLUEPRINT_MAX.displayName
    ),
    status: 'PENDING',
  };
  try {
    await setDoc(doc(db, 'accessRequests', user.uid), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToWorkspace(
  onUpdate: (ws: WorkspaceDoc) => void
): Unsubscribe {
  const path = `workspaces/${WORKSPACE_ID}`;
  return onSnapshot(
    doc(db, 'workspaces', WORKSPACE_ID),
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as WorkspaceDoc;
        onUpdate({
          ...data,
          allowedEmails: ensureAllowedEmailsList(data.allowedEmails || []),
          editorEmails: ensureAllowedEmailsList(data.editorEmails || []),
        });
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeToEquipment(
  _userEmail: string,
  _isAdmin: boolean,
  onUpdate: (items: EquipmentItem[]) => void
): Unsubscribe {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'equipment');
  const q = query(colRef, where('workspaceId', '==', WORKSPACE_ID));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: EquipmentItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawHist = Array.isArray(data.certificadosHistorial)
          ? (data.certificadosHistorial as EquipmentCertificate[])
          : [];
        const fallbackUrl = String(data.certificadoPdfUrl || '');
        const fallbackId = fallbackUrl.startsWith('firestore:')
          ? fallbackUrl.slice('firestore:'.length).trim() || `legacy-${d.id}`
          : `legacy-${d.id}`;
        const certificadosHistorial: EquipmentCertificate[] =
          rawHist.length > 0
            ? rawHist
            : fallbackUrl
              ? [
                  {
                    id: fallbackId,
                    fileName: String(
                      data.certificadoPdfNombre || 'certificado.pdf'
                    ),
                    url: fallbackUrl,
                    storagePath: '',
                    calibrationDate: String(
                      data.certificadoPdfFecha || data.fechaCalibracion || ''
                    ),
                    uploadedAt: '',
                  },
                ]
              : [];

        const cleanDni = String(data.dni || '');
        const cleanNombre = String(data.nombreApellido || '');
        const isAssigned =
          cleanDni.trim() !== '' || cleanNombre.trim() !== '';

        const resolvedUbicacion = isAssigned
          ? 'ASIGNADO'
          : validUbicacion(data.ubicacionActual);
        const vencimientoCalibracion = String(
          data.vencimientoCalibracion || ''
        );
        const storedEstado = validEstado(data.estadoActual);
        const estadoActual: EstadoActual = vencimientoCalibracion.trim()
          ? inferEstadoFromVencimiento(vencimientoCalibracion)
          : storedEstado;
        const rawEstado2 = String(data.estadoActual2 || '');
        const estadoActual2 =
          estadoActual !== storedEstado &&
          (rawEstado2.trim() === '' ||
            rawEstado2.trim().toUpperCase() ===
              inferEstado2(storedEstado, resolvedUbicacion))
            ? inferEstado2(estadoActual, resolvedUbicacion)
            : rawEstado2;

        return {
          id: d.id,
          indice: Number(data.indice) || 1,
          codigoSical: String(data.codigoSical || data.sicalCode || ''),
          descripcion: String(data.descripcion || ''),
          tipo: String(data.tipo || 'BIENES'),
          unidad: String(data.unidad || 'UND'),
          cantidad: Number(data.cantidad ?? 1),
          serie: String(data.serie || ''),
          marca: String(data.marca || ''),
          modelo: String(data.modelo || ''),
          frecuenciaCalibracion: validFreq(data.frecuenciaCalibracion),
          fechaCalibracion: String(data.fechaCalibracion || ''),
          vencimientoCalibracion,
          estadoActual,
          estadoActual2,
          certificado: String(data.certificado || ''),
          grEnvio: String(data.grEnvio || ''),
          fechaEnvio: String(data.fechaEnvio || ''),
          grRecepcion: String(data.grRecepcion || ''),
          fechaRecepcion: String(data.fechaRecepcion || ''),
          ubicacionActual: resolvedUbicacion,
          dni: cleanDni,
          nombreApellido: cleanNombre,
          cargo: String(data.cargo || ''),
          area: String(data.area || ''),
          fechaAsignacion: String(data.fechaAsignacion || ''),
          contenedor: String(data.contenedor || ''),
          estante: String(data.estante || ''),
          letra: String(data.letra || ''),
          columna: String(data.columna || ''),
          certificadoPdfUrl:
            certificadosHistorial[0]?.url || fallbackUrl || '',
          certificadoPdfNombre:
            certificadosHistorial[0]?.fileName ||
            String(data.certificadoPdfNombre || ''),
          certificadoPdfFecha:
            certificadosHistorial[0]?.calibrationDate ||
            String(data.certificadoPdfFecha || ''),
          certificadosHistorial,
          seccion: validSeccion(data.seccion),
        };
      });
      list.sort((a, b) => a.indice - b.indice);
      onUpdate(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeToPersonnel(
  _userEmail: string,
  _isAdmin: boolean,
  onUpdate: (personnel: PersonnelMember[]) => void
): Unsubscribe {
  const path = `workspaces/${WORKSPACE_ID}/personnel`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'personnel');
  const q = query(colRef, where('workspaceId', '==', WORKSPACE_ID));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: PersonnelMember[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          dni: String(data.dni || ''),
          nombreApellido: String(data.nombreApellido || ''),
          cargo: String(data.cargo || ''),
          area: String(data.area || ''),
          estado: data.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO',
        };
      });
      list.sort((a, b) =>
        a.nombreApellido.localeCompare(b.nombreApellido, 'es')
      );
      onUpdate(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeToAuthorizedUsers(
  onUpdate: (members: AuthorizedMemberDoc[]) => void
): Unsubscribe {
  const path = 'authorizedUsers';
  return onSnapshot(
    collection(db, 'authorizedUsers'),
    (snapshot) => {
      const list = snapshot.docs.map((d) => {
        const data = d.data() as AuthorizedMemberDoc;
        return {
          ...data,
          canViewHistory: data.canViewHistory === true,
        };
      });
      list.sort((a, b) => a.email.localeCompare(b.email));
      onUpdate(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeToOwnAuthorizedMember(
  email: string,
  onUpdate: (member: AuthorizedMemberDoc | null) => void
): Unsubscribe {
  const emailLower = normalizeEmail(email);
  const path = `authorizedUsers/${emailLower}`;
  return onSnapshot(
    doc(db, 'authorizedUsers', emailLower),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as AuthorizedMemberDoc;
      onUpdate({
        ...data,
        canViewHistory: data.canViewHistory === true,
      });
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeToAccessRequests(
  onUpdate: (requests: AccessRequestDoc[]) => void
): Unsubscribe {
  const path = 'accessRequests';
  return onSnapshot(
    collection(db, 'accessRequests'),
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as AccessRequestDoc);
      onUpdate(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

const VALID_AUDIT_ACTIONS: AuditAction[] = [
  'CREACION',
  'EDICION',
  'CALIBRACION',
  'ASIGNACION',
  'DEVOLUCION',
  'ELIMINACION',
  'IMPORTACION',
];

export function subscribeToAuditLogs(
  _userEmail: string,
  _isAdmin: boolean,
  onUpdate: (logs: AuditLogEntry[]) => void
): Unsubscribe {
  const path = `workspaces/${WORKSPACE_ID}/auditLogs`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs');
  const q = query(colRef, where('workspaceId', '==', WORKSPACE_ID));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: AuditLogEntry[] = snapshot.docs.map((d) => {
        const data = d.data();
        const rawAction = String(data.action || 'EDICION').toUpperCase();
        const action: AuditAction = VALID_AUDIT_ACTIONS.includes(
          rawAction as AuditAction
        )
          ? (rawAction as AuditAction)
          : 'EDICION';
        return {
          id: d.id,
          actorUid: String(data.actorUid || ''),
          actorEmail: String(data.actorEmail || ''),
          actorName: String(data.actorName || ''),
          action,
          equipmentId: String(data.equipmentId || ''),
          codigoSical: String(data.codigoSical || ''),
          equipmentDescription: String(data.equipmentDescription || ''),
          equipmentSerie: String(data.equipmentSerie || ''),
          custodianName: String(data.custodianName || ''),
          custodianDni: String(data.custodianDni || ''),
          details: String(data.details || ''),
          timestampIso: String(data.timestampIso || ''),
        };
      });
      list.sort((a, b) => b.timestampIso.localeCompare(a.timestampIso));
      onUpdate(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function logEquipmentAuditEvent(params: {
  actorUid: string;
  actorEmail: string;
  actorName: string;
  action: AuditAction;
  equipmentId: string;
  codigoSical: string;
  equipmentDescription: string;
  equipmentSerie?: string;
  custodianName?: string;
  custodianDni?: string;
  details: string;
  allowedEmails: string[];
}): Promise<void> {
  const logId = sanitizeDocId(
    `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    'log'
  );
  const path = `workspaces/${WORKSPACE_ID}/auditLogs/${logId}`;
  const cleanEmail = clampStr(
    normalizeEmail(params.actorEmail) || 'usuario@sepcon.local',
    BLUEPRINT_MAX.email
  );
  const cleanName =
    clampStr(params.actorName.trim(), BLUEPRINT_MAX.displayName) || cleanEmail;
  const cleanDetails =
    clampStr(params.details.trim(), BLUEPRINT_MAX.auditDetails) ||
    'Movimiento registrado';
  const timestampIso = new Date().toISOString().slice(0, BLUEPRINT_MAX.timestampIso);
  const effectiveActorUid = auth.currentUser?.uid || params.actorUid;

  try {
    await setDoc(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', logId), {
      workspaceId: WORKSPACE_ID,
      allowedEmails: ensureAllowedEmailsList(params.allowedEmails),
      actorUid: effectiveActorUid,
      actorEmail: cleanEmail,
      actorName: cleanName,
      action: params.action,
      equipmentId: clampStr(params.equipmentId, BLUEPRINT_MAX.equipmentId),
      codigoSical: clampStr(
        params.codigoSical || 'SIN CÓDIGO',
        BLUEPRINT_MAX.codigoSical
      ),
      equipmentDescription: clampStr(
        params.equipmentDescription,
        BLUEPRINT_MAX.descripcion
      ),
      equipmentSerie: clampStr(params.equipmentSerie || '', BLUEPRINT_MAX.serie),
      custodianName: clampStr(
        params.custodianName || '',
        BLUEPRINT_MAX.nombreApellido
      ),
      custodianDni: clampStr(params.custodianDni || '', BLUEPRINT_MAX.dni),
      details: cleanDetails,
      timestampIso,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const AUDIT_FIELD_LABELS: Array<{ key: keyof EquipmentItem; label: string }> = [
  { key: 'codigoSical', label: 'Código SICAL' },
  { key: 'descripcion', label: 'Descripción' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'unidad', label: 'Unidad' },
  { key: 'cantidad', label: 'Cantidad' },
  { key: 'serie', label: 'Serie' },
  { key: 'marca', label: 'Marca' },
  { key: 'modelo', label: 'Modelo' },
  { key: 'frecuenciaCalibracion', label: 'Frecuencia' },
  { key: 'fechaCalibracion', label: 'Fecha Calibración' },
  { key: 'vencimientoCalibracion', label: 'Vencimiento' },
  { key: 'estadoActual', label: 'Estado' },
  { key: 'estadoActual2', label: 'Estado 2' },
  { key: 'certificado', label: 'Certificado' },
  { key: 'grEnvio', label: 'GR Envío' },
  { key: 'fechaEnvio', label: 'Fecha Envío' },
  { key: 'grRecepcion', label: 'GR Recepción' },
  { key: 'fechaRecepcion', label: 'Fecha Recepción' },
  { key: 'ubicacionActual', label: 'Ubicación' },
  { key: 'dni', label: 'DNI' },
  { key: 'nombreApellido', label: 'Responsable' },
  { key: 'cargo', label: 'Cargo' },
  { key: 'area', label: 'Área' },
  { key: 'fechaAsignacion', label: 'Fecha Asignación' },
  { key: 'contenedor', label: 'Contenedor' },
  { key: 'estante', label: 'Estante' },
  { key: 'letra', label: 'Letra' },
  { key: 'columna', label: 'Columna' },
];

export function classifyEquipmentChange(
  prev: EquipmentItem,
  next: EquipmentItem
): { action: AuditAction; details: string } | null {
  const diffs: string[] = [];
  const changedKeys = new Set<keyof EquipmentItem>();

  for (const { key, label } of AUDIT_FIELD_LABELS) {
    const oldVal = String(prev[key] ?? '').trim();
    const newVal = String(next[key] ?? '').trim();
    if (oldVal !== newVal) {
      changedKeys.add(key);
      diffs.push(`${label}: "${oldVal || '—'}" → "${newVal || '—'}"`);
    }
  }

  const prevCerts = prev.certificadosHistorial || [];
  const nextCerts = next.certificadosHistorial || [];
  if (
    prevCerts.length !== nextCerts.length ||
    prevCerts[0]?.id !== nextCerts[0]?.id
  ) {
    changedKeys.add('certificado');
    const prevLabel = prevCerts[0]?.fileName || 'Sin PDF';
    const nextLabel = nextCerts[0]?.fileName || 'Sin PDF';
    diffs.push(
      `PDF Certificado (${prevCerts.length} → ${nextCerts.length}): "${prevLabel}" → "${nextLabel}"`
    );
  }

  if (diffs.length === 0) return null;

  const hadAssignee =
    prev.dni.trim() !== '' || prev.nombreApellido.trim() !== '';
  const hasAssignee =
    next.dni.trim() !== '' || next.nombreApellido.trim() !== '';

  let action: AuditAction = 'EDICION';

  if (!hadAssignee && hasAssignee) {
    action = 'ASIGNACION';
  } else if (hadAssignee && !hasAssignee) {
    action = 'DEVOLUCION';
  } else if (
    changedKeys.has('dni') ||
    changedKeys.has('nombreApellido')
  ) {
    action = 'ASIGNACION';
  } else if (
    changedKeys.has('fechaCalibracion') ||
    changedKeys.has('vencimientoCalibracion') ||
    changedKeys.has('estadoActual') ||
    changedKeys.has('certificado') ||
    changedKeys.has('frecuenciaCalibracion')
  ) {
    action = 'CALIBRACION';
  }

  const summary = diffs.slice(0, 8).join(' | ');
  const suffix = diffs.length > 8 ? ` (+${diffs.length - 8} campos más)` : '';
  return {
    action,
    details: `${summary}${suffix}`,
  };
}

function isLegacyUpdateFallbackError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code.includes('permission-denied') ||
    code.includes('not-found') ||
    msg.includes('permission') ||
    msg.includes('not-found') ||
    msg.includes('no document to update')
  );
}

function resolvePreservedAllowedEmails(
  existingAllowedRaw: unknown,
  fallbackAllowed: string[]
): string[] {
  if (
    Array.isArray(existingAllowedRaw) &&
    existingAllowedRaw.length >= 1 &&
    existingAllowedRaw.length <= MAX_WORKSPACE_MEMBERS &&
    existingAllowedRaw.every((e): e is string => typeof e === 'string') &&
    existingAllowedRaw.includes(BOOTSTRAP_ADMIN_EMAIL)
  ) {
    return existingAllowedRaw;
  }
  if (Array.isArray(existingAllowedRaw)) {
    const clean = existingAllowedRaw
      .filter((e): e is string => typeof e === 'string')
      .map((e) => normalizeEmail(e))
      .filter(Boolean);
    if (clean.length > 0) {
      return ensureAllowedEmailsList(clean);
    }
  }
  return ensureAllowedEmailsList(fallbackAllowed);
}

function hasValidFirestoreTimestamp(val: unknown): boolean {
  return Boolean(
    val &&
      typeof val === 'object' &&
      'toMillis' in val &&
      typeof (val as { toMillis?: unknown }).toMillis === 'function'
  );
}

async function fetchDocPreferServer(
  ref: DocumentReference
): Promise<DocumentSnapshot> {
  try {
    return await getDocFromServer(ref);
  } catch {
    return getDoc(ref);
  }
}

export async function saveEquipmentToFirestore(
  item: EquipmentItem,
  isNew: boolean,
  allowedEmails: string[],
  uid: string
): Promise<void> {
  const safeId = sanitizeDocId(item.id, 'eq');
  const path = `workspaces/${WORKSPACE_ID}/equipment/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
  const fields = buildEquipmentFields(item, allowedEmails);
  const effectiveUid = auth.currentUser?.uid || uid;

  try {
    if (isNew) {
      await setDoc(ref, {
        ...fields,
        createdByUid: effectiveUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { workspaceId: _w, allowedEmails: _a, ...mutableFields } = fields;
      try {
        await updateDoc(ref, {
          ...mutableFields,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        if (!isLegacyUpdateFallbackError(updateErr)) {
          throw updateErr;
        }
        const existingSnap = await fetchDocPreferServer(ref);
        if (!existingSnap.exists()) {
          await setDoc(ref, {
            ...fields,
            createdByUid: effectiveUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingData = existingSnap.data();
          const hasValidCreatedBy =
            typeof existingData.createdByUid === 'string' &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.createdByUid);
          const hasValidWorkspaceId =
            typeof existingData.workspaceId === 'string' &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.workspaceId);

          await setDoc(ref, {
            ...fields,
            workspaceId: hasValidWorkspaceId
              ? existingData.workspaceId
              : WORKSPACE_ID,
            allowedEmails: resolvePreservedAllowedEmails(
              existingData.allowedEmails,
              fields.allowedEmails
            ),
            createdByUid: hasValidCreatedBy
              ? existingData.createdByUid
              : effectiveUid,
            createdAt: hasValidFirestoreTimestamp(existingData.createdAt)
              ? existingData.createdAt
              : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function deleteEquipmentFromFirestore(
  id: string,
  certIds: string[] = []
): Promise<void> {
  const safeId = sanitizeDocId(id, 'eq');
  const path = `workspaces/${WORKSPACE_ID}/equipment/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }

  for (const certId of certIds) {
    const safeCertId = sanitizeDocId(certId, 'cert');
    await Promise.all([
      deleteDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeId,
          'certificates',
          safeCertId,
          'chunks',
          'part-1'
        )
      ).catch(() => {}),
      deleteDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeId,
          'certificates',
          safeCertId,
          'chunks',
          'part-2'
        )
      ).catch(() => {}),
      deleteDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeId,
          'certificates',
          safeCertId,
          'chunks',
          'part-3'
        )
      ).catch(() => {}),
    ]);
    await deleteDoc(
      doc(
        db,
        'workspaces',
        WORKSPACE_ID,
        'equipment',
        safeId,
        'certificates',
        safeCertId
      )
    ).catch(() => {});
  }
}

export async function deleteMultipleEquipmentFromFirestore(
  targets: Array<{ id: string; legacyCertIds?: string[] }>
): Promise<number> {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  if (targets.length === 0) return 0;

  const seenIds = new Set<string>();
  const uniqueTargets: Array<{ safeId: string; legacyCertIds: string[] }> = [];
  for (const target of targets) {
    const safeId = sanitizeDocId(target.id, 'eq');
    if (seenIds.has(safeId)) continue;
    seenIds.add(safeId);
    uniqueTargets.push({
      safeId,
      legacyCertIds: (target.legacyCertIds || []).filter(Boolean),
    });
  }

  if (uniqueTargets.length === 0) return 0;

  const equipmentDeleteOps = uniqueTargets.map(({ safeId }) => {
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
    return (batch: ReturnType<typeof writeBatch>) => batch.delete(ref);
  });

  await commitInChunks(equipmentDeleteOps, path, OperationType.DELETE);

  // Best-effort cleanup only for legacy Firestore-stored certificate subcollections/chunks
  const legacyCleanupOps: Array<(batch: ReturnType<typeof writeBatch>) => void> =
    [];
  for (const { safeId, legacyCertIds } of uniqueTargets) {
    for (const certId of legacyCertIds) {
      const safeCertId = sanitizeDocId(certId, 'cert');
      for (const part of ['part-1', 'part-2', 'part-3']) {
        const chunkRef = doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeId,
          'certificates',
          safeCertId,
          'chunks',
          part
        );
        legacyCleanupOps.push((batch) => batch.delete(chunkRef));
      }
      const certRef = doc(
        db,
        'workspaces',
        WORKSPACE_ID,
        'equipment',
        safeId,
        'certificates',
        safeCertId
      );
      legacyCleanupOps.push((batch) => batch.delete(certRef));
    }
  }

  if (legacyCleanupOps.length > 0) {
    await commitInChunks(legacyCleanupOps, path, OperationType.DELETE).catch(
      () => {}
    );
  }

  return uniqueTargets.length;
}

export async function moveEquipmentSectionInFirestore(
  ids: string[],
  targetSection: EquipmentSection
): Promise<number> {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  if (ids.length === 0) return 0;

  const seenIds = new Set<string>();
  const uniqueIds: string[] = [];
  for (const id of ids) {
    const safeId = sanitizeDocId(id, 'eq');
    if (seenIds.has(safeId)) continue;
    seenIds.add(safeId);
    uniqueIds.push(safeId);
  }

  if (uniqueIds.length === 0) return 0;

  // Use batch.update so ONLY seccion and updatedAt are modified —
  // codes, serials, statuses, assignments, PDF certificates, and history stay 100% intact.
  const ops = uniqueIds.map((safeId) => {
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
    return (batch: ReturnType<typeof writeBatch>) =>
      batch.update(ref, {
        seccion: targetSection,
        updatedAt: serverTimestamp(),
      });
  });

  await commitInChunks(ops, path, OperationType.UPDATE);
  return uniqueIds.length;
}

export async function updateEquipmentLocationOnScanInFirestore(
  id: string,
  newLocation: string,
  wasAssigned: boolean,
  nextEstado2: string
): Promise<void> {
  const safeId = sanitizeDocId(id, 'eq');
  const path = `workspaces/${WORKSPACE_ID}/equipment/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
  const resolvedLocation = validUbicacion(newLocation);

  const patch: Record<string, unknown> = {
    ubicacionActual: resolvedLocation,
    estadoActual2: clampStr(nextEstado2, BLUEPRINT_MAX.estadoActual2),
    updatedAt: serverTimestamp(),
  };

  if (wasAssigned) {
    patch.dni = '';
    patch.nombreApellido = '';
    patch.cargo = '';
    patch.area = '';
    patch.fechaAsignacion = '';
  }

  try {
    await updateDoc(ref, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revertEquipmentOnScanVoidInFirestore(params: {
  id: string;
  previousLocation: string;
  nextEstado2: string;
  restoreCustodian?: {
    nombreApellido: string;
    dni: string;
  };
}): Promise<void> {
  const safeId = sanitizeDocId(params.id, 'eq');
  const path = `workspaces/${WORKSPACE_ID}/equipment/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
  const rawPrev = String(params.previousLocation || '').trim();
  const resolvedLocation =
    rawPrev === '' || rawPrev.toUpperCase() === 'SIN UBICACIÓN'
      ? ''
      : validUbicacion(rawPrev);

  const patch: Record<string, unknown> = {
    ubicacionActual: resolvedLocation,
    estadoActual2: clampStr(params.nextEstado2, BLUEPRINT_MAX.estadoActual2),
    updatedAt: serverTimestamp(),
  };

  if (params.restoreCustodian) {
    patch.nombreApellido = clampUtf8(
      params.restoreCustodian.nombreApellido,
      BLUEPRINT_MAX.nombreApellido
    );
    patch.dni = clampUtf8(params.restoreCustodian.dni, BLUEPRINT_MAX.dni);
  }

  try {
    await updateDoc(ref, patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function savePersonnelToFirestore(
  person: PersonnelMember,
  isNew: boolean,
  allowedEmails: string[],
  uid: string
): Promise<void> {
  const safeId = sanitizeDocId(person.id, 'per');
  const path = `workspaces/${WORKSPACE_ID}/personnel/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId);
  const fields = buildPersonnelFields(person, allowedEmails);
  const effectiveUid = auth.currentUser?.uid || uid;

  try {
    if (isNew) {
      await setDoc(ref, {
        ...fields,
        createdByUid: effectiveUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { workspaceId: _w, allowedEmails: _a, ...mutableFields } = fields;
      try {
        await updateDoc(ref, {
          ...mutableFields,
          updatedAt: serverTimestamp(),
        });
      } catch (updateErr) {
        if (!isLegacyUpdateFallbackError(updateErr)) {
          throw updateErr;
        }
        const existingSnap = await fetchDocPreferServer(ref);
        if (!existingSnap.exists()) {
          await setDoc(ref, {
            ...fields,
            createdByUid: effectiveUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const existingData = existingSnap.data();
          const hasValidCreatedBy =
            typeof existingData.createdByUid === 'string' &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.createdByUid);
          const hasValidWorkspaceId =
            typeof existingData.workspaceId === 'string' &&
            /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.workspaceId);

          await setDoc(ref, {
            ...fields,
            workspaceId: hasValidWorkspaceId
              ? existingData.workspaceId
              : WORKSPACE_ID,
            allowedEmails: resolvePreservedAllowedEmails(
              existingData.allowedEmails,
              fields.allowedEmails
            ),
            createdByUid: hasValidCreatedBy
              ? existingData.createdByUid
              : effectiveUid,
            createdAt: hasValidFirestoreTimestamp(existingData.createdAt)
              ? existingData.createdAt
              : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function deletePersonnelFromFirestore(id: string): Promise<void> {
  const safeId = sanitizeDocId(id, 'per');
  const path = `workspaces/${WORKSPACE_ID}/personnel/${safeId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function commitInChunks(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  path: string,
  operationType: OperationType
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, operationType, path);
    }
  }
}

export async function upsertImportedEquipmentToFirestore(
  importedItems: EquipmentItem[],
  existingItems: EquipmentItem[],
  allowedEmails: string[],
  uid: string
): Promise<{ createdCount: number; updatedCount: number }> {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'equipment');
  const effectiveUid = auth.currentUser?.uid || uid;

  // Query Firestore directly so matching sees 100% of equipment in workspaces/sepcon-main/equipment
  const rawDocsById = new Map<string, Record<string, unknown>>();
  const freshExistingById = new Map<string, EquipmentItem>();

  existingItems.forEach((eq) => {
    freshExistingById.set(eq.id, eq);
  });

  try {
    const snap = await getDocs(colRef);
    snap.docs.forEach((d) => {
      const data = d.data();
      rawDocsById.set(d.id, data);
      const fromCache = freshExistingById.get(d.id);
      freshExistingById.set(d.id, {
        id: d.id,
        indice: Number(data.indice) || fromCache?.indice || 1,
        codigoSical: String(
          data.codigoSical ?? data.sicalCode ?? fromCache?.codigoSical ?? ''
        ),
        descripcion: String(data.descripcion ?? fromCache?.descripcion ?? ''),
        tipo: String(data.tipo ?? fromCache?.tipo ?? 'BIENES'),
        unidad: String(data.unidad ?? fromCache?.unidad ?? 'UND'),
        cantidad: Number(data.cantidad ?? fromCache?.cantidad ?? 1),
        serie: String(data.serie ?? fromCache?.serie ?? ''),
        marca: String(data.marca ?? fromCache?.marca ?? ''),
        modelo: String(data.modelo ?? fromCache?.modelo ?? ''),
        frecuenciaCalibracion: validFreq(
          data.frecuenciaCalibracion ?? fromCache?.frecuenciaCalibracion
        ),
        fechaCalibracion: String(
          data.fechaCalibracion ?? fromCache?.fechaCalibracion ?? ''
        ),
        vencimientoCalibracion: String(
          data.vencimientoCalibracion ??
            fromCache?.vencimientoCalibracion ??
            ''
        ),
        estadoActual: validEstado(data.estadoActual ?? fromCache?.estadoActual),
        estadoActual2: String(
          data.estadoActual2 ?? fromCache?.estadoActual2 ?? ''
        ),
        certificado: String(data.certificado ?? fromCache?.certificado ?? ''),
        grEnvio: String(data.grEnvio ?? fromCache?.grEnvio ?? ''),
        fechaEnvio: String(data.fechaEnvio ?? fromCache?.fechaEnvio ?? ''),
        grRecepcion: String(data.grRecepcion ?? fromCache?.grRecepcion ?? ''),
        fechaRecepcion: String(
          data.fechaRecepcion ?? fromCache?.fechaRecepcion ?? ''
        ),
        ubicacionActual: validUbicacion(
          data.ubicacionActual ?? fromCache?.ubicacionActual
        ),
        dni: String(data.dni ?? fromCache?.dni ?? ''),
        nombreApellido: String(
          data.nombreApellido ?? fromCache?.nombreApellido ?? ''
        ),
        cargo: String(data.cargo ?? fromCache?.cargo ?? ''),
        area: String(data.area ?? fromCache?.area ?? ''),
        fechaAsignacion: String(
          data.fechaAsignacion ?? fromCache?.fechaAsignacion ?? ''
        ),
        contenedor: String(data.contenedor ?? fromCache?.contenedor ?? ''),
        estante: String(data.estante ?? fromCache?.estante ?? ''),
        letra: String(data.letra ?? fromCache?.letra ?? ''),
        columna: String(data.columna ?? fromCache?.columna ?? ''),
        certificadoPdfUrl: fromCache?.certificadoPdfUrl || '',
        certificadoPdfNombre: fromCache?.certificadoPdfNombre || '',
        certificadoPdfFecha: fromCache?.certificadoPdfFecha || '',
        certificadosHistorial: fromCache?.certificadosHistorial || [],
      });
    });
  } catch {
    // Fallback to client list if direct fetch fails offline
  }

  const authoritativeExisting = Array.from(freshExistingById.values());
  const usedIds = new Set(authoritativeExisting.map((eq) => eq.id));
  const matchMap = matchImportedEquipmentList(
    importedItems,
    authoritativeExisting
  );

  let nextIdxCounter =
    authoritativeExisting.length > 0
      ? Math.max(...authoritativeExisting.map((e) => Number(e.indice) || 0)) + 1
      : 1;

  const updateOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const toCreate: EquipmentItem[] = [];

  importedItems.forEach((incoming, idx) => {
    const matched = matchMap.get(incoming.id);

    if (matched) {
      const safeId = sanitizeDocId(matched.id, 'eq');
      const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
      const rawExisting = rawDocsById.get(matched.id);

      const hasExistingAssignee =
        matched.dni.trim() !== '' || matched.nombreApellido.trim() !== '';
      const incomingHasAssignee =
        incoming.dni.trim() !== '' || incoming.nombreApellido.trim() !== '';
      const incomingHasLocation =
        incoming.hasExplicitLocation === true &&
        incoming.ubicacionActual.trim() !== '';

      // Strictly include ONLY changed Excel-sourced fields in the { merge: true } payload.
      // NEVER touch PDF fields (certificateUrl, certificateBase64, certificateName,
      // uploadedBy, certificadoPdfUrl, certificadoPdfNombre, certificadoPdfFecha,
      // certificadosHistorial) or existing assignments/audit history, and skip no-op rows.
      const excelMergeFields: Record<string, unknown> = {};

      if (!rawExisting || rawExisting.workspaceId !== WORKSPACE_ID) {
        excelMergeFields.workspaceId = WORKSPACE_ID;
      }
      if (
        !rawExisting ||
        !Array.isArray(rawExisting.allowedEmails) ||
        rawExisting.allowedEmails.length === 0
      ) {
        excelMergeFields.allowedEmails = ensureAllowedEmailsList(allowedEmails);
      }

      if (!(Number.isFinite(Number(matched.indice)) && matched.indice > 0)) {
        excelMergeFields.indice =
          Number.isFinite(Number(incoming.indice)) && incoming.indice > 0
            ? incoming.indice
            : nextIdxCounter++;
      }

      const setIfChangedStr = (
        field: keyof EquipmentItem,
        rawIncomingVal: string,
        maxLen: number
      ) => {
        if (!rawIncomingVal.trim()) return;
        const clamped = clampStr(rawIncomingVal, maxLen);
        if (String(matched[field] ?? '') !== clamped) {
          excelMergeFields[field] = clamped;
        }
      };

      setIfChangedStr('codigoSical', incoming.codigoSical, BLUEPRINT_MAX.codigoSical);
      setIfChangedStr('descripcion', incoming.descripcion, BLUEPRINT_MAX.descripcion);
      setIfChangedStr('tipo', incoming.tipo, BLUEPRINT_MAX.tipo);
      setIfChangedStr('unidad', incoming.unidad, BLUEPRINT_MAX.unidad);

      if (
        Number.isFinite(Number(incoming.cantidad)) &&
        Number(incoming.cantidad) > 0 &&
        Number(matched.cantidad) !== Number(incoming.cantidad)
      ) {
        excelMergeFields.cantidad = Number(incoming.cantidad);
      }
      if (normalizeSerieKey(incoming.serie)) {
        setIfChangedStr('serie', incoming.serie, BLUEPRINT_MAX.serie);
      }
      setIfChangedStr('marca', incoming.marca, BLUEPRINT_MAX.marca);
      setIfChangedStr('modelo', incoming.modelo, BLUEPRINT_MAX.modelo);

      if (incoming.frecuenciaCalibracion) {
        const nextFreq = validFreq(incoming.frecuenciaCalibracion);
        if (matched.frecuenciaCalibracion !== nextFreq) {
          excelMergeFields.frecuenciaCalibracion = nextFreq;
        }
      }
      setIfChangedStr('fechaCalibracion', incoming.fechaCalibracion, BLUEPRINT_MAX.fecha);
      setIfChangedStr(
        'vencimientoCalibracion',
        incoming.vencimientoCalibracion,
        BLUEPRINT_MAX.fecha
      );
      if (
        incoming.hasExplicitEstado !== false ||
        incoming.vencimientoCalibracion.trim() !== ''
      ) {
        const nextEstado = validEstado(incoming.estadoActual);
        if (matched.estadoActual !== nextEstado) {
          excelMergeFields.estadoActual = nextEstado;
        }
      }

      setIfChangedStr('grEnvio', incoming.grEnvio, BLUEPRINT_MAX.grEnvio);
      setIfChangedStr('fechaEnvio', incoming.fechaEnvio, BLUEPRINT_MAX.fecha);
      setIfChangedStr('grRecepcion', incoming.grRecepcion, BLUEPRINT_MAX.grRecepcion);
      setIfChangedStr('fechaRecepcion', incoming.fechaRecepcion, BLUEPRINT_MAX.fecha);
      setIfChangedStr('certificado', incoming.certificado, BLUEPRINT_MAX.certificado);
      setIfChangedStr('contenedor', incoming.contenedor, BLUEPRINT_MAX.contenedor);
      setIfChangedStr('estante', incoming.estante, BLUEPRINT_MAX.estante);
      setIfChangedStr('letra', incoming.letra, BLUEPRINT_MAX.letra);
      setIfChangedStr('columna', incoming.columna, BLUEPRINT_MAX.columna);

      // Preserve existing assignments 100%; only assign if previously unassigned and Excel brings assignee
      if (hasExistingAssignee) {
        if (String(matched.ubicacionActual || '').trim().toUpperCase() !== 'ASIGNADO') {
          excelMergeFields.ubicacionActual = 'ASIGNADO';
        }
      } else if (incomingHasAssignee) {
        setIfChangedStr('dni', incoming.dni, BLUEPRINT_MAX.dni);
        setIfChangedStr(
          'nombreApellido',
          incoming.nombreApellido,
          BLUEPRINT_MAX.nombreApellido
        );
        setIfChangedStr('cargo', incoming.cargo, BLUEPRINT_MAX.cargo);
        setIfChangedStr('area', incoming.area, BLUEPRINT_MAX.area);
        setIfChangedStr(
          'fechaAsignacion',
          incoming.fechaAsignacion,
          BLUEPRINT_MAX.fecha
        );
        if (String(matched.ubicacionActual || '').trim().toUpperCase() !== 'ASIGNADO') {
          excelMergeFields.ubicacionActual = 'ASIGNADO';
        }
      } else if (incomingHasLocation) {
        const nextUbic = validUbicacion(incoming.ubicacionActual);
        if (String(matched.ubicacionActual || '').trim().toUpperCase() !== nextUbic) {
          excelMergeFields.ubicacionActual = nextUbic;
        }
      }

      if (incoming.hasExplicitEstado2 === true && incoming.estadoActual2.trim()) {
        setIfChangedStr(
          'estadoActual2',
          incoming.estadoActual2,
          BLUEPRINT_MAX.estadoActual2
        );
      } else if (!hasExistingAssignee && incomingHasAssignee) {
        const nextEst2 = clampStr(
          inferEstado2(
            validEstado(
              excelMergeFields.estadoActual ?? matched.estadoActual
            ),
            'ASIGNADO'
          ),
          BLUEPRINT_MAX.estadoActual2
        );
        if (matched.estadoActual2 !== nextEst2) {
          excelMergeFields.estadoActual2 = nextEst2;
        }
      }

      if (Object.keys(excelMergeFields).length > 0) {
        excelMergeFields.updatedAt = serverTimestamp();
        updateOps.push((b) => b.set(ref, excelMergeFields, { merge: true }));
      }
    } else {
      let newId = sanitizeDocId(
        `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        'imp'
      );
      while (usedIds.has(newId)) {
        newId = sanitizeDocId(
          `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
          'imp'
        );
      }
      usedIds.add(newId);

      const incomingAssigned =
        incoming.dni.trim() !== '' || incoming.nombreApellido.trim() !== '';
      const resolvedUbic: UbicacionActual = incomingAssigned
        ? 'ASIGNADO'
        : validUbicacion(incoming.ubicacionActual);

      const newItem: EquipmentItem = {
        ...incoming,
        id: newId,
        indice:
          Number.isFinite(Number(incoming.indice)) && incoming.indice > 0
            ? incoming.indice
            : nextIdxCounter++,
        ubicacionActual: resolvedUbic,
        estadoActual2:
          incomingAssigned && incoming.ubicacionActual !== 'ASIGNADO'
            ? inferEstado2(incoming.estadoActual, 'ASIGNADO')
            : incoming.estadoActual2,
      };
      toCreate.push(newItem);
    }
  });

  // Update existing items in safe writeBatch chunks with { merge: true } (100% PDF/assignment safe)
  if (updateOps.length > 0) {
    await commitInChunks(updateOps, path, OperationType.UPDATE);
  }

  // Create new items via chunked batches
  if (toCreate.length > 0) {
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    toCreate.forEach((item) => {
      const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', item.id);
      const fields = buildEquipmentFields(item, allowedEmails);
      ops.push((b) =>
        b.set(ref, {
          ...fields,
          createdByUid: effectiveUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    });
    await commitInChunks(ops, path, OperationType.CREATE);
  }

  return {
    createdCount: toCreate.length,
    updatedCount: updateOps.length,
  };
}

export async function migrateEquipmentLocationsInFirestore(): Promise<number> {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'equipment');
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  try {
    const snap = await getDocs(colRef);
    snap.docs.forEach((d) => {
      const data = d.data();
      const rawUbic = String(data.ubicacionActual || '').trim().toUpperCase();
      const hasAssignee =
        String(data.dni || '').trim() !== '' ||
        String(data.nombreApellido || '').trim() !== '';

      const nextUbic = hasAssignee
        ? 'ASIGNADO'
        : rawUbic === 'ALM MALV'
          ? 'ALMACEN'
          : null;

      if (!nextUbic || nextUbic === rawUbic) return;

      const estado = validEstado(data.estadoActual);
      const currentEstado2 = String(data.estadoActual2 || '').trim();
      const updatePayload: Record<string, unknown> = {
        ubicacionActual: nextUbic,
        updatedAt: serverTimestamp(),
      };

      if (
        !currentEstado2 ||
        /ALM\s*MALV/i.test(currentEstado2) ||
        currentEstado2.toUpperCase() ===
          inferEstado2(estado, rawUbic || 'ALMACEN')
      ) {
        updatePayload.estadoActual2 = clampStr(
          inferEstado2(estado, nextUbic),
          BLUEPRINT_MAX.estadoActual2
        );
      }

      ops.push((b) => b.update(d.ref, updatePayload));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  if (ops.length === 0) return 0;

  await commitInChunks(ops, path, OperationType.UPDATE);
  return ops.length;
}

export function isSampleEquipmentCode(rawCode: unknown): boolean {
  const code = String(rawCode ?? '').trim().toUpperCase();
  return code.startsWith('8080-');
}

export async function deleteSampleEquipmentFromFirestore(): Promise<{
  deletedCount: number;
  keptCount: number;
}> {
  const path = `workspaces/${WORKSPACE_ID}/equipment`;
  const currentEmail = auth.currentUser?.email
    ? normalizeEmail(auth.currentUser.email)
    : '';
  if (currentEmail !== BOOTSTRAP_ADMIN_EMAIL) {
    handleFirestoreError(
      new Error(
        'Acción restringida: solo aninetorres351@gmail.com puede eliminar datos de ejemplo.'
      ),
      OperationType.DELETE,
      path
    );
  }

  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'equipment');
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let keptCount = 0;

  try {
    const snap = await getDocs(colRef);
    snap.docs.forEach((d) => {
      const data = d.data();
      const isSample =
        isSampleEquipmentCode(data.sicalCode) ||
        isSampleEquipmentCode(data.codigoSical);
      if (isSample) {
        ops.push((b) => b.delete(d.ref));
      } else {
        keptCount++;
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  if (ops.length > 0) {
    await commitInChunks(ops, path, OperationType.DELETE);
  }

  return {
    deletedCount: ops.length,
    keptCount,
  };
}

export async function batchImportEquipmentToFirestore(
  newItems: EquipmentItem[],
  mode: 'append' | 'replace',
  existingIds: string[],
  allowedEmails: string[],
  uid: string
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  if (mode === 'replace') {
    existingIds.forEach((id) => {
      const safeId = sanitizeDocId(id, 'eq');
      const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
      ops.push((b) => b.delete(ref));
    });
  }

  const effectiveUid = auth.currentUser?.uid || uid;

  newItems.forEach((item, idx) => {
    const safeId = sanitizeDocId(item.id || `imp-${Date.now()}-${idx}`, 'imp');
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
    const fields = buildEquipmentFields(item, allowedEmails);
    ops.push((b) =>
      b.set(ref, {
        ...fields,
        createdByUid: effectiveUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  await commitInChunks(
    ops,
    `workspaces/${WORKSPACE_ID}/equipment`,
    OperationType.WRITE
  );
}

export async function batchImportPersonnelToFirestore(
  members: PersonnelMember[],
  mode: 'append' | 'replace',
  existingIds: string[],
  allowedEmails: string[],
  uid: string
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  if (mode === 'replace') {
    existingIds.forEach((id) => {
      const safeId = sanitizeDocId(id, 'per');
      const ref = doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId);
      ops.push((b) => b.delete(ref));
    });
  }

  const effectiveUid = auth.currentUser?.uid || uid;

  members.forEach((member, idx) => {
    const safeId = sanitizeDocId(
      member.id || `per-imp-${Date.now()}-${idx}`,
      'per'
    );
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId);
    const fields = buildPersonnelFields(member, allowedEmails);
    ops.push((b) =>
      b.set(ref, {
        ...fields,
        createdByUid: effectiveUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  await commitInChunks(
    ops,
    `workspaces/${WORKSPACE_ID}/personnel`,
    OperationType.WRITE
  );
}

export async function clearWorkspaceDataInFirestore(
  target: 'equipment' | 'personnel' | 'all',
  equipmentIds: string[],
  personnelIds: string[]
): Promise<void> {
  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  if (target === 'equipment' || target === 'all') {
    equipmentIds.forEach((id) => {
      const safeId = sanitizeDocId(id, 'eq');
      ops.push((b) =>
        b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId))
      );
    });
  }

  if (target === 'personnel' || target === 'all') {
    personnelIds.forEach((id) => {
      const safeId = sanitizeDocId(id, 'per');
      ops.push((b) =>
        b.delete(doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId))
      );
    });
  }

  await commitInChunks(
    ops,
    `workspaces/${WORKSPACE_ID}`,
    OperationType.DELETE
  );
}

export async function clearAuditLogsInFirestore(
  knownLogIds: string[] = []
): Promise<void> {
  const path = `workspaces/${WORKSPACE_ID}/auditLogs`;
  const currentEmail = auth.currentUser?.email
    ? normalizeEmail(auth.currentUser.email)
    : '';
  if (currentEmail !== BOOTSTRAP_ADMIN_EMAIL) {
    handleFirestoreError(
      new Error(
        'Acción restringida: solo aninetorres351@gmail.com puede limpiar el historial de movimientos.'
      ),
      OperationType.DELETE,
      path
    );
  }

  const refsById = new Map<string, DocumentReference>();
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs');
  try {
    const snap = await getDocs(
      query(colRef, where('workspaceId', '==', WORKSPACE_ID))
    );
    snap.docs.forEach((d) => {
      refsById.set(d.id, d.ref);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  knownLogIds.forEach((id) => {
    const safeId = sanitizeDocId(id, 'log');
    if (!refsById.has(safeId)) {
      refsById.set(
        safeId,
        doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', safeId)
      );
    }
  });

  if (refsById.size === 0) return;

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  refsById.forEach((ref) => {
    ops.push((b) => b.delete(ref));
  });

  await commitInChunks(ops, path, OperationType.DELETE);
}

// ============================================================================
// Shared Real-Time Barcode Verification / Pistoleo Session (Firestore)
// ============================================================================

export function barcodeScanDocIdForEquipment(equipmentId: string): string {
  return sanitizeDocId(`scan-eq-${equipmentId}`, 'scan-eq');
}

export function barcodeScanDocIdForNotFound(rawCode: string): string {
  const compact = rawCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
  return sanitizeDocId(`scan-nf-${compact || 'unknown'}`, 'scan-nf');
}

function parseBarcodeScanDoc(
  id: string,
  data: Record<string, unknown>
): BarcodeScanRecord {
  const status = data.status === 'NOT_FOUND' ? 'NOT_FOUND' : 'FOUND';
  const rawEstado = String(data.estadoActual || '');
  const estadoActual: EstadoActual | '' =
    rawEstado === 'VIGENTE' ||
    rawEstado === 'POR CALIBRAR' ||
    rawEstado === 'VENCIDO'
      ? rawEstado
      : '';
  const seccion: EquipmentSection | undefined =
    data.seccion === 'PIPING'
      ? 'PIPING'
      : data.seccion === 'MASTER'
        ? 'MASTER'
        : undefined;
  const matchedBy =
    data.matchedBy === 'SERIE' || data.matchedBy === 'SICAL'
      ? data.matchedBy
      : undefined;

  return {
    id,
    scannedAtIso: String(data.scannedAtIso || ''),
    scannedCode: String(data.scannedCode || ''),
    status,
    ...(matchedBy ? { matchedBy } : {}),
    ...(typeof data.equipmentId === 'string' && data.equipmentId
      ? { equipmentId: data.equipmentId }
      : {}),
    ...(seccion ? { seccion } : {}),
    codigoSical: String(data.codigoSical || ''),
    serie: String(data.serie || ''),
    descripcion: String(data.descripcion || ''),
    marca: String(data.marca || ''),
    modelo: String(data.modelo || ''),
    ubicacionActual: String(data.ubicacionActual || ''),
    ubicacionAnterior: String(data.ubicacionAnterior || ''),
    ubicacionNueva: String(data.ubicacionNueva || ''),
    ...(typeof data.locationUpdated === 'boolean'
      ? { locationUpdated: data.locationUpdated }
      : {}),
    ...(typeof data.alreadyAtDestination === 'boolean'
      ? { alreadyAtDestination: data.alreadyAtDestination }
      : {}),
    ...(typeof data.releasedFromAssignment === 'boolean'
      ? { releasedFromAssignment: data.releasedFromAssignment }
      : {}),
    estadoActual,
    vencimientoCalibracion: String(data.vencimientoCalibracion || ''),
    responsable: String(data.responsable || ''),
    dniResponsable: String(data.dniResponsable || ''),
    ...(typeof data.previousResponsable === 'string' && data.previousResponsable
      ? { previousResponsable: data.previousResponsable }
      : {}),
    ...(typeof data.previousDni === 'string' && data.previousDni
      ? { previousDni: data.previousDni }
      : {}),
    ...(typeof data.matchCount === 'number'
      ? { matchCount: data.matchCount }
      : {}),
    ...(typeof data.scannedByEmail === 'string' && data.scannedByEmail
      ? { scannedByEmail: data.scannedByEmail }
      : {}),
    ...(typeof data.scannedByName === 'string' && data.scannedByName
      ? { scannedByName: data.scannedByName }
      : {}),
  };
}

export function subscribeToBarcodeScans(
  onUpdate: (records: BarcodeScanRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans`;
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'barcodeScans');
  const q = query(colRef, where('workspaceId', '==', WORKSPACE_ID));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) =>
        parseBarcodeScanDoc(d.id, d.data() as Record<string, unknown>)
      );
      list.sort((a, b) => b.scannedAtIso.localeCompare(a.scannedAtIso));
      onUpdate(list);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );
}

export async function getBarcodeScanByEquipmentId(
  equipmentId: string
): Promise<BarcodeScanRecord | null> {
  if (!equipmentId.trim()) return null;
  const docId = barcodeScanDocIdForEquipment(equipmentId);
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans/${docId}`;
  try {
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'barcodeScans', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return parseBarcodeScanDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveBarcodeScanToFirestore(
  record: BarcodeScanRecord,
  actor?: { uid?: string; email?: string | null; displayName?: string | null }
): Promise<{ created: boolean; existing?: BarcodeScanRecord }> {
  const docId =
    record.status === 'FOUND' && record.equipmentId
      ? barcodeScanDocIdForEquipment(record.equipmentId)
      : barcodeScanDocIdForNotFound(record.scannedCode);
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans/${docId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'barcodeScans', docId);

  const payload: Record<string, unknown> = {
    workspaceId: WORKSPACE_ID,
    scannedAtIso: clampUtf8(
      record.scannedAtIso || new Date().toISOString(),
      BLUEPRINT_MAX.timestampIso
    ),
    scannedCode: clampUtf8(
      record.scannedCode || 'SIN-CODIGO',
      BLUEPRINT_MAX.scannedCode
    ),
    status: record.status === 'NOT_FOUND' ? 'NOT_FOUND' : 'FOUND',
    codigoSical: clampUtf8(record.codigoSical, BLUEPRINT_MAX.codigoSical),
    serie: clampUtf8(record.serie, BLUEPRINT_MAX.serie),
    descripcion: clampUtf8(record.descripcion, BLUEPRINT_MAX.descripcion),
    marca: clampUtf8(record.marca, BLUEPRINT_MAX.marca),
    modelo: clampUtf8(record.modelo, BLUEPRINT_MAX.modelo),
    ubicacionActual: clampUtf8(
      record.ubicacionActual,
      BLUEPRINT_MAX.ubicacionActual
    ),
    ubicacionAnterior: clampUtf8(
      record.ubicacionAnterior,
      BLUEPRINT_MAX.ubicacionActual
    ),
    ubicacionNueva: clampUtf8(
      record.ubicacionNueva,
      BLUEPRINT_MAX.ubicacionActual
    ),
    estadoActual:
      record.estadoActual === 'VIGENTE' ||
      record.estadoActual === 'POR CALIBRAR' ||
      record.estadoActual === 'VENCIDO'
        ? record.estadoActual
        : '',
    vencimientoCalibracion: clampUtf8(
      record.vencimientoCalibracion,
      BLUEPRINT_MAX.fecha
    ),
    responsable: clampUtf8(record.responsable, BLUEPRINT_MAX.nombreApellido),
    dniResponsable: clampUtf8(record.dniResponsable, BLUEPRINT_MAX.dni),
    createdAt: serverTimestamp(),
  };

  if (record.matchedBy === 'SERIE' || record.matchedBy === 'SICAL') {
    payload.matchedBy = record.matchedBy;
  }
  if (record.equipmentId) {
    payload.equipmentId = clampUtf8(
      record.equipmentId,
      BLUEPRINT_MAX.equipmentId
    );
  }
  if (record.seccion === 'MASTER' || record.seccion === 'PIPING') {
    payload.seccion = record.seccion;
  }
  if (typeof record.locationUpdated === 'boolean') {
    payload.locationUpdated = record.locationUpdated;
  }
  if (typeof record.alreadyAtDestination === 'boolean') {
    payload.alreadyAtDestination = record.alreadyAtDestination;
  }
  if (typeof record.releasedFromAssignment === 'boolean') {
    payload.releasedFromAssignment = record.releasedFromAssignment;
  }
  if (record.previousResponsable) {
    payload.previousResponsable = clampUtf8(
      record.previousResponsable,
      BLUEPRINT_MAX.nombreApellido
    );
  }
  if (record.previousDni) {
    payload.previousDni = clampUtf8(record.previousDni, BLUEPRINT_MAX.dni);
  }
  if (typeof record.matchCount === 'number' && Number.isFinite(record.matchCount)) {
    payload.matchCount = Math.max(0, Math.round(record.matchCount));
  }
  if (actor?.uid) {
    payload.scannedByUid = clampUtf8(actor.uid, BLUEPRINT_MAX.equipmentId);
  }
  if (actor?.email) {
    payload.scannedByEmail = clampUtf8(
      normalizeEmail(actor.email),
      BLUEPRINT_MAX.email
    );
  }
  if (actor?.displayName) {
    payload.scannedByName = clampUtf8(
      actor.displayName,
      BLUEPRINT_MAX.displayName
    );
  }

  try {
    return await runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(ref);
      if (existingSnap.exists()) {
        return {
          created: false,
          existing: parseBarcodeScanDoc(
            existingSnap.id,
            existingSnap.data() as Record<string, unknown>
          ),
        };
      }
      tx.set(ref, payload);
      return { created: true };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBarcodeScanByEquipmentIdFromFirestore(
  equipmentId: string
): Promise<boolean> {
  if (!equipmentId.trim()) return false;
  const docId = barcodeScanDocIdForEquipment(equipmentId);
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans/${docId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'barcodeScans', docId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    await deleteDoc(ref);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteBarcodeScanByIdFromFirestore(
  scanId: string
): Promise<void> {
  if (!scanId.trim()) return;
  const safeId = sanitizeDocId(scanId, 'scan');
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans/${safeId}`;
  const ref = doc(db, 'workspaces', WORKSPACE_ID, 'barcodeScans', safeId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearBarcodeScansInFirestore(
  knownIds: string[] = []
): Promise<void> {
  const path = `workspaces/${WORKSPACE_ID}/barcodeScans`;
  const refsById = new Map<string, DocumentReference>();
  const colRef = collection(db, 'workspaces', WORKSPACE_ID, 'barcodeScans');
  try {
    const snap = await getDocs(
      query(colRef, where('workspaceId', '==', WORKSPACE_ID))
    );
    snap.docs.forEach((d) => {
      refsById.set(d.id, d.ref);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }

  knownIds.forEach((id) => {
    const safeId = sanitizeDocId(id, 'scan');
    if (!refsById.has(safeId)) {
      refsById.set(
        safeId,
        doc(db, 'workspaces', WORKSPACE_ID, 'barcodeScans', safeId)
      );
    }
  });

  if (refsById.size === 0) return;

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  refsById.forEach((ref) => {
    ops.push((b) => b.delete(ref));
  });

  await commitInChunks(ops, path, OperationType.DELETE);
}

async function syncAllowedEmailsAcrossWorkspace(
  nextAllowedEmails: string[],
  nextEditorEmails: string[],
  equipmentIds: string[],
  personnelIds: string[],
  auditLogIds: string[],
  certificateRefs: Array<{ equipoId: string; certId: string }> = []
): Promise<void> {
  const cleanAllowed = ensureAllowedEmailsList(nextAllowedEmails);
  const cleanEditors = ensureAllowedEmailsList(nextEditorEmails);

  try {
    await updateDoc(doc(db, 'workspaces', WORKSPACE_ID), {
      allowedEmails: cleanAllowed,
      editorEmails: cleanEditors,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `workspaces/${WORKSPACE_ID}`
    );
  }

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  equipmentIds.forEach((id) => {
    const safeId = sanitizeDocId(id, 'eq');
    ops.push((b) =>
      b.update(doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId), {
        allowedEmails: cleanAllowed,
        updatedAt: serverTimestamp(),
      })
    );
  });
  personnelIds.forEach((id) => {
    const safeId = sanitizeDocId(id, 'per');
    ops.push((b) =>
      b.update(doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId), {
        allowedEmails: cleanAllowed,
        updatedAt: serverTimestamp(),
      })
    );
  });
  auditLogIds.forEach((id) => {
    const safeId = sanitizeDocId(id, 'log');
    ops.push((b) =>
      b.update(doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', safeId), {
        allowedEmails: cleanAllowed,
      })
    );
  });
  const existingCertDocs = await Promise.all(
    certificateRefs
      .filter(({ certId }) => certId && !certId.startsWith('legacy-'))
      .map(async ({ equipoId, certId }) => {
        const safeEquipoId = sanitizeDocId(equipoId, 'eq');
        const safeCertId = sanitizeDocId(certId, 'cert');
        const certRef = doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeEquipoId,
          'certificates',
          safeCertId
        );
        try {
          const snap = await getDoc(certRef);
          return snap.exists() ? certRef : null;
        } catch {
          return null;
        }
      })
  );

  existingCertDocs.forEach((certRef) => {
    if (!certRef) return;
    ops.push((b) =>
      b.update(certRef, {
        allowedEmails: cleanAllowed,
        updatedAt: serverTimestamp(),
      })
    );
  });

  if (ops.length > 0) {
    await commitInChunks(
      ops,
      `workspaces/${WORKSPACE_ID}`,
      OperationType.UPDATE
    );
  }
}

export async function addOrUpdateAuthorizedMember(params: {
  email: string;
  displayName: string;
  role: 'EDITOR' | 'VIEWER';
  canViewHistory?: boolean;
  adminUid: string;
  currentWorkspace: WorkspaceDoc;
  equipmentIds: string[];
  personnelIds: string[];
  auditLogIds?: string[];
  certificateRefs?: Array<{ equipoId: string; certId: string }>;
  requestUidToApprove?: string;
}): Promise<void> {
  const emailLower = normalizeEmail(params.email);
  if (!emailLower || emailLower === BOOTSTRAP_ADMIN_EMAIL) return;

  const authPath = `authorizedUsers/${emailLower}`;
  const authRef = doc(db, 'authorizedUsers', emailLower);

  try {
    const existing = await getDoc(authRef);
    const cleanName = clampStr(
      params.displayName || emailLower,
      BLUEPRINT_MAX.displayName
    );
    const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
    if (!existing.exists()) {
      await setDoc(authRef, {
        email: emailLower,
        displayName: cleanName,
        role: params.role,
        canViewHistory: params.canViewHistory === true,
        addedByUid: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = existing.data() as Partial<AuthorizedMemberDoc> & {
        createdAt?: unknown;
      };
      const nextCanViewHistory =
        typeof params.canViewHistory === 'boolean'
          ? params.canViewHistory
          : existingData.canViewHistory === true;
      const updatePayload: Record<string, unknown> = {
        displayName: cleanName,
        role: params.role,
        canViewHistory: nextCanViewHistory,
        updatedAt: serverTimestamp(),
      };
      if (
        typeof existingData.addedByUid !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(existingData.addedByUid)
      ) {
        updatePayload.addedByUid = effectiveAdminUid;
      }
      if (!hasValidFirestoreTimestamp(existingData.createdAt)) {
        updatePayload.createdAt = serverTimestamp();
      }
      await updateDoc(authRef, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, authPath);
  }

  const nextAllowed = ensureAllowedEmailsList([
    ...params.currentWorkspace.allowedEmails,
    emailLower,
  ]);
  const editorsSet = new Set(
    ensureAllowedEmailsList(params.currentWorkspace.editorEmails)
  );
  if (params.role === 'EDITOR') {
    editorsSet.add(emailLower);
  } else {
    editorsSet.delete(emailLower);
    editorsSet.add(BOOTSTRAP_ADMIN_EMAIL);
  }

  await syncAllowedEmailsAcrossWorkspace(
    nextAllowed,
    Array.from(editorsSet),
    params.equipmentIds,
    params.personnelIds,
    params.auditLogIds || [],
    params.certificateRefs || []
  );

  if (params.requestUidToApprove) {
    const reqPath = `accessRequests/${params.requestUidToApprove}`;
    try {
      await updateDoc(doc(db, 'accessRequests', params.requestUidToApprove), {
        status: 'APPROVED',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, reqPath);
    }
  }
}

export async function updateMemberHistoryPermission(
  email: string,
  canViewHistory: boolean,
  adminUid: string
): Promise<void> {
  const emailLower = normalizeEmail(email);
  if (!emailLower || emailLower === BOOTSTRAP_ADMIN_EMAIL) return;

  const authPath = `authorizedUsers/${emailLower}`;
  const authRef = doc(db, 'authorizedUsers', emailLower);
  const effectiveAdminUid = auth.currentUser?.uid || adminUid;

  try {
    const existing = await getDoc(authRef);
    if (!existing.exists()) {
      throw new Error(`No existe el registro autorizado para ${emailLower}.`);
    }
    const existingData = existing.data() as Partial<AuthorizedMemberDoc> & {
      createdAt?: unknown;
    };
    const updatePayload: Record<string, unknown> = {
      canViewHistory: Boolean(canViewHistory),
      updatedAt: serverTimestamp(),
    };
    if (
      typeof existingData.addedByUid !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(existingData.addedByUid)
    ) {
      updatePayload.addedByUid = effectiveAdminUid;
    }
    if (!hasValidFirestoreTimestamp(existingData.createdAt)) {
      updatePayload.createdAt = serverTimestamp();
    }
    await updateDoc(authRef, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, authPath);
  }
}

export async function removeAuthorizedMember(params: {
  email: string;
  currentWorkspace: WorkspaceDoc;
  equipmentIds: string[];
  personnelIds: string[];
  auditLogIds?: string[];
  certificateRefs?: Array<{ equipoId: string; certId: string }>;
}): Promise<void> {
  const emailLower = normalizeEmail(params.email);
  if (!emailLower || emailLower === BOOTSTRAP_ADMIN_EMAIL) return;

  const authPath = `authorizedUsers/${emailLower}`;
  try {
    await deleteDoc(doc(db, 'authorizedUsers', emailLower));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, authPath);
  }

  const nextAllowed = params.currentWorkspace.allowedEmails.filter(
    (e) => normalizeEmail(e) !== emailLower
  );
  const nextEditors = params.currentWorkspace.editorEmails.filter(
    (e) => normalizeEmail(e) !== emailLower
  );

  await syncAllowedEmailsAcrossWorkspace(
    nextAllowed,
    nextEditors,
    params.equipmentIds,
    params.personnelIds,
    params.auditLogIds || [],
    params.certificateRefs || []
  );
}

export async function rejectAccessRequest(uid: string): Promise<void> {
  const path = `accessRequests/${uid}`;
  try {
    await updateDoc(doc(db, 'accessRequests', uid), {
      status: 'REJECTED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
