import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  CERTIFICATES_BUCKET,
  supabase,
  SUPABASE_URL,
} from '../lib/supabase';
import { EquipmentCertificate } from '../types/equipment';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  clampUtf8,
  sanitizeDocId,
  WORKSPACE_ID,
} from './firestoreService';

// Legacy Firestore Base64 binary PDF limit (kept for backward compatibility)
export const MAX_PDF_BYTES = 900 * 1024;
// Supabase Storage public bucket PDF limit (50 MB)
export const MAX_SUPABASE_PDF_BYTES = 50 * 1024 * 1024;
// Safe Base64 chunk size per Firestore document (well below Firestore's 1 MiB document limit)
const CHUNK_SIZE_CHARS = 700_000;

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractDetailedErrorMessage(
  err: unknown,
  fallback = 'Error inesperado durante la operación.'
): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    if (!trimmed) return fallback;
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: string;
        message?: string;
        path?: string;
        operationType?: string;
      };
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        const pathInfo = parsed.path
          ? ` [${parsed.operationType ? `${parsed.operationType} ` : ''}${parsed.path}]`
          : '';
        return `${parsed.error.trim()}${pathInfo}`;
      }
      if (parsed && typeof parsed.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Plain text error string
    }
    return trimmed;
  }

  if (err instanceof Error) {
    const baseMsg = extractDetailedErrorMessage(err.message, '');
    const extraObj = err as Error & {
      statusCode?: string | number;
      status?: string | number;
      error?: string;
      details?: string;
      originalError?: unknown;
    };
    const parts = [baseMsg || err.message || fallback];
    if (
      extraObj.error &&
      typeof extraObj.error === 'string' &&
      !parts[0].includes(extraObj.error)
    ) {
      parts.push(`(${extraObj.error})`);
    }
    const code = extraObj.statusCode ?? extraObj.status;
    if (code !== undefined && code !== null && String(code).trim() !== '') {
      parts.push(`[HTTP ${String(code)}]`);
    }
    if (extraObj.details && typeof extraObj.details === 'string') {
      parts.push(extraObj.details);
    }
    if (extraObj.originalError instanceof Error && extraObj.originalError.message && !parts[0].includes(extraObj.originalError.message)) {
      parts.push(extraObj.originalError.message);
    }
    const joined = parts.filter(Boolean).join(' ');
    if (joined.toLowerCase().includes('failed to fetch')) {
      return `${joined} — No se pudo conectar con Supabase Storage (${SUPABASE_URL}). Verifica que el proyecto Supabase esté activo (no pausado), que la URL/clave anon correspondan al mismo proyecto y que no haya bloqueo de red o CORS.`;
    }
    return joined;
  }

  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const rawMsg =
      typeof obj.message === 'string'
        ? obj.message.trim()
        : typeof obj.error_description === 'string'
          ? obj.error_description.trim()
          : typeof obj.error === 'string'
            ? obj.error.trim()
            : '';
    const status = obj.statusCode ?? obj.status;
    const errorTag =
      typeof obj.error === 'string' && obj.error.trim() !== rawMsg
        ? obj.error.trim()
        : '';
    if (rawMsg) {
      return [
        rawMsg,
        errorTag ? `(${errorTag})` : '',
        status !== undefined && status !== null ? `[HTTP ${String(status)}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
    }
    try {
      return JSON.stringify(obj);
    } catch {
      return fallback;
    }
  }

  return fallback;
}

function sanitizeStorageFileSlug(fileName: string): string {
  const withoutExt = fileName.replace(/\.pdf$/i, '');
  const ascii = withoutExt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return `${ascii || 'certificado'}.pdf`;
}

export function isSupabaseStorageUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  const publicPrefix = `/storage/v1/object/public/${CERTIFICATES_BUCKET}/`;
  return (
    trimmed.includes(publicPrefix) ||
    (trimmed.startsWith(SUPABASE_URL) && trimmed.includes(CERTIFICATES_BUCKET))
  );
}

export function extractSupabaseObjectPath(
  cert: Pick<EquipmentCertificate, 'url' | 'storagePath'>
): string | null {
  const url = typeof cert.url === 'string' ? cert.url.trim() : '';
  const marker = `/storage/v1/object/public/${CERTIFICATES_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx >= 0) {
    const rawKey = url.slice(idx + marker.length).split('?')[0];
    if (rawKey) {
      try {
        return decodeURIComponent(rawKey);
      } catch {
        return rawKey;
      }
    }
  }

  const sp = typeof cert.storagePath === 'string' ? cert.storagePath.trim() : '';
  if (
    sp &&
    isSupabaseStorageUrl(url) &&
    !sp.startsWith('workspaces/') &&
    !sp.startsWith('certificates/')
  ) {
    return sp;
  }

  return null;
}

export async function uploadPdfToSupabaseStorage(params: {
  equipmentId: string;
  certId?: string;
  file: File;
  calibrationDate: string;
  uploadedBy?: string;
}): Promise<EquipmentCertificate> {
  const { file } = params;
  if (!file) {
    throw new Error('No se seleccionó ningún archivo PDF.');
  }

  const cleanFileName = clampUtf8(file.name.trim(), 255) || 'certificado.pdf';
  const isPdfMime = file.type === 'application/pdf';
  const isPdfExt = cleanFileName.toLowerCase().endsWith('.pdf');
  if (!isPdfMime && !isPdfExt) {
    throw new Error('Solo se permiten archivos en formato PDF (.pdf).');
  }
  if (file.size <= 0) {
    throw new Error('El archivo PDF seleccionado está vacío (0 bytes).');
  }
  if (file.size > MAX_SUPABASE_PDF_BYTES) {
    throw new Error(
      `El archivo PDF (${formatBytes(file.size)}) supera el límite permitido de ${formatBytes(MAX_SUPABASE_PDF_BYTES)}.`
    );
  }

  const safeEquipoId = sanitizeDocId(params.equipmentId, 'eq');
  const safeCertId = sanitizeDocId(
    params.certId ||
      `cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    'cert'
  );
  const safeSlug = sanitizeStorageFileSlug(cleanFileName);
  const objectPath = `${safeEquipoId}/${safeCertId}_${safeSlug}`.slice(0, 380);
  const cleanCalDate = clampUtf8(params.calibrationDate || '', 20);
  const uploadedAt = new Date().toISOString().slice(0, 40);
  const uploadedBy = clampUtf8((params.uploadedBy || '').trim(), 160);

  try {
    const uploadPayload =
      file.type === 'application/pdf'
        ? file
        : new File([file], cleanFileName, { type: 'application/pdf' });

    const { data, error: uploadError } = await supabase.storage
      .from(CERTIFICATES_BUCKET)
      .upload(objectPath, uploadPayload, {
        contentType: 'application/pdf',
        cacheControl: '3600',
        upsert: true,
      });

    if (uploadError) {
      throw new Error(
        extractDetailedErrorMessage(
          uploadError,
          'Error al subir el PDF a Supabase Storage.'
        )
      );
    }

    const storedPath = (data?.path || objectPath).slice(0, 400);
    const { data: publicUrlData } = supabase.storage
      .from(CERTIFICATES_BUCKET)
      .getPublicUrl(storedPath);

    const publicUrl = String(publicUrlData?.publicUrl || '').trim();
    if (!publicUrl || !publicUrl.startsWith('http')) {
      throw new Error(
        'Supabase Storage no devolvió una URL pública válida para el archivo subido.'
      );
    }
    if (publicUrl.length > 1000) {
      throw new Error(
        'La URL pública generada supera el límite de 1000 caracteres permitido en Firestore.'
      );
    }

    return {
      id: safeCertId,
      fileName: cleanFileName,
      url: publicUrl,
      storagePath: storedPath,
      calibrationDate: cleanCalDate,
      uploadedAt,
      uploadedBy,
      sizeBytes: Math.max(1, Math.round(file.size)),
    };
  } catch (err) {
    throw new Error(
      extractDetailedErrorMessage(
        err,
        'No se pudo subir el certificado PDF a Supabase Storage.'
      )
    );
  }
}

export async function deletePdfFromSupabaseStorage(
  cert: Pick<EquipmentCertificate, 'url' | 'storagePath'>
): Promise<void> {
  const objectPath = extractSupabaseObjectPath(cert);
  if (!objectPath) return;

  const { error } = await supabase.storage
    .from(CERTIFICATES_BUCKET)
    .remove([objectPath]);
  if (error) {
    throw new Error(
      extractDetailedErrorMessage(
        error,
        'No se pudo eliminar el archivo PDF de Supabase Storage.'
      )
    );
  }
}

function normalizeAllowedEmails(allowedEmails: string[]): string[] {
  const set = new Set<string>([BOOTSTRAP_ADMIN_EMAIL]);
  const activeEmail = auth.currentUser?.email?.trim().toLowerCase();
  if (activeEmail) {
    set.add(activeEmail.slice(0, 254));
  }
  allowedEmails.forEach((email) => {
    const clean = email.trim().toLowerCase().slice(0, 254);
    if (clean) set.add(clean);
  });
  return Array.from(set).slice(0, 25);
}

function splitBase64Chunks(base64Data: string): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < base64Data.length; i += CHUNK_SIZE_CHARS) {
    chunks.push(base64Data.slice(i, i + CHUNK_SIZE_CHARS));
  }
  return chunks.length > 0 ? chunks : [''];
}

export async function readPdfFileAsBase64(file: File): Promise<{
  fileName: string;
  base64Data: string;
  sizeBytes: number;
}> {
  const isPdfMime = file.type === 'application/pdf';
  const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfMime && !isPdfExt) {
    throw new Error('Solo se permiten archivos en formato PDF (.pdf).');
  }
  if (file.size <= 0) {
    throw new Error('El archivo PDF seleccionado está vacío.');
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `El archivo PDF (${formatBytes(file.size)}) supera el límite máximo de 900 KB para guardarse en Firestore. Por favor comprime el PDF a menos de 900 KB e inténtalo nuevamente.`
    );
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo PDF seleccionado.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('Error al leer el archivo PDF desde tu dispositivo.'));
    };
    reader.readAsDataURL(file);
  });

  const commaIdx = dataUrl.indexOf(',');
  const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  if (!base64Data) {
    throw new Error('No se pudo convertir el archivo PDF a Base64.');
  }

  const cleanFileName = clampUtf8(file.name.trim(), 255) || 'certificado.pdf';
  return {
    fileName: cleanFileName,
    base64Data,
    sizeBytes: file.size,
  };
}

export async function saveCertificateBase64ToFirestore(params: {
  equipmentId: string;
  certId?: string;
  fileName: string;
  base64Data: string;
  sizeBytes: number;
  calibrationDate: string;
  uploadedBy?: string;
  allowedEmails: string[];
  uid: string;
}): Promise<EquipmentCertificate> {
  const safeEquipoId = sanitizeDocId(params.equipmentId, 'eq');
  const safeCertId = sanitizeDocId(
    params.certId ||
      `cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    'cert'
  );
  const cleanFileName =
    clampUtf8(params.fileName.trim(), 255) || 'certificado.pdf';
  const cleanCalDate = clampUtf8(params.calibrationDate || '', 20);
  const uploadedAt = new Date().toISOString().slice(0, 40);
  const uploadedBy = clampUtf8((params.uploadedBy || '').trim(), 160);
  const effectiveUid = auth.currentUser?.uid || params.uid;
  const commaIdx = params.base64Data.indexOf(',');
  const cleanBase64 = (
    commaIdx >= 0 ? params.base64Data.slice(commaIdx + 1) : params.base64Data
  ).replace(/\s+/g, '');
  if (!cleanBase64) {
    throw new Error('El contenido Base64 del PDF está vacío.');
  }

  const safeSizeBytes = Math.max(
    1,
    Math.min(
      MAX_PDF_BYTES,
      Number.isFinite(params.sizeBytes) && params.sizeBytes > 0
        ? Math.round(params.sizeBytes)
        : Math.ceil((cleanBase64.length * 3) / 4)
    )
  );

  const cleanAllowed = normalizeAllowedEmails(params.allowedEmails);
  const chunks = splitBase64Chunks(cleanBase64);

  if (chunks.length > 3) {
    throw new Error(
      'El archivo PDF convertido supera el tamaño permitido. Comprime el PDF a menos de 900 KB.'
    );
  }

  const certPath = `workspaces/${WORKSPACE_ID}/equipment/${safeEquipoId}/certificates/${safeCertId}`;
  const certRef = doc(
    db,
    'workspaces',
    WORKSPACE_ID,
    'equipment',
    safeEquipoId,
    'certificates',
    safeCertId
  );

  let certCreated = false;
  let activePath = certPath;
  try {
    const certPayload: Record<string, unknown> = {
      id: safeCertId,
      equipoId: safeEquipoId,
      workspaceId: WORKSPACE_ID,
      allowedEmails: cleanAllowed,
      fileName: cleanFileName,
      calibrationDate: cleanCalDate,
      sizeBytes: safeSizeBytes,
      pdfBase64: chunks[0],
      chunkCount: chunks.length,
      uploadedAt,
      createdByUid: effectiveUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (uploadedBy) {
      certPayload.uploadedBy = uploadedBy;
    }

    await setDoc(certRef, certPayload);
    certCreated = true;

    for (let idx = 1; idx < chunks.length; idx++) {
      const chunkId = `part-${idx}`;
      activePath = `${certPath}/chunks/${chunkId}`;
      const chunkRef = doc(
        db,
        'workspaces',
        WORKSPACE_ID,
        'equipment',
        safeEquipoId,
        'certificates',
        safeCertId,
        'chunks',
        chunkId
      );
      await setDoc(chunkRef, {
        workspaceId: WORKSPACE_ID,
        allowedEmails: cleanAllowed,
        equipoId: safeEquipoId,
        certId: safeCertId,
        chunkIndex: idx,
        data: chunks[idx],
        createdByUid: effectiveUid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (certCreated) {
      await deleteDoc(certRef).catch(() => {});
    }
    handleFirestoreError(err, OperationType.CREATE, activePath);
  }

  return {
    id: safeCertId,
    fileName: cleanFileName,
    url: `firestore:${safeCertId}`,
    storagePath: certPath.slice(0, 400),
    calibrationDate: cleanCalDate,
    uploadedAt,
    uploadedBy,
    sizeBytes: safeSizeBytes,
  };
}

export function resolveCertificateId(cert: EquipmentCertificate): string {
  if (cert.url && cert.url.startsWith('firestore:')) {
    const extracted = cert.url.slice('firestore:'.length).trim();
    if (extracted) return extracted;
  }
  return cert.id;
}

export async function fetchCertificateBase64FromFirestore(
  equipmentId: string,
  certId: string
): Promise<string> {
  const safeEquipoId = sanitizeDocId(equipmentId, 'eq');
  const safeCertId = sanitizeDocId(certId, 'cert');
  const certPath = `workspaces/${WORKSPACE_ID}/equipment/${safeEquipoId}/certificates/${safeCertId}`;

  try {
    const certSnap = await getDoc(
      doc(
        db,
        'workspaces',
        WORKSPACE_ID,
        'equipment',
        safeEquipoId,
        'certificates',
        safeCertId
      )
    );
    if (!certSnap.exists()) {
      throw new Error(
        'No se encontró el archivo PDF en Firestore. Es posible que haya sido eliminado.'
      );
    }

    const data = certSnap.data();
    const basePart = String(data.pdfBase64 || '');
    const chunkCount = Number(data.chunkCount || 1);

    if (chunkCount <= 1) {
      return basePart;
    }

    const parts = [basePart];
    for (let idx = 1; idx < chunkCount; idx++) {
      const chunkSnap = await getDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeEquipoId,
          'certificates',
          safeCertId,
          'chunks',
          `part-${idx}`
        )
      );
      if (chunkSnap.exists()) {
        parts.push(String(chunkSnap.data().data || ''));
      }
    }
    return parts.join('');
  } catch (err) {
    if (
      err instanceof Error &&
      err.message.includes('No se encontró el archivo PDF')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, certPath);
  }
}

export function base64ToPdfBytes(base64Data: string): Uint8Array {
  const commaIdx = base64Data.indexOf(',');
  const rawBase64 = commaIdx >= 0 ? base64Data.slice(commaIdx + 1) : base64Data;
  const cleanBase64 = rawBase64
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const paddedLength =
    cleanBase64.length + ((4 - (cleanBase64.length % 4)) % 4);
  const paddedBase64 = cleanBase64.padEnd(paddedLength, '=');
  const binary = atob(paddedBase64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToPdfBlob(base64Data: string): Blob {
  const bytes = base64ToPdfBytes(base64Data);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export function base64ToPdfBlobUrl(base64Data: string): string {
  const blob = base64ToPdfBlob(base64Data);
  return URL.createObjectURL(blob);
}

export async function downloadCertificatePdf(
  equipmentId: string,
  cert: EquipmentCertificate
): Promise<void> {
  const fileName = cert.fileName || 'certificado_calibracion.pdf';
  const triggerBlobDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  };

  if (cert.base64Data) {
    triggerBlobDownload(base64ToPdfBlob(cert.base64Data));
    return;
  }

  if (cert.url && cert.url.startsWith('data:')) {
    triggerBlobDownload(base64ToPdfBlob(cert.url));
    return;
  }

  if (
    cert.url &&
    (cert.url.startsWith('http://') || cert.url.startsWith('https://'))
  ) {
    try {
      const response = await fetch(cert.url);
      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(
          `Error HTTP ${response.status} al descargar el certificado PDF${
            errBody ? `: ${errBody}` : '.'
          }`
        );
      }
      const blob = await response.blob();
      triggerBlobDownload(blob);
      return;
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Error HTTP ')) {
        throw err;
      }
      const link = document.createElement('a');
      link.href = cert.url;
      link.download = fileName;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }
  }

  const effectiveCertId = resolveCertificateId(cert);
  const base64 = await fetchCertificateBase64FromFirestore(
    equipmentId,
    effectiveCertId
  );
  triggerBlobDownload(base64ToPdfBlob(base64));
}

export async function deleteCertificateFromFirestore(
  equipmentId: string,
  certId: string
): Promise<void> {
  const safeEquipoId = sanitizeDocId(equipmentId, 'eq');
  const safeCertId = sanitizeDocId(certId, 'cert');
  const certPath = `workspaces/${WORKSPACE_ID}/equipment/${safeEquipoId}/certificates/${safeCertId}`;

  try {
    // Delete any overflow chunks first (up to part-3)
    await Promise.all([
      deleteDoc(
        doc(
          db,
          'workspaces',
          WORKSPACE_ID,
          'equipment',
          safeEquipoId,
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
          safeEquipoId,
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
          safeEquipoId,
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
        safeEquipoId,
        'certificates',
        safeCertId
      )
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, certPath);
  }
}
