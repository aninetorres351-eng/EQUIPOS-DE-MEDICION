import { MAX_PDF_BYTES } from './certificateStorage';

// 900 KB Base64 trigger threshold (921,600 chars)
export const BASE64_OPTIMIZE_THRESHOLD = 900 * 1024;
// Safe upper limit strictly under Firestore's 1 MB document ceiling
export const FIRESTORE_BASE64_LIMIT = 1_000_000;

export type PdfPreparationResult =
  | {
      status: 'ready';
      fileName: string;
      base64Data: string;
      sizeBytes: number;
      base64Bytes: number;
      originalBytes: number;
      originalBase64Bytes: number;
      wasCompressed: boolean;
      compressionMethod?: 'pdf-lib' | 'pdfjs-canvas';
    }
  | {
      status: 'oversized';
      fileName: string;
      originalBytes: number;
      originalBase64Bytes: number;
      attemptedBytes: number;
      attemptedBase64Bytes: number;
      reason: string;
    };

interface CompressionTier {
  scale: number;
  quality: number;
}

const COMPRESSION_TIERS: CompressionTier[] = [
  { scale: 1.45, quality: 0.76 },
  { scale: 1.2, quality: 0.62 },
  { scale: 0.95, quality: 0.48 },
  { scale: 0.78, quality: 0.36 },
];

let workerConfigured = false;

async function loadPdfLib() {
  return import('pdf-lib');
}

export async function loadPdfJs() {
  const [pdfjs, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (!workerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
    workerConfigured = true;
  }
  return pdfjs;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const commaIdx = dataUrl.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function fitsStrictTarget(bytesLen: number, base64Len: number): boolean {
  return bytesLen <= MAX_PDF_BYTES && base64Len <= BASE64_OPTIMIZE_THRESHOLD;
}

function fitsFirestoreLimit(bytesLen: number, base64Len: number): boolean {
  return bytesLen <= MAX_PDF_BYTES && base64Len <= FIRESTORE_BASE64_LIMIT;
}

async function optimizeWithPdfLib(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { PDFDocument } = await loadPdfLib();
    const srcDoc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const outBytes = await srcDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      objectsPerTick: 100,
    });
    return outBytes.length > 0 ? outBytes : null;
  } catch {
    return null;
  }
}

async function compressWithPdfJsCanvas(
  bytes: Uint8Array
): Promise<Uint8Array | null> {
  const [{ PDFDocument }, { getDocument }] = await Promise.all([
    loadPdfLib(),
    loadPdfJs(),
  ]);

  // Pass a copy because pdf.js transfers/detaches the underlying ArrayBuffer to its worker
  const loadingTask = getDocument({
    data: bytes.slice(),
    useWorkerFetch: false,
  });

  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;
  try {
    pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;
    if (numPages <= 0) return null;

    let bestBytes: Uint8Array | null = null;

    for (const tier of COMPRESSION_TIERS) {
      const rebuiltDoc = await PDFDocument.create();
      let accumulatedImageBytes = 0;
      let abortedEarly = false;

      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const canvas = document.createElement('canvas');
        try {
          const baseViewport = page.getViewport({ scale: 1 });
          const maxDim = Math.max(baseViewport.width, baseViewport.height);
          const safeScale =
            maxDim > 2000
              ? Math.min(tier.scale, (1600 / maxDim) * tier.scale)
              : tier.scale;
          const viewport = page.getViewport({ scale: safeScale });

          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));

          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) {
            abortedEarly = true;
            break;
          }

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvas,
            viewport,
          }).promise;

          const jpegDataUrl = canvas.toDataURL('image/jpeg', tier.quality);
          const jpegBytes = dataUrlToUint8Array(jpegDataUrl);
          accumulatedImageBytes += jpegBytes.length;

          // Early exit if accumulated raster images already exceed Firestore's 1 MB budget
          if (accumulatedImageBytes > MAX_PDF_BYTES) {
            abortedEarly = true;
            break;
          }

          const jpgImage = await rebuiltDoc.embedJpg(jpegBytes);
          const outPage = rebuiltDoc.addPage([
            baseViewport.width,
            baseViewport.height,
          ]);
          outPage.drawImage(jpgImage, {
            x: 0,
            y: 0,
            width: baseViewport.width,
            height: baseViewport.height,
          });
        } finally {
          page.cleanup();
          canvas.width = 0;
          canvas.height = 0;
        }
      }

      if (abortedEarly) {
        continue;
      }

      const candidateBytes = await rebuiltDoc.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });
      const candidateBase64Len = Math.ceil((candidateBytes.length * 4) / 3);

      if (!bestBytes || candidateBytes.length < bestBytes.length) {
        bestBytes = candidateBytes;
      }

      if (fitsStrictTarget(candidateBytes.length, candidateBase64Len)) {
        return candidateBytes;
      }
    }

    return bestBytes;
  } catch {
    return null;
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => {});
    }
    await loadingTask.destroy().catch(() => {});
  }
}

export async function preparePdfForFirestoreUpload(
  file: File
): Promise<PdfPreparationResult> {
  const cleanFileName = file.name.trim() || 'certificado.pdf';
  const isPdfMime = file.type === 'application/pdf';
  const isPdfExt = cleanFileName.toLowerCase().endsWith('.pdf');
  if (!isPdfMime && !isPdfExt) {
    throw new Error('Solo se permiten archivos en formato PDF (.pdf).');
  }
  if (file.size <= 0) {
    throw new Error('El archivo PDF seleccionado está vacío.');
  }

  const arrayBuffer = await file.arrayBuffer();
  const originalBytesData: Uint8Array = new Uint8Array(arrayBuffer);
  const originalBase64 = uint8ArrayToBase64(originalBytesData);
  const originalBytes = originalBytesData.length;
  const originalBase64Bytes = originalBase64.length;

  // Within 900 KB Base64 and binary limit — no compression required
  if (
    originalBase64Bytes <= BASE64_OPTIMIZE_THRESHOLD &&
    originalBytes <= MAX_PDF_BYTES
  ) {
    return {
      status: 'ready',
      fileName: cleanFileName,
      base64Data: originalBase64,
      sizeBytes: originalBytes,
      base64Bytes: originalBase64Bytes,
      originalBytes,
      originalBase64Bytes,
      wasCompressed: false,
    };
  }

  let bestBytes: Uint8Array = originalBytesData;
  let bestBase64 = originalBase64;
  let compressionMethod: 'pdf-lib' | 'pdfjs-canvas' | undefined;

  // Stage 1: Lossless structural optimization with pdf-lib
  const pdfLibBytes = await optimizeWithPdfLib(originalBytesData);
  if (pdfLibBytes && pdfLibBytes.length < bestBytes.length) {
    bestBytes = pdfLibBytes;
    bestBase64 = uint8ArrayToBase64(pdfLibBytes);
    compressionMethod = 'pdf-lib';
  }

  if (fitsStrictTarget(bestBytes.length, bestBase64.length)) {
    return {
      status: 'ready',
      fileName: cleanFileName,
      base64Data: bestBase64,
      sizeBytes: bestBytes.length,
      base64Bytes: bestBase64.length,
      originalBytes,
      originalBase64Bytes,
      wasCompressed: true,
      compressionMethod,
    };
  }

  // Stage 2: Rasterized page compression via pdfjs-dist + canvas + pdf-lib
  const canvasBytes = await compressWithPdfJsCanvas(bestBytes);
  if (canvasBytes && canvasBytes.length < bestBytes.length) {
    bestBytes = canvasBytes;
    bestBase64 = uint8ArrayToBase64(canvasBytes);
    compressionMethod = 'pdfjs-canvas';
  }

  if (fitsFirestoreLimit(bestBytes.length, bestBase64.length)) {
    return {
      status: 'ready',
      fileName: cleanFileName,
      base64Data: bestBase64,
      sizeBytes: bestBytes.length,
      base64Bytes: bestBase64.length,
      originalBytes,
      originalBase64Bytes,
      wasCompressed: true,
      compressionMethod,
    };
  }

  return {
    status: 'oversized',
    fileName: cleanFileName,
    originalBytes,
    originalBase64Bytes,
    attemptedBytes: bestBytes.length,
    attemptedBase64Bytes: bestBase64.length,
    reason:
      'Incluso después de optimizar las páginas automáticamente, el PDF supera el límite de 1 MB de Firestore y requiere compresión externa.',
  };
}
