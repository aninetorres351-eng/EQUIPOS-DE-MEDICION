import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AuditAction,
  AuditLogEntry,
  EquipmentCertificate,
  EquipmentItem,
  FrecuenciaCalibracion,
  EstadoActual,
  PersonnelMember,
} from '../types/equipment';
import {
  deleteCertificateFromFirestore,
  fetchCertificateBase64FromFirestore,
  saveCertificateBase64ToFirestore,
} from './certificateStorage';
import { dniMatches } from './equipmentHelpers';
import {
  AuthorizedMemberDoc,
  BLUEPRINT_MAX,
  BOOTSTRAP_ADMIN_EMAIL,
  buildEquipmentFields,
  buildPersonnelFields,
  clampUtf8,
  MAX_WORKSPACE_MEMBERS,
  sanitizeDocId,
  WORKSPACE_ID,
  WorkspaceDoc,
} from './firestoreService';

export interface BackupCertificateRecord {
  equipmentId: string;
  certId: string;
  fileName: string;
  calibrationDate: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy?: string;
  base64Data: string;
}

export interface SystemBackupPayload {
  schemaVersion: 1;
  appName: string;
  workspaceId: string;
  exportedAt: string;
  exportedBy: string;
  workspace: WorkspaceDoc | null;
  equipment: EquipmentItem[];
  certificates: BackupCertificateRecord[];
  personnel: PersonnelMember[];
  auditLogs: AuditLogEntry[];
  authorizedUsers: AuthorizedMemberDoc[];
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

function assertBootstrapAdmin(): string {
  const email = auth.currentUser?.email?.trim().toLowerCase() || '';
  if (!auth.currentUser || email !== BOOTSTRAP_ADMIN_EMAIL) {
    throw new Error(
      'Acceso restringido: solo la administradora aninetorres351@gmail.com puede exportar o restaurar copias de seguridad.'
    );
  }
  return auth.currentUser.uid;
}

function normalizeEmailList(emails: string[]): string[] {
  const set = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
  emails.forEach((e) => {
    const clean = String(e || '')
      .trim()
      .toLowerCase()
      .slice(0, BLUEPRINT_MAX.email);
    if (clean) set.add(clean);
  });
  return Array.from(set).slice(0, MAX_WORKSPACE_MEMBERS);
}

function toValidFreq(val: unknown): FrecuenciaCalibracion {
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

function toValidEstado(val: unknown): EstadoActual {
  const s = String(val || '').toUpperCase();
  if (s === 'VIGENTE' || s === 'POR CALIBRAR' || s === 'VENCIDO') {
    return s;
  }
  return 'POR CALIBRAR';
}

function mapDocToEquipment(id: string, data: Record<string, unknown>): EquipmentItem {
  const rawHist = Array.isArray(data.certificadosHistorial)
    ? (data.certificadosHistorial as EquipmentCertificate[])
    : [];
  return {
    id,
    indice: Number(data.indice) || 1,
    codigoSical: String(data.codigoSical || ''),
    descripcion: String(data.descripcion || ''),
    tipo: String(data.tipo || 'BIENES'),
    unidad: String(data.unidad || 'UND'),
    cantidad: Number(data.cantidad ?? 1),
    serie: String(data.serie || ''),
    marca: String(data.marca || ''),
    modelo: String(data.modelo || ''),
    frecuenciaCalibracion: toValidFreq(data.frecuenciaCalibracion),
    fechaCalibracion: String(data.fechaCalibracion || ''),
    vencimientoCalibracion: String(data.vencimientoCalibracion || ''),
    estadoActual: toValidEstado(data.estadoActual),
    estadoActual2: String(data.estadoActual2 || ''),
    certificado: String(data.certificado || ''),
    grEnvio: String(data.grEnvio || ''),
    fechaEnvio: String(data.fechaEnvio || ''),
    grRecepcion: String(data.grRecepcion || ''),
    fechaRecepcion: String(data.fechaRecepcion || ''),
    ubicacionActual: String(data.ubicacionActual || 'ALM MALV'),
    dni: String(data.dni || ''),
    nombreApellido: String(data.nombreApellido || ''),
    cargo: String(data.cargo || ''),
    area: String(data.area || ''),
    fechaAsignacion: String(data.fechaAsignacion || ''),
    contenedor: String(data.contenedor || ''),
    estante: String(data.estante || ''),
    letra: String(data.letra || ''),
    columna: String(data.columna || ''),
    certificadoPdfUrl: String(
      rawHist[0]?.url || data.certificadoPdfUrl || ''
    ),
    certificadoPdfNombre: String(
      rawHist[0]?.fileName || data.certificadoPdfNombre || ''
    ),
    certificadoPdfFecha: String(
      rawHist[0]?.calibrationDate || data.certificadoPdfFecha || ''
    ),
    certificadosHistorial: rawHist,
  };
}

export async function exportFullSystemBackup(
  onProgress?: (msg: string) => void
): Promise<{
  filename: string;
  equipmentCount: number;
  certCount: number;
  personnelCount: number;
  auditCount: number;
  userCount: number;
}> {
  assertBootstrapAdmin();

  onProgress?.('Leyendo configuración del espacio de trabajo...');
  const wsSnap = await getDoc(doc(db, 'workspaces', WORKSPACE_ID));
  const wsRaw = wsSnap.exists() ? (wsSnap.data() as WorkspaceDoc) : null;
  const workspace: WorkspaceDoc | null = wsRaw
    ? {
        name: String(wsRaw.name || 'Control de Equipos SEPCON'),
        ownerUid: String(wsRaw.ownerUid || ''),
        ownerEmail: String(wsRaw.ownerEmail || BOOTSTRAP_ADMIN_EMAIL),
        allowedEmails: normalizeEmailList(wsRaw.allowedEmails || []),
        editorEmails: normalizeEmailList(wsRaw.editorEmails || []),
      }
    : null;

  onProgress?.('Descargando inventario de equipos...');
  const eqSnap = await getDocs(
    query(
      collection(db, 'workspaces', WORKSPACE_ID, 'equipment'),
      where('workspaceId', '==', WORKSPACE_ID)
    )
  );
  const equipment: EquipmentItem[] = eqSnap.docs
    .map((d) => mapDocToEquipment(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => a.indice - b.indice);

  onProgress?.('Descargando certificados PDF almacenados...');
  const certificates: BackupCertificateRecord[] = [];
  const CERT_FETCH_BATCH = 5;
  for (let i = 0; i < equipment.length; i += CERT_FETCH_BATCH) {
    const slice = equipment.slice(i, i + CERT_FETCH_BATCH);
    onProgress?.(
      `Descargando certificados PDF (${Math.min(i + CERT_FETCH_BATCH, equipment.length)}/${equipment.length} equipos)...`
    );
    await Promise.all(
      slice.map(async (eq) => {
        const certsSnap = await getDocs(
          collection(
            db,
            'workspaces',
            WORKSPACE_ID,
            'equipment',
            eq.id,
            'certificates'
          )
        );
        for (const cDoc of certsSnap.docs) {
          const cData = cDoc.data();
          const basePart = String(cData.pdfBase64 || '');
          const chunkCount = Number(cData.chunkCount || 1);
          let fullBase64 = basePart;
          if (chunkCount > 1) {
            try {
              fullBase64 = await fetchCertificateBase64FromFirestore(
                eq.id,
                cDoc.id
              );
            } catch {
              fullBase64 = basePart;
            }
          }
          if (!fullBase64) continue;
          certificates.push({
            equipmentId: eq.id,
            certId: cDoc.id,
            fileName: String(cData.fileName || 'certificado.pdf'),
            calibrationDate: String(cData.calibrationDate || ''),
            sizeBytes: Number(cData.sizeBytes || 0),
            uploadedAt: String(cData.uploadedAt || ''),
            uploadedBy: cData.uploadedBy ? String(cData.uploadedBy) : '',
            base64Data: fullBase64,
          });
        }
      })
    );
  }

  onProgress?.('Descargando base de personal...');
  const perSnap = await getDocs(
    query(
      collection(db, 'workspaces', WORKSPACE_ID, 'personnel'),
      where('workspaceId', '==', WORKSPACE_ID)
    )
  );
  const personnel: PersonnelMember[] = perSnap.docs.map((d) => {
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

  onProgress?.('Descargando historial de movimientos...');
  const logSnap = await getDocs(
    query(
      collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs'),
      where('workspaceId', '==', WORKSPACE_ID)
    )
  );
  const auditLogs: AuditLogEntry[] = logSnap.docs
    .map((d) => {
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
    })
    .sort((a, b) => b.timestampIso.localeCompare(a.timestampIso));

  onProgress?.('Descargando usuarios autorizados...');
  const usersSnap = await getDocs(collection(db, 'authorizedUsers'));
  const authorizedUsers: AuthorizedMemberDoc[] = usersSnap.docs.map((d) => {
    const data = d.data();
    return {
      email: String(data.email || d.id).toLowerCase(),
      displayName: String(data.displayName || ''),
      role: data.role === 'EDITOR' ? 'EDITOR' : 'VIEWER',
      canViewHistory: data.canViewHistory === true,
      addedByUid: String(data.addedByUid || ''),
    };
  });

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const filename = `RESPALDO_SEPCON_EQUIPOS_${dateStr}.json`;

  const payload: SystemBackupPayload = {
    schemaVersion: 1,
    appName: 'Control de Equipos y Calibración SEPCON',
    workspaceId: WORKSPACE_ID,
    exportedAt: now.toISOString(),
    exportedBy: BOOTSTRAP_ADMIN_EMAIL,
    workspace,
    equipment,
    certificates,
    personnel,
    auditLogs,
    authorizedUsers,
  };

  const jsonBlob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(jsonBlob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return {
    filename,
    equipmentCount: equipment.length,
    certCount: certificates.length,
    personnelCount: personnel.length,
    auditCount: auditLogs.length,
    userCount: authorizedUsers.length,
  };
}

export async function parseBackupJsonFile(
  file: File
): Promise<SystemBackupPayload> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('El archivo seleccionado no es un JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Estructura de respaldo inválida.');
  }
  const obj = parsed as Partial<SystemBackupPayload>;
  if (
    !Array.isArray(obj.equipment) ||
    !Array.isArray(obj.personnel) ||
    !Array.isArray(obj.auditLogs)
  ) {
    throw new Error(
      'El archivo JSON no contiene las colecciones requeridas (equipment, personnel, auditLogs).'
    );
  }

  return {
    schemaVersion: 1,
    appName: String(obj.appName || 'Control de Equipos SEPCON'),
    workspaceId: String(obj.workspaceId || WORKSPACE_ID),
    exportedAt: String(obj.exportedAt || ''),
    exportedBy: String(obj.exportedBy || ''),
    workspace: obj.workspace || null,
    equipment: obj.equipment,
    certificates: Array.isArray(obj.certificates) ? obj.certificates : [],
    personnel: obj.personnel,
    auditLogs: obj.auditLogs,
    authorizedUsers: Array.isArray(obj.authorizedUsers)
      ? obj.authorizedUsers
      : [],
  };
}

async function commitBatchedOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  path: string,
  opType: OperationType
): Promise<void> {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((fn) => fn(batch));
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, opType, path);
    }
  }
}

export async function restoreFullSystemBackup(params: {
  backup: SystemBackupPayload;
  mode: 'replace' | 'merge';
  onProgress?: (msg: string) => void;
}): Promise<{
  equipmentCount: number;
  certCount: number;
  personnelCount: number;
  auditCount: number;
  userCount: number;
}> {
  const adminUid = assertBootstrapAdmin();
  const { backup, mode, onProgress } = params;

  onProgress?.('Preparando miembros y permisos del espacio de trabajo...');
  const wsRef = doc(db, 'workspaces', WORKSPACE_ID);
  const currentWsSnap = await getDoc(wsRef);
  const currentWsData = currentWsSnap.exists()
    ? (currentWsSnap.data() as WorkspaceDoc)
    : null;

  const backupAllowed = backup.workspace?.allowedEmails || [];
  const backupEditors = backup.workspace?.editorEmails || [];
  const authUserEmails = backup.authorizedUsers.map((u) => u.email);
  const authEditorEmails = backup.authorizedUsers
    .filter((u) => u.role === 'EDITOR')
    .map((u) => u.email);

  const nextAllowedEmails = normalizeEmailList(
    mode === 'replace'
      ? [...backupAllowed, ...authUserEmails]
      : [
          ...(currentWsData?.allowedEmails || []),
          ...backupAllowed,
          ...authUserEmails,
        ]
  );
  const nextEditorEmails = normalizeEmailList(
    mode === 'replace'
      ? [...backupEditors, ...authEditorEmails]
      : [
          ...(currentWsData?.editorEmails || []),
          ...backupEditors,
          ...authEditorEmails,
        ]
  );

  // If replace mode, clear current data cleanly first
  if (mode === 'replace') {
    onProgress?.('Eliminando registros actuales antes de restaurar...');
    const [curEqSnap, curPerSnap, curLogSnap, curUsersSnap] = await Promise.all([
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'equipment')),
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'personnel')),
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs')),
      getDocs(collection(db, 'authorizedUsers')),
    ]);

    // Delete certificates subcollections + equipment docs
    for (const eqDoc of curEqSnap.docs) {
      const certsSnap = await getDocs(
        collection(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          eqDoc.id,
          'certificates'
        )
      );
      for (const cDoc of certsSnap.docs) {
        await deleteCertificateFromFirestore(eqDoc.id, cDoc.id).catch(() => {});
      }
    }

    const deleteOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    curEqSnap.docs.forEach((d) => deleteOps.push((b) => b.delete(d.ref)));
    curPerSnap.docs.forEach((d) => deleteOps.push((b) => b.delete(d.ref)));
    curLogSnap.docs.forEach((d) => deleteOps.push((b) => b.delete(d.ref)));
    if (deleteOps.length > 0) {
      await commitBatchedOps(
        deleteOps,
        `workspaces/${WORKSPACE_ID}`,
        OperationType.DELETE
      );
    }

    for (const uDoc of curUsersSnap.docs) {
      if (uDoc.id.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL) {
        await deleteDoc(uDoc.ref).catch(() => {});
      }
    }
  }

  // Update workspace doc
  await updateDoc(wsRef, {
    allowedEmails: nextAllowedEmails,
    editorEmails: nextEditorEmails,
    updatedAt: serverTimestamp(),
  });

  // Restore authorized users
  onProgress?.('Restaurando usuarios autorizados...');
  let restoredUsers = 0;
  const existingUserIds = new Set<string>();
  if (mode === 'merge') {
    const existingUsersSnap = await getDocs(collection(db, 'authorizedUsers'));
    existingUsersSnap.docs.forEach((d) => existingUserIds.add(d.id.toLowerCase()));
  }

  for (const member of backup.authorizedUsers) {
    const emailLower = String(member.email || '')
      .trim()
      .toLowerCase()
      .slice(0, BLUEPRINT_MAX.email);
    if (
      !emailLower ||
      emailLower === BOOTSTRAP_ADMIN_EMAIL ||
      !/^[a-zA-Z0-9_.+\-@]+$/.test(emailLower)
    ) {
      continue;
    }
    if (mode === 'merge' && existingUserIds.has(emailLower)) {
      continue;
    }
    const cleanName =
      clampUtf8(member.displayName || emailLower, BLUEPRINT_MAX.displayName) ||
      emailLower;
    const ref = doc(db, 'authorizedUsers', emailLower);
    await setDoc(ref, {
      email: emailLower,
      displayName: cleanName,
      role: member.role === 'EDITOR' ? 'EDITOR' : 'VIEWER',
      canViewHistory: member.canViewHistory === true,
      addedByUid: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    restoredUsers++;
  }

  // Gather existing state for merge mode
  const existingEqById = new Map<string, EquipmentItem>();
  const existingPerIds = new Set<string>();
  const existingPerList: PersonnelMember[] = [];
  const existingLogIds = new Set<string>();

  if (mode === 'merge') {
    const [curEqSnap, curPerSnap, curLogSnap] = await Promise.all([
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'equipment')),
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'personnel')),
      getDocs(collection(db, 'workspaces', WORKSPACE_ID, 'auditLogs')),
    ]);
    curEqSnap.docs.forEach((d) =>
      existingEqById.set(
        d.id,
        mapDocToEquipment(d.id, d.data() as Record<string, unknown>)
      )
    );
    curPerSnap.docs.forEach((d) => {
      existingPerIds.add(d.id);
      const data = d.data();
      existingPerList.push({
        id: d.id,
        dni: String(data.dni || ''),
        nombreApellido: String(data.nombreApellido || ''),
        cargo: String(data.cargo || ''),
        area: String(data.area || ''),
        estado: data.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO',
      });
    });
    curLogSnap.docs.forEach((d) => existingLogIds.add(d.id));
  }

  // Restore equipment
  onProgress?.(`Restaurando equipos (${backup.equipment.length})...`);
  const eqOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let restoredEquipment = 0;

  for (const eq of backup.equipment) {
    const safeId = sanitizeDocId(eq.id, 'eq');
    if (mode === 'merge' && existingEqById.has(safeId)) {
      const currentEq = existingEqById.get(safeId)!;
      const currentHist = currentEq.certificadosHistorial || [];
      const currentCertIds = new Set(currentHist.map((c) => c.id));
      const additions = (eq.certificadosHistorial || []).filter(
        (c) => c.id && !currentCertIds.has(c.id)
      );
      if (additions.length > 0) {
        const mergedHist = [...currentHist, ...additions].slice(0, 50);
        const mergedItem: EquipmentItem = {
          ...currentEq,
          certificadoPdfUrl:
            currentEq.certificadoPdfUrl || mergedHist[0]?.url || '',
          certificadoPdfNombre:
            currentEq.certificadoPdfNombre || mergedHist[0]?.fileName || '',
          certificadoPdfFecha:
            currentEq.certificadoPdfFecha ||
            mergedHist[0]?.calibrationDate ||
            '',
          certificadosHistorial: mergedHist,
        };
        const fields = buildEquipmentFields(mergedItem, nextAllowedEmails);
        const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
        eqOps.push((b) =>
          b.set(ref, {
            ...fields,
            createdByUid: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
      continue;
    }

    const normalizedEq: EquipmentItem = { ...eq, id: safeId };
    const fields = buildEquipmentFields(normalizedEq, nextAllowedEmails);
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'equipment', safeId);
    eqOps.push((b) =>
      b.set(ref, {
        ...fields,
        createdByUid: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    restoredEquipment++;
  }

  if (eqOps.length > 0) {
    await commitBatchedOps(
      eqOps,
      `workspaces/${WORKSPACE_ID}/equipment`,
      OperationType.WRITE
    );
  }

  // Restore certificates PDF binary Base64
  let restoredCerts = 0;
  for (let i = 0; i < backup.certificates.length; i++) {
    const cert = backup.certificates[i];
    onProgress?.(
      `Restaurando certificados PDF (${i + 1}/${backup.certificates.length})...`
    );
    const safeEqId = sanitizeDocId(cert.equipmentId, 'eq');
    const safeCertId = sanitizeDocId(cert.certId, 'cert');

    if (mode === 'merge') {
      const existingCertSnap = await getDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeEqId,
          'certificates',
          safeCertId
        )
      );
      if (existingCertSnap.exists()) continue;
    }

    if (!cert.base64Data) continue;

    await saveCertificateBase64ToFirestore({
      equipmentId: safeEqId,
      certId: safeCertId,
      fileName: cert.fileName || 'certificado.pdf',
      base64Data: cert.base64Data,
      sizeBytes: cert.sizeBytes || 0,
      calibrationDate: cert.calibrationDate || '',
      uploadedBy: cert.uploadedBy || '',
      allowedEmails: nextAllowedEmails,
      uid: adminUid,
    });
    restoredCerts++;
  }

  // Restore personnel
  onProgress?.(`Restaurando base de personal (${backup.personnel.length})...`);
  const perOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let restoredPersonnel = 0;

  for (const person of backup.personnel) {
    const safeId = sanitizeDocId(person.id, 'per');
    if (mode === 'merge') {
      if (existingPerIds.has(safeId)) continue;
      if (
        person.dni.trim() &&
        existingPerList.some((p) => dniMatches(p.dni, person.dni))
      ) {
        continue;
      }
    }
    const fields = buildPersonnelFields(person, nextAllowedEmails);
    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'personnel', safeId);
    perOps.push((b) =>
      b.set(ref, {
        ...fields,
        createdByUid: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    restoredPersonnel++;
  }

  if (perOps.length > 0) {
    await commitBatchedOps(
      perOps,
      `workspaces/${WORKSPACE_ID}/personnel`,
      OperationType.WRITE
    );
  }

  // Restore audit logs
  onProgress?.(
    `Restaurando historial de movimientos (${backup.auditLogs.length})...`
  );
  const logOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  let restoredLogs = 0;

  for (const log of backup.auditLogs) {
    const safeId = sanitizeDocId(log.id, 'log');
    if (mode === 'merge' && existingLogIds.has(safeId)) {
      continue;
    }
    const rawActorUid = String(log.actorUid || '').trim();
    const safeActorUid = /^[a-zA-Z0-9_-]{1,128}$/.test(rawActorUid)
      ? rawActorUid
      : adminUid;
    const cleanAction: AuditAction = VALID_AUDIT_ACTIONS.includes(log.action)
      ? log.action
      : 'EDICION';

    const ref = doc(db, 'workspaces', WORKSPACE_ID, 'auditLogs', safeId);
    logOps.push((b) =>
      b.set(ref, {
        workspaceId: WORKSPACE_ID,
        allowedEmails: nextAllowedEmails,
        actorUid: safeActorUid,
        actorEmail:
          clampUtf8(
            String(log.actorEmail || BOOTSTRAP_ADMIN_EMAIL).toLowerCase(),
            BLUEPRINT_MAX.email
          ) || BOOTSTRAP_ADMIN_EMAIL,
        actorName:
          clampUtf8(log.actorName || 'Usuario', BLUEPRINT_MAX.displayName) ||
          'Usuario',
        action: cleanAction,
        equipmentId: clampUtf8(log.equipmentId || '', BLUEPRINT_MAX.equipmentId),
        codigoSical: clampUtf8(
          log.codigoSical || 'SIN CÓDIGO',
          BLUEPRINT_MAX.codigoSical
        ),
        equipmentDescription: clampUtf8(
          log.equipmentDescription || '',
          BLUEPRINT_MAX.descripcion
        ),
        equipmentSerie: clampUtf8(log.equipmentSerie || '', BLUEPRINT_MAX.serie),
        custodianName: clampUtf8(
          log.custodianName || '',
          BLUEPRINT_MAX.nombreApellido
        ),
        custodianDni: clampUtf8(log.custodianDni || '', BLUEPRINT_MAX.dni),
        details:
          clampUtf8(log.details || 'Movimiento restaurado', BLUEPRINT_MAX.auditDetails) ||
          'Movimiento restaurado',
        timestampIso:
          clampUtf8(
            log.timestampIso || new Date().toISOString(),
            BLUEPRINT_MAX.timestampIso
          ) || new Date().toISOString().slice(0, BLUEPRINT_MAX.timestampIso),
        createdAt: serverTimestamp(),
      })
    );
    restoredLogs++;
  }

  if (logOps.length > 0) {
    await commitBatchedOps(
      logOps,
      `workspaces/${WORKSPACE_ID}/auditLogs`,
      OperationType.WRITE
    );
  }

  return {
    equipmentCount: restoredEquipment,
    certCount: restoredCerts,
    personnelCount: restoredPersonnel,
    auditCount: restoredLogs,
    userCount: restoredUsers,
  };
}
