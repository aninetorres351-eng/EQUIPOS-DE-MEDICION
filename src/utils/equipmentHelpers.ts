import ExcelJS from 'exceljs';
import {
  AuditLogEntry,
  EquipmentItem,
  EstadoActual,
  FrecuenciaCalibracion,
  PersonnelMember,
  UbicacionActual,
} from '../types/equipment';

/**
 * Computes Días de Gestión / Vigencia (DG):
 * difference in calendar days between vencimientoCalibracion and today.
 * Returns null when vencimientoCalibracion is empty (replaces Excel's #¡VALOR!).
 */
export function calculateDG(vencimiento: string): number | null {
  if (!vencimiento) return null;
  const parts = vencimiento.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;

  const [year, month, day] = parts;
  const expDate = new Date(year, month - 1, day);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const diffMs = expDate.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Formats an ISO YYYY-MM-DD date string into DD/MM/YYYY for tabular display.
 */
export function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/**
 * Computes expiration date (YYYY-MM-DD) from calibration date and frequency.
 */
export function computeExpirationDate(
  fechaCalibracion: string,
  frecuencia: FrecuenciaCalibracion
): string {
  if (!fechaCalibracion || frecuencia === 'NO APLICA') return '';
  const parts = fechaCalibracion.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return '';

  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);

  switch (frecuencia) {
    case 'ANUAL':
      date.setFullYear(date.getFullYear() + 1);
      break;
    case 'SEMESTRAL':
      date.setMonth(date.getMonth() + 6);
      break;
    case 'TRIMESTRAL':
      date.setMonth(date.getMonth() + 3);
      break;
    case 'MENSUAL':
      date.setMonth(date.getMonth() + 1);
      break;
  }

  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Infers EstadoActual from expiration date.
 */
export function inferEstadoFromVencimiento(vencimiento: string): EstadoActual {
  const dg = calculateDG(vencimiento);
  if (dg === null) return 'POR CALIBRAR';
  if (dg < 0) return 'VENCIDO';
  if (dg <= 30) return 'POR CALIBRAR';
  return 'VIGENTE';
}

export const PRIMARY_LOCATIONS = [
  'ALMACEN',
  'MIPAYA',
  'PUCALLPA',
  'LIMA',
  'INOPERATIVO',
  'ASIGNADO',
] as const;

export function isWarehouseLocation(ubicacion: string): boolean {
  const norm = String(ubicacion || '').trim().toUpperCase();
  return norm === 'ALM MALV' || norm === 'ALMACEN';
}

export function getLocationOptions(_items?: EquipmentItem[]): string[] {
  return [...PRIMARY_LOCATIONS];
}

export function inferEstado2(
  estado: EstadoActual,
  ubicacion: UbicacionActual
): string {
  const normLoc = String(ubicacion || '').trim().toUpperCase() || 'ALMACEN';
  const inWarehouse = isWarehouseLocation(normLoc);
  if (estado === 'VENCIDO') {
    return inWarehouse ? 'VENCIDO EN ALMACEN' : `VENCIDO EN ${normLoc}`;
  }
  if (estado === 'POR CALIBRAR') {
    return inWarehouse
      ? 'PENDIENTE DE CALIBRACION'
      : `PENDIENTE EN ${normLoc}`;
  }
  return inWarehouse ? 'OPERATIVO EN ALMACEN' : `OPERATIVO EN ${normLoc}`;
}

export function createEmptyEquipment(nextIndex: number): EquipmentItem {
  return {
    id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    indice: nextIndex,
    codigoSical: '',
    descripcion: '',
    tipo: 'BIENES',
    unidad: 'UND',
    cantidad: 1,
    serie: '',
    marca: '',
    modelo: '',
    frecuenciaCalibracion: 'ANUAL',
    fechaCalibracion: '',
    vencimientoCalibracion: '',
    estadoActual: 'POR CALIBRAR',
    estadoActual2: 'PENDIENTE DE CALIBRACION',
    certificado: '',
    grEnvio: '',
    fechaEnvio: '',
    grRecepcion: '',
    fechaRecepcion: '',
    ubicacionActual: 'ALMACEN',
    dni: '',
    nombreApellido: '',
    cargo: '',
    area: '',
    fechaAsignacion: '',
    contenedor: '',
    estante: '',
    letra: '',
    columna: '',
  };
}

const CSV_HEADERS = [
  'INDICE',
  'CODIGO SICAL',
  'DESCRIPCION DEL EQUIPO',
  'TIPO',
  'UNIDAD',
  'CANTIDAD',
  'SERIE',
  'MARCA',
  'MODELO',
  'FRECUENCIA DE CALIBRACION',
  'FECHA DE CALIBRACION',
  'VENCIMIENTO DE CALIBRACION',
  'ESTADO ACTUAL',
  'ESTADO ACTUAL 2',
  'GR DE ENVIO',
  'FECHA DE ENVIO',
  'GR DE RECEPCION',
  'FECHA DE RECEPCION',
  'UBICACION ACTUAL',
  'DNI',
  'NOMBRE Y APELLIDO',
  'CARGO',
  'AREA',
  'FECHA DE ASIGNACION',
  'DG',
  'CERTIFICADO',
  'CONTENEDOR',
  'ESTANTE',
  'LETRA',
  'COLUMNA',
];

function escapeCSV(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes(';')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportEquipmentToCSV(items: EquipmentItem[]): void {
  const rows = items.map((item) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    return [
      item.indice,
      item.codigoSical,
      item.descripcion,
      item.tipo,
      item.unidad,
      item.cantidad.toFixed(2),
      item.serie,
      item.marca,
      item.modelo,
      item.frecuenciaCalibracion,
      formatDateDisplay(item.fechaCalibracion) === '—' ? '' : item.fechaCalibracion,
      formatDateDisplay(item.vencimientoCalibracion) === '—'
        ? ''
        : item.vencimientoCalibracion,
      item.estadoActual,
      item.estadoActual2,
      item.grEnvio,
      item.fechaEnvio,
      item.grRecepcion,
      item.fechaRecepcion,
      item.ubicacionActual,
      item.dni,
      item.nombreApellido,
      item.cargo,
      item.area,
      item.fechaAsignacion,
      dg === null ? 'SIN FECHA' : dg,
      item.certificado,
      item.contenedor,
      item.estante,
      item.letra,
      item.columna,
    ]
      .map(escapeCSV)
      .join(',');
  });

  const csvContent = '\uFEFF' + [CSV_HEADERS.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const todayStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `control_equipos_${todayStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatDateToIso(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function excelSerialToIso(serial: number): string {
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) {
    return '';
  }
  const wholeDays = Math.floor(serial);
  const utcMs = (wholeDays - 25569) * 86400 * 1000;
  return formatDateToIso(new Date(utcMs));
}

function normalizeDateInput(raw: string): string {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed === '-' ||
    trimmed === '—' ||
    trimmed === '–' ||
    trimmed.toUpperCase() === 'N/A' ||
    trimmed.toUpperCase() === 'NA' ||
    trimmed.startsWith('#')
  ) {
    return '';
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // Support ISO datetime strings like 2026-01-15T00:00:00.000Z
  const isoPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoPrefix) return isoPrefix[1];
  // Support YYYY/MM/DD
  const isoSlash = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (isoSlash) {
    const [, y, m, d] = isoSlash;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Support DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
  const dmyFull = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmyFull) {
    const [, d, m, y] = dmyFull;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Support DD/MM/YY
  const dmyShort = trimmed.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})$/);
  if (dmyShort) {
    const [, d, m, yy] = dmyShort;
    const yearNum = parseInt(yy, 10);
    const fullYear = yearNum <= 70 ? 2000 + yearNum : 1900 + yearNum;
    return `${fullYear}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  // Support Excel numeric serial dates (e.g. 46037 or 46037.5)
  if (/^\d{5}(?:\.\d+)?$/.test(trimmed)) {
    return excelSerialToIso(parseFloat(trimmed));
  }
  return '';
}

function parseCSVLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function downloadEquipmentTemplateCSV(): void {
  const sampleRow = [
    1,
    'B100-000-0001',
    'EJEMPLO MANOMETRO DIGITAL 0-5000 PSI',
    'BIENES',
    'UND',
    '1.00',
    'SER-12345',
    'FLUKE',
    '700G',
    'ANUAL',
    '2026-01-15',
    '2027-01-15',
    'VIGENTE',
    'OPERATIVO EN ALMACEN',
    '',
    '',
    '',
    '',
    'ALMACEN',
    '44891203',
    'CARLOS MENDOZA RUIZ',
    'SUPERVISOR MECANICO',
    'MONTAJE INDUSTRIAL',
    '2026-01-20',
    '',
    'CERT-2026-001',
    '1',
    '2',
    'A',
    '1',
  ]
    .map(escapeCSV)
    .join(',');

  const csvContent = '\uFEFF' + [CSV_HEADERS.join(','), sampleRow].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'plantilla_control_equipos_30col.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function detectDelimiter(line: string): string {
  const tabs = line.match(/\t/g)?.length || 0;
  const semis = line.match(/;/g)?.length || 0;
  const commas = line.match(/,/g)?.length || 0;
  if (tabs >= semis && tabs >= commas && tabs > 0) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function normalizeSpreadsheetHeader(val: string): string {
  return val
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/\./g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanImportCell(val: string | undefined): string {
  if (val === undefined || val === null) return '';
  const trimmed = String(val)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !trimmed ||
    trimmed === '-' ||
    trimmed === '—' ||
    trimmed === '–' ||
    trimmed === '#¡VALOR!' ||
    trimmed === '#VALUE!' ||
    trimmed === '#N/A' ||
    trimmed === '#REF!' ||
    trimmed === '#DIV/0!'
  ) {
    return '';
  }
  return trimmed;
}

function isPrimarySepconHeaderRow(normalizedCols: string[]): boolean {
  const hasCodigoSical = normalizedCols.some(
    (h) =>
      h === 'CODIGO SICAL' ||
      h === 'COD SICAL' ||
      (h.includes('CODIGO') && h.includes('SICAL'))
  );
  const hasDescripcion = normalizedCols.some(
    (h) =>
      h === 'DESCRIPCION DEL EQUIPO' ||
      h === 'DESCRIPCION EQUIPO' ||
      h.includes('DESCRIPCION')
  );
  return hasCodigoSical && hasDescripcion;
}

function isFallbackHeaderRowMatch(normalizedCols: string[]): boolean {
  const hits = normalizedCols.filter(
    (h) =>
      h.includes('CODIGO') ||
      h.includes('SICAL') ||
      h.includes('DESCRIPCION') ||
      h.includes('SERIE') ||
      h.includes('INDICE') ||
      h.includes('ITEM') ||
      h.includes('MARCA') ||
      h.includes('UBICACION')
  ).length;
  return hits >= 2;
}

function normalizeImportedFrequency(rawFreq: string): FrecuenciaCalibracion {
  const f = normalizeSpreadsheetHeader(rawFreq);
  if (!f) return 'ANUAL';
  if (
    f === 'NO APLICA' ||
    f === 'N/A' ||
    f === 'NA' ||
    f === '-' ||
    f.includes('NO APLICA') ||
    f.includes('SIN CALIBR')
  ) {
    return 'NO APLICA';
  }
  if (f === 'SEMESTRAL' || f.includes('SEMEST') || f.includes('6 MES')) {
    return 'SEMESTRAL';
  }
  if (f === 'TRIMESTRAL' || f.includes('TRIMEST') || f.includes('3 MES')) {
    return 'TRIMESTRAL';
  }
  if (f === 'MENSUAL' || f.includes('MENSUAL') || f === '1 MES') {
    return 'MENSUAL';
  }
  if (
    f === 'ANUAL' ||
    f.includes('ANUAL') ||
    f.includes('1 ANO') ||
    f.includes('12 MES')
  ) {
    return 'ANUAL';
  }
  return 'ANUAL';
}

function normalizeImportedEstado(
  rawEstado: string,
  vencimiento: string
): EstadoActual {
  const s = normalizeSpreadsheetHeader(rawEstado);
  if (
    s === 'VIGENTE' ||
    s === 'CALIBRADO' ||
    s.startsWith('CALIBRADO') ||
    s === 'OPERATIVO'
  ) {
    return 'VIGENTE';
  }
  if (
    s === 'VENCIDO' ||
    s.startsWith('VENCIDO') ||
    s === 'EXPIRADO' ||
    s === 'CADUCADO'
  ) {
    return 'VENCIDO';
  }
  if (
    s === 'POR CALIBRAR' ||
    s.includes('POR CALIBRAR') ||
    s.includes('PENDIENTE') ||
    s.includes('PROXIMO')
  ) {
    return 'POR CALIBRAR';
  }
  return inferEstadoFromVencimiento(vencimiento);
}

// Positional column indices (Col A = 0 through Col R = 17) for the EQUIPOS template
const EQUIPOS_COL_POS = {
  ITEM: 0, // A: ITEM
  CODIGO_SICAL: 1, // B: CODIGO SICAL
  DESCRIPCION: 2, // C: DESCRIPCION DEL EQUIPO
  TIPO: 3, // D: TIPO
  UNIDAD: 4, // E: UND/MED
  CANTIDAD: 5, // F: CANTIDAD
  SERIE: 6, // G: SERIE
  MARCA: 7, // H: MARCA
  MODELO: 8, // I: MODELO
  FRECUENCIA: 9, // J: FRECUENCIA DE CALIBRACION
  FECHA_CALIBRACION: 10, // K: FECHA DE CALIBRACION
  VENCIMIENTO: 11, // L: VENCIMIENTO DE CALIBRACION
  ESTADO_ACTUAL: 12, // M: ESTADO ACTUAL
  ESTADO_ACTUAL_1: 13, // N: ESTADO ACTUAL 1
  GR_ENVIO: 14, // O: GR DE ENVIO
  FECHA_ENVIO: 15, // P: FECHA DE ENVIO
  GR_RECEPCION: 16, // Q: GR DE RECEPCION
  FECHA_RECEPCION: 17, // R: FECHA DE RECEPCION
} as const;

export interface ParseSpreadsheetOptions {
  preferEquiposPositional?: boolean;
}

export function parseSpreadsheetRowsToEquipment(
  rawRows: string[][],
  startIndex: number,
  options?: ParseSpreadsheetOptions
): EquipmentItem[] {
  const nonEmptyRows = rawRows.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmptyRows.length === 0) return [];

  let headerRowIdx = -1;
  const scanLimit = Math.min(15, nonEmptyRows.length);

  // Pass 1: Scan first 15 rows for CODIGO SICAL + DESCRIPCION DEL EQUIPO
  for (let r = 0; r < scanLimit; r++) {
    const normalized = nonEmptyRows[r].map(normalizeSpreadsheetHeader);
    if (isPrimarySepconHeaderRow(normalized)) {
      headerRowIdx = r;
      break;
    }
  }

  // Pass 2: Fallback for CSV/pasted snippets or slightly altered headers
  if (headerRowIdx === -1) {
    for (let r = 0; r < scanLimit; r++) {
      const normalized = nonEmptyRows[r].map(normalizeSpreadsheetHeader);
      if (isFallbackHeaderRowMatch(normalized)) {
        headerRowIdx = r;
        break;
      }
    }
  }

  const headers =
    headerRowIdx >= 0
      ? nonEmptyRows[headerRowIdx].map(normalizeSpreadsheetHeader)
      : CSV_HEADERS;
  const dataRows =
    headerRowIdx >= 0 ? nonEmptyRows.slice(headerRowIdx + 1) : nonEmptyRows;
  if (dataRows.length === 0) return [];

  const has30ColMarkers = headers.some(
    (h) =>
      h === 'DNI' ||
      h === 'UBICACION ACTUAL' ||
      h === 'CONTENEDOR' ||
      h === 'ESTANTE'
  );
  const looksLikeEquiposHeader =
    !has30ColMarkers &&
    headers.length >= 2 &&
    (headers[0].includes('ITEM') ||
      headers[0].includes('INDICE') ||
      headers[0] === 'N°' ||
      headers[1].includes('SICAL') ||
      headers[1].includes('CODIGO') ||
      headers[2].includes('DESCRIPCION'));
  const useEquiposPositional =
    Boolean(options?.preferEquiposPositional && !has30ColMarkers) ||
    looksLikeEquiposHeader;

  const findColIndex = (
    fallbackPos: number | undefined,
    ...candidates: string[]
  ): number => {
    for (const c of candidates) {
      const exactIdx = headers.findIndex((h) => h === c);
      if (exactIdx !== -1) return exactIdx;
    }
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h.includes(c));
      if (idx !== -1) return idx;
    }
    if (useEquiposPositional && fallbackPos !== undefined) {
      return fallbackPos;
    }
    return -1;
  };

  const getCol = (
    row: string[],
    fallbackPos: number | undefined,
    ...candidates: string[]
  ): string => {
    const idx = findColIndex(fallbackPos, ...candidates);
    return idx !== -1 && row[idx] !== undefined
      ? cleanImportCell(row[idx])
      : '';
  };

  const sicalColIdx = findColIndex(
    EQUIPOS_COL_POS.CODIGO_SICAL,
    'CODIGO SICAL',
    'COD SICAL',
    'CODIGO'
  );
  const descColIdx = findColIndex(
    EQUIPOS_COL_POS.DESCRIPCION,
    'DESCRIPCION DEL EQUIPO',
    'DESCRIPCION EQUIPO',
    'DESCRIPCION'
  );
  const explicitIndexCol = findColIndex(
    EQUIPOS_COL_POS.ITEM,
    'ITEM',
    'INDICE',
    'NRO ITEM',
    'N° ITEM',
    'N°',
    'NRO',
    'NO',
    'NUM',
    '#'
  );

  return dataRows
    .map((cols, i): EquipmentItem | null => {
      if (cols.every((c) => c.trim() === '')) return null;

      const codigoSical = getCol(
        cols,
        EQUIPOS_COL_POS.CODIGO_SICAL,
        'CODIGO SICAL',
        'COD SICAL',
        'CODIGO'
      );
      const descripcion = getCol(
        cols,
        EQUIPOS_COL_POS.DESCRIPCION,
        'DESCRIPCION DEL EQUIPO',
        'DESCRIPCION EQUIPO',
        'DESCRIPCION'
      );
      const serie = getCol(
        cols,
        EQUIPOS_COL_POS.SERIE,
        'SERIE',
        'N° DE SERIE',
        'N DE SERIE',
        'NRO DE SERIE',
        'NRO SERIE',
        'SERIAL'
      );
      if (!codigoSical && !descripcion && !serie) return null;

      // Skip repeated header lines if embedded mid-sheet
      const normSicalHeader = normalizeSpreadsheetHeader(codigoSical);
      const normDescHeader = normalizeSpreadsheetHeader(descripcion);
      if (
        (normSicalHeader === 'CODIGO SICAL' || normSicalHeader === 'COD SICAL') &&
        normDescHeader.includes('DESCRIPCION')
      ) {
        return null;
      }

      const validFreq = normalizeImportedFrequency(
        getCol(
          cols,
          EQUIPOS_COL_POS.FRECUENCIA,
          'FRECUENCIA DE CALIBRACION',
          'FRECUENCIA CALIBRACION',
          'FRECUENCIA'
        )
      );

      const dni = getCol(cols, undefined, 'DNI', 'DOCUMENTO', 'NRO DOC');
      const nombreApellido = getCol(
        cols,
        undefined,
        'NOMBRE Y APELLIDO',
        'APELLIDOS Y NOMBRES',
        'RESPONSABLE',
        'ASIGNADO A',
        'CUSTODIO',
        'TRABAJADOR',
        'PERSONAL',
        'NOMBRE'
      );
      const isRowAssigned = dni !== '' || nombreApellido !== '';

      const ubicRaw = getCol(
        cols,
        undefined,
        'UBICACION ACTUAL',
        'UBICACION',
        'SEDE',
        'ALMACEN',
        'LUGAR',
        'FRENTE',
        'PROYECTO'
      ).toUpperCase();
      const normalizedUbicRaw = ubicRaw === 'ALM MALV' ? 'ALMACEN' : ubicRaw;
      const hasExplicitLocation = normalizedUbicRaw !== '' || isRowAssigned;
      const validUbic: UbicacionActual = isRowAssigned
        ? 'ASIGNADO'
        : normalizedUbicRaw
          ? normalizedUbicRaw.slice(0, 120)
          : 'ALMACEN';

      const fechaCalibracion = normalizeDateInput(
        getCol(
          cols,
          EQUIPOS_COL_POS.FECHA_CALIBRACION,
          'FECHA DE CALIBRACION',
          'FECHA CALIBRACION',
          'ULTIMA CALIBRACION',
          'ULT CALIBRACION'
        )
      );
      let vencimiento = normalizeDateInput(
        getCol(
          cols,
          EQUIPOS_COL_POS.VENCIMIENTO,
          'VENCIMIENTO DE CALIBRACION',
          'VENCIMIENTO CALIBRACION',
          'FECHA DE VENCIMIENTO',
          'PROXIMA CALIBRACION',
          'VENCIMIENTO'
        )
      );
      if (!vencimiento && fechaCalibracion && validFreq !== 'NO APLICA') {
        vencimiento = computeExpirationDate(fechaCalibracion, validFreq);
      }

      const rawEstadoCol = getCol(
        cols,
        EQUIPOS_COL_POS.ESTADO_ACTUAL,
        'ESTADO ACTUAL',
        'ESTADO'
      );
      const hasExplicitEstado = rawEstadoCol !== '' || vencimiento !== '';
      const validEstado = normalizeImportedEstado(rawEstadoCol, vencimiento);

      const estado1Or2 = getCol(
        cols,
        EQUIPOS_COL_POS.ESTADO_ACTUAL_1,
        'ESTADO ACTUAL 1',
        'ESTADO ACTUAL1',
        'ESTADO ACTUAL 2',
        'ESTADO ACTUAL2',
        'DETALLE ESTADO',
        'OBSERVACIONES',
        'OBSERVACION'
      );
      const comentariosExtra = getCol(
        cols,
        undefined,
        'COMENTARIOS',
        'COMENTARIO',
        'NOTAS',
        'NOTA'
      );
      let combinedEstado2 = estado1Or2;
      if (comentariosExtra) {
        if (!combinedEstado2) {
          combinedEstado2 = comentariosExtra;
        } else if (
          !combinedEstado2
            .toUpperCase()
            .includes(comentariosExtra.toUpperCase())
        ) {
          combinedEstado2 = `${combinedEstado2} · ${comentariosExtra}`;
        }
      }
      const hasExplicitEstado2 = combinedEstado2 !== '';
      if (!combinedEstado2) {
        combinedEstado2 = inferEstado2(validEstado, validUbic);
      }

      const cantidadStr = getCol(
        cols,
        EQUIPOS_COL_POS.CANTIDAD,
        'CANTIDAD',
        'CANT'
      );
      const cantidadParsed = parseFloat(cantidadStr.replace(',', '.'));

      let rawIdxStr =
        explicitIndexCol !== -1 && cols[explicitIndexCol] !== undefined
          ? cleanImportCell(cols[explicitIndexCol])
          : '';
      if (
        !rawIdxStr &&
        sicalColIdx > 0 &&
        descColIdx > 0 &&
        cols[0] !== undefined &&
        /^\d+$/.test(cols[0].trim())
      ) {
        rawIdxStr = cols[0].trim();
      }
      const idxParsed = parseInt(rawIdxStr, 10);

      return {
        id: `imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        indice: !isNaN(idxParsed) && idxParsed > 0 ? idxParsed : startIndex + i,
        codigoSical,
        descripcion,
        tipo: getCol(cols, EQUIPOS_COL_POS.TIPO, 'TIPO') || 'BIENES',
        unidad:
          getCol(
            cols,
            EQUIPOS_COL_POS.UNIDAD,
            'UND/MED',
            'UND MED',
            'UNIDAD DE MEDIDA',
            'UNIDAD MEDIDA',
            'UNIDAD',
            'U/M',
            'UM'
          ) || 'UND',
        cantidad:
          Number.isFinite(cantidadParsed) && cantidadParsed > 0
            ? cantidadParsed
            : 1,
        serie,
        marca: getCol(cols, EQUIPOS_COL_POS.MARCA, 'MARCA'),
        modelo: getCol(cols, EQUIPOS_COL_POS.MODELO, 'MODELO'),
        frecuenciaCalibracion: validFreq,
        fechaCalibracion,
        vencimientoCalibracion: vencimiento,
        estadoActual: validEstado,
        estadoActual2: combinedEstado2.slice(0, 120),
        grEnvio: getCol(
          cols,
          EQUIPOS_COL_POS.GR_ENVIO,
          'GR DE ENVIO',
          'GR ENVIO',
          'GUIA DE ENVIO',
          'GUIA ENVIO',
          'GUIA DE REMISION'
        ),
        fechaEnvio: normalizeDateInput(
          getCol(cols, EQUIPOS_COL_POS.FECHA_ENVIO, 'FECHA DE ENVIO', 'FECHA ENVIO')
        ),
        grRecepcion: getCol(
          cols,
          EQUIPOS_COL_POS.GR_RECEPCION,
          'GR DE RECEPCION',
          'GR RECEPCION',
          'GUIA DE RECEPCION'
        ),
        fechaRecepcion: normalizeDateInput(
          getCol(
            cols,
            EQUIPOS_COL_POS.FECHA_RECEPCION,
            'FECHA DE RECEPCION',
            'FECHA RECEPCION'
          )
        ),
        ubicacionActual: validUbic,
        hasExplicitLocation,
        hasExplicitEstado,
        hasExplicitEstado2,
        dni,
        nombreApellido,
        cargo: getCol(cols, undefined, 'CARGO', 'PUESTO'),
        area: getCol(cols, undefined, 'AREA', 'FRENTE DE TRABAJO'),
        fechaAsignacion: normalizeDateInput(
          getCol(cols, undefined, 'FECHA DE ASIGNACION', 'FECHA ASIGNACION')
        ),
        certificado: getCol(
          cols,
          undefined,
          'N° CERTIFICADO',
          'NRO CERTIFICADO',
          'N CERTIFICADO',
          'CERTIFICADO DE CALIBRACION',
          'CERTIFICADO'
        ),
        contenedor: getCol(cols, undefined, 'CONTENEDOR'),
        estante: getCol(cols, undefined, 'ESTANTE'),
        letra: getCol(cols, undefined, 'LETRA'),
        columna: getCol(cols, undefined, 'COLUMNA'),
      };
    })
    .filter((item): item is EquipmentItem => item !== null);
}

export function parseCSVToEquipment(
  csvText: string,
  startIndex: number
): EquipmentItem[] {
  const cleanText = csvText.replace(/^\uFEFF/, '').trim();
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const delimiter = detectDelimiter(lines[0]);
  const rows = lines.map((line) => parseCSVLine(line, delimiter));
  return parseSpreadsheetRowsToEquipment(rows, startIndex);
}

function excelCellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return formatDateToIso(val);
  }
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
    return String(val).trim();
  }
  if (typeof val === 'object') {
    if ('error' in val) {
      return '';
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText
        .map((part) => part.text || '')
        .join('')
        .trim();
    }
    if ('result' in val && val.result !== undefined) {
      return excelCellToString(val.result as ExcelJS.CellValue);
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('hyperlink' in val && typeof val.hyperlink === 'string') {
      return val.hyperlink.trim();
    }
  }
  return '';
}

export async function parseExcelFileToEquipment(
  file: File,
  startIndex: number
): Promise<EquipmentItem[]> {
  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheets = workbook.worksheets.filter((ws) => ws.rowCount > 0);
  if (worksheets.length === 0) return [];

  // Prioritize worksheet named "EQUIPOS", then "Inventario*", then the first worksheet
  const preferredWs =
    worksheets.find((ws) => ws.name.trim().toUpperCase() === 'EQUIPOS') ||
    worksheets.find((ws) => ws.name.toLowerCase().includes('equipos')) ||
    worksheets.find((ws) => ws.name.toLowerCase().includes('inventario')) ||
    worksheets[0];

  const extractRows = (ws: ExcelJS.Worksheet): string[][] => {
    const rows: string[][] = [];
    const maxCol = Math.max(ws.columnCount, ws.actualColumnCount || 0, 30);
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cols: string[] = [];
      for (let c = 1; c <= maxCol; c++) {
        cols.push(excelCellToString(row.getCell(c).value));
      }
      if (cols.some((v) => v !== '')) {
        rows.push(cols);
      }
    });
    return rows;
  };

  const isEquiposSheet = (ws: ExcelJS.Worksheet) =>
    ws.name.toLowerCase().includes('equipos');

  const primaryParsed = parseSpreadsheetRowsToEquipment(
    extractRows(preferredWs),
    startIndex,
    { preferEquiposPositional: isEquiposSheet(preferredWs) }
  );
  if (primaryParsed.length > 0) return primaryParsed;

  for (const ws of worksheets) {
    if (ws === preferredWs) continue;
    const parsed = parseSpreadsheetRowsToEquipment(extractRows(ws), startIndex, {
      preferEquiposPositional: isEquiposSheet(ws),
    });
    if (parsed.length > 0) return parsed;
  }

  return [];
}

export function normalizeSicalKey(raw: string): string {
  const clean = (raw || '').trim().toUpperCase();
  if (
    !clean ||
    clean === 'SIN CÓDIGO' ||
    clean === 'SIN CODIGO' ||
    clean === 'S/C' ||
    clean === 'SC' ||
    clean === 'N/A' ||
    clean === 'NA' ||
    clean === '-' ||
    clean === '—'
  ) {
    return '';
  }
  return clean;
}

export function normalizeSerieKey(raw: string): string {
  const clean = (raw || '').trim().toUpperCase();
  if (
    !clean ||
    clean === 'S/N' ||
    clean === 'SN' ||
    clean === 'SIN SERIE' ||
    clean === 'N/A' ||
    clean === 'NA' ||
    clean === '-' ||
    clean === '—'
  ) {
    return '';
  }
  return clean;
}

function findSingleMatchForImport(
  candidate: Pick<
    EquipmentItem,
    'indice' | 'codigoSical' | 'serie' | 'descripcion'
  >,
  existingItems: EquipmentItem[],
  claimedIds: Set<string>
): EquipmentItem | undefined {
  const available = existingItems.filter((eq) => !claimedIds.has(eq.id));
  const serieKey = normalizeSerieKey(candidate.serie);
  const sicalKey = normalizeSicalKey(candidate.codigoSical);
  const candidateIdx = Number(candidate.indice) || 0;
  const candidateDesc = normalizeSpreadsheetHeader(candidate.descripcion || '');

  // 1. First priority: match by N° de Serie (when incoming row has a valid serial number)
  if (serieKey && serieKey.length >= 2) {
    const serieMatches = available.filter(
      (eq) => normalizeSerieKey(eq.serie) === serieKey
    );
    if (serieMatches.length > 0) {
      if (sicalKey) {
        const exactSical = serieMatches.find(
          (eq) => normalizeSicalKey(eq.codigoSical) === sicalKey
        );
        if (exactSical) return exactSical;
      }
      if (candidateIdx > 0) {
        const exactIdx = serieMatches.find(
          (eq) => Number(eq.indice) === candidateIdx
        );
        if (exactIdx) return exactIdx;
      }
      return serieMatches[0];
    }
  }

  // 2. Second priority: match by ITEM (indice) + CODIGO SICAL
  if (candidateIdx > 0 && sicalKey) {
    const idxSicalMatches = available.filter(
      (eq) =>
        Number(eq.indice) === candidateIdx &&
        normalizeSicalKey(eq.codigoSical) === sicalKey
    );
    if (idxSicalMatches.length > 0) {
      const emptySerieMatch = idxSicalMatches.find(
        (eq) => !normalizeSerieKey(eq.serie)
      );
      return emptySerieMatch || idxSicalMatches[0];
    }
  }

  // 3. Third priority: match existing item with empty/'-' serie by Código SICAL (in row/indice order)
  if (sicalKey) {
    const emptySerieSameSical = available.find(
      (eq) =>
        normalizeSicalKey(eq.codigoSical) === sicalKey &&
        !normalizeSerieKey(eq.serie)
    );
    if (emptySerieSameSical) return emptySerieSameSical;

    if (!serieKey) {
      const sameSical = available.find(
        (eq) => normalizeSicalKey(eq.codigoSical) === sicalKey
      );
      if (sameSical) return sameSical;
    }
  }

  // 4. Fourth priority: match by Índice + Descripción when SICAL was absent or empty
  if (candidateIdx > 0 && candidateDesc) {
    const idxDescMatch = available.find(
      (eq) =>
        Number(eq.indice) === candidateIdx &&
        normalizeSpreadsheetHeader(eq.descripcion || '') === candidateDesc &&
        (!serieKey || !normalizeSerieKey(eq.serie))
    );
    if (idxDescMatch) return idxDescMatch;
  }

  return undefined;
}

export function matchImportedEquipmentList(
  importedItems: EquipmentItem[],
  existingItems: EquipmentItem[]
): Map<string, EquipmentItem> {
  const orderedExisting = [...existingItems].sort(
    (a, b) => (Number(a.indice) || 0) - (Number(b.indice) || 0)
  );
  const claimedIds = new Set<string>();
  const matches = new Map<string, EquipmentItem>();

  importedItems.forEach((incoming) => {
    const matched = findSingleMatchForImport(
      incoming,
      orderedExisting,
      claimedIds
    );
    if (matched) {
      claimedIds.add(matched.id);
      matches.set(incoming.id, matched);
    }
  });

  return matches;
}

export function findMatchingExistingEquipment(
  candidate: Pick<
    EquipmentItem,
    'indice' | 'codigoSical' | 'serie' | 'descripcion'
  >,
  existingItems: EquipmentItem[]
): EquipmentItem | undefined {
  return findSingleMatchForImport(
    candidate,
    existingItems,
    new Set<string>()
  );
}

export function normalizeDni(dni: string): string {
  return dni.trim().replace(/[\s.-]+/g, '');
}

export function dniMatches(a: string, b: string): boolean {
  const na = normalizeDni(a);
  const nb = normalizeDni(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const stripA = na.replace(/^0+/, '');
  const stripB = nb.replace(/^0+/, '');
  return stripA !== '' && stripA === stripB;
}

export function findByDni<T extends { dni: string }>(
  list: T[],
  inputDni: string
): T | undefined {
  const target = normalizeDni(inputDni);
  if (!target) return undefined;
  return (
    list.find((item) => normalizeDni(item.dni) === target) ||
    list.find((item) => dniMatches(item.dni, target))
  );
}

const PERSONNEL_HEADERS = [
  'DNI',
  'NOMBRE Y APELLIDO',
  'CARGO',
  'AREA',
  'ESTADO',
];

export function exportPersonnelToCSV(personnel: PersonnelMember[]): void {
  const rows = personnel.map((p) =>
    [p.dni, p.nombreApellido, p.cargo, p.area, p.estado]
      .map(escapeCSV)
      .join(',')
  );
  const csvContent = '\uFEFF' + [PERSONNEL_HEADERS.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const todayStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `base_personal_${todayStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadPersonnelTemplateCSV(): void {
  const sample = [
    '44891203',
    'JUAN PEREZ GOMEZ',
    'TECNICO INSTRUMENTISTA',
    'CALIBRACION',
    'ACTIVO',
  ]
    .map(escapeCSV)
    .join(',');
  const csvContent = '\uFEFF' + [PERSONNEL_HEADERS.join(','), sample].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'plantilla_base_personal.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface PersonnelColumnMap {
  hasHeader: boolean;
  dniCol: number;
  nombreCol: number;
  cargoCol: number;
  areaCol: number;
  estadoCol: number;
}

export interface ParsedPersonnelGrid {
  rawRows: string[][];
  suggestedMap: PersonnelColumnMap;
}

function normalizeHeaderCell(val: string): string {
  return val
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function parsePersonnelGrid(rawText: string): ParsedPersonnelGrid {
  const cleanText = rawText.replace(/^\uFEFF/, '').trim();
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return {
      rawRows: [],
      suggestedMap: {
        hasHeader: false,
        dniCol: 0,
        nombreCol: 1,
        cargoCol: 2,
        areaCol: 3,
        estadoCol: 4,
      },
    };
  }

  const delimiter = detectDelimiter(lines[0]);
  const rawRows = lines
    .map((line) => parseCSVLine(line, delimiter).map((c) => c.trim()))
    .filter((cols) => cols.some((c) => c !== ''));

  if (rawRows.length === 0) {
    return {
      rawRows: [],
      suggestedMap: {
        hasHeader: false,
        dniCol: 0,
        nombreCol: 1,
        cargoCol: 2,
        areaCol: 3,
        estadoCol: 4,
      },
    };
  }

  const firstNormalized = rawRows[0].map(normalizeHeaderCell);
  const hasHeader = firstNormalized.some(
    (h) =>
      h.includes('DNI') ||
      h.includes('DOCUMENTO') ||
      h.includes('NRO DOC') ||
      h.includes('NOMBRE') ||
      h.includes('APELLIDO') ||
      h.includes('TRABAJADOR') ||
      h.includes('CARGO') ||
      h.includes('PUESTO')
  );

  const findHeaderIdx = (...candidates: string[]): number => {
    for (const c of candidates) {
      const idx = firstNormalized.findIndex((h) => h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  if (hasHeader) {
    const dniCol = findHeaderIdx('DNI', 'DOCUMENTO', 'NRO DOC', 'DOC');
    const nombreCol = findHeaderIdx(
      'NOMBRE Y APELLIDO',
      'APELLIDOS Y NOMBRES',
      'NOMBRE',
      'APELLIDO',
      'TRABAJADOR',
      'PERSONAL'
    );
    const cargoCol = findHeaderIdx('CARGO', 'PUESTO', 'OCUPACION');
    const areaCol = findHeaderIdx(
      'AREA',
      'DEPARTAMENTO',
      'GERENCIA',
      'FRENTE',
      'PROYECTO'
    );
    const estadoCol = findHeaderIdx('ESTADO');

    const fallbackDni = dniCol !== -1 ? dniCol : 0;
    return {
      rawRows,
      suggestedMap: {
        hasHeader: true,
        dniCol: fallbackDni,
        nombreCol: nombreCol !== -1 ? nombreCol : fallbackDni + 1,
        cargoCol: cargoCol !== -1 ? cargoCol : fallbackDni + 2,
        areaCol: areaCol !== -1 ? areaCol : fallbackDni + 3,
        estadoCol,
      },
    };
  }

  // Smart content-based detection when pasted without headers
  const sample = rawRows.slice(0, Math.min(20, rawRows.length));
  const maxCols = Math.max(...sample.map((r) => r.length));

  let bestDniCol = 0;
  let bestDniScore = -1;
  for (let c = 0; c < maxCols; c++) {
    let score = 0;
    sample.forEach((row) => {
      const val = (row[c] || '').trim();
      if (/^\d{8}$/.test(val)) score += 4;
      else if (/^\d{7,9}$/.test(val)) score += 3;
      else if (/^\d{6,10}$/.test(val)) score += 1;
    });
    if (score > bestDniScore) {
      bestDniScore = score;
      bestDniCol = c;
    }
  }

  // Find likely Nombre column (multi-word alphabetic text)
  let bestNombreCol = bestDniCol + 1 < maxCols ? bestDniCol + 1 : 0;
  let bestNombreScore = -1;
  for (let c = 0; c < maxCols; c++) {
    if (c === bestDniCol) continue;
    let score = 0;
    sample.forEach((row) => {
      const val = (row[c] || '').trim();
      if (/[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(val) && !/^\d+$/.test(val)) {
        score += 1;
        if (val.includes(' ')) score += 3;
      }
    });
    if (score > bestNombreScore) {
      bestNombreScore = score;
      bestNombreCol = c;
    }
  }

  const afterNombreCols = Array.from({ length: maxCols }, (_, i) => i).filter(
    (c) => c > bestNombreCol && c !== bestDniCol
  );

  return {
    rawRows,
    suggestedMap: {
      hasHeader: false,
      dniCol: bestDniCol,
      nombreCol: bestNombreCol,
      cargoCol: afterNombreCols[0] ?? -1,
      areaCol: afterNombreCols[1] ?? -1,
      estadoCol: afterNombreCols[2] ?? -1,
    },
  };
}

export function buildPersonnelFromGrid(
  grid: ParsedPersonnelGrid,
  map: PersonnelColumnMap
): PersonnelMember[] {
  const dataRows = map.hasHeader ? grid.rawRows.slice(1) : grid.rawRows;
  return dataRows
    .map((cols, i) => {
      const dni =
        map.dniCol >= 0 && cols[map.dniCol] !== undefined
          ? cols[map.dniCol].trim()
          : '';
      const nombreApellido =
        map.nombreCol >= 0 && cols[map.nombreCol] !== undefined
          ? cols[map.nombreCol].trim()
          : '';
      if (!dni && !nombreApellido) return null;

      const cargo =
        map.cargoCol >= 0 && cols[map.cargoCol] !== undefined
          ? cols[map.cargoCol].trim()
          : '';
      const area =
        map.areaCol >= 0 && cols[map.areaCol] !== undefined
          ? cols[map.areaCol].trim()
          : '';
      const estadoRaw =
        map.estadoCol >= 0 && cols[map.estadoCol] !== undefined
          ? cols[map.estadoCol].trim().toUpperCase()
          : '';

      return {
        id: `per-imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        dni,
        nombreApellido: nombreApellido.toUpperCase(),
        cargo: cargo.toUpperCase(),
        area: area.toUpperCase(),
        estado: estadoRaw === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO',
      } satisfies PersonnelMember;
    })
    .filter((x): x is PersonnelMember => x !== null);
}

export function parsePersonnelData(rawText: string): PersonnelMember[] {
  const grid = parsePersonnelGrid(rawText);
  return buildPersonnelFromGrid(grid, grid.suggestedMap);
}


export type AvailabilityCode = 'DISPONIBLE' | 'ASIGNADO' | 'NO_DISPONIBLE';

export interface EquipmentAvailability {
  code: AvailabilityCode;
  label: string;
}

export function getEquipmentAvailability(
  item: EquipmentItem
): EquipmentAvailability {
  const isAssigned =
    item.dni.trim() !== '' || item.nombreApellido.trim() !== '';
  if (isAssigned) {
    return { code: 'ASIGNADO', label: 'Sin stock (Asignado)' };
  }
  if (isWarehouseLocation(item.ubicacionActual)) {
    return { code: 'DISPONIBLE', label: 'Disponible' };
  }
  return {
    code: 'NO_DISPONIBLE',
    label: `Sin stock (${item.ubicacionActual})`,
  };
}

export interface StockGroupSummary {
  key: string;
  descripcion: string;
  codigos: string[];
  totalUnidades: number;
  disponibles: number;
  asignados: number;
  enTransito: number;
  sinStock: boolean;
  items: EquipmentItem[];
  availableItems: EquipmentItem[];
}

export function getStockSummaryByEquipment(
  items: EquipmentItem[]
): StockGroupSummary[] {
  const map = new Map<string, EquipmentItem[]>();

  items.forEach((item) => {
    const key = (item.descripcion || item.codigoSical || 'SIN DESCRIPCION')
      .trim()
      .toUpperCase();
    const list = map.get(key) || [];
    list.push(item);
    map.set(key, list);
  });

  return Array.from(map.entries())
    .map(([key, groupItems]) => {
      const codigos = Array.from(
        new Set(groupItems.map((i) => i.codigoSical).filter(Boolean))
      );
      const availableItems = groupItems.filter(
        (i) => getEquipmentAvailability(i).code === 'DISPONIBLE'
      );
      const asignados = groupItems.filter(
        (i) => getEquipmentAvailability(i).code === 'ASIGNADO'
      ).length;
      const enTransito = groupItems.length - availableItems.length - asignados;

      return {
        key,
        descripcion: groupItems[0]?.descripcion || key,
        codigos,
        totalUnidades: groupItems.length,
        disponibles: availableItems.length,
        asignados,
        enTransito,
        sinStock: availableItems.length === 0,
        items: groupItems,
        availableItems,
      };
    })
    .sort((a, b) => a.descripcion.localeCompare(b.descripcion, 'es'));
}

export function exportAssignedReportToCSV(
  items: EquipmentItem[],
  filenamePrefix = 'reporte_equipos_asignados'
): void {
  const headers = [
    'DNI',
    'NOMBRE Y APELLIDO',
    'CARGO',
    'AREA',
    'FECHA DE ASIGNACION',
    'INDICE',
    'CODIGO SICAL',
    'DESCRIPCION DEL EQUIPO',
    'SERIE',
    'MARCA',
    'MODELO',
    'ESTADO ACTUAL',
    'VENCIMIENTO CALIBRACION',
    'DG (DIAS)',
    'CERTIFICADO',
    'UBICACIÓN ACTUAL',
    'GR DE ENVIO',
  ];

  const rows = items.map((item) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    return [
      item.dni,
      item.nombreApellido,
      item.cargo,
      item.area,
      formatDateDisplay(item.fechaAsignacion) === '—'
        ? ''
        : formatDateDisplay(item.fechaAsignacion),
      item.indice,
      item.codigoSical,
      item.descripcion,
      item.serie,
      item.marca,
      item.modelo,
      item.estadoActual,
      formatDateDisplay(item.vencimientoCalibracion) === '—'
        ? ''
        : formatDateDisplay(item.vencimientoCalibracion),
      dg === null ? '' : dg,
      item.certificado,
      item.ubicacionActual,
      item.grEnvio,
    ]
      .map(escapeCSV)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const todayStr = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.setAttribute('download', `${filenamePrefix}_${todayStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ResolvedAuditLogDisplay {
  codigoSical: string;
  serie: string;
  descripcion: string;
  custodianName: string;
  custodianDni: string;
  custodianDisplay: string;
}

function cleanAuditField(val?: string | null): string {
  const s = (val || '').trim();
  if (!s || s === '—' || s.toLowerCase() === 'custodio anterior') {
    return '';
  }
  return s;
}

function extractSerieFromDetails(details: string): string {
  // Match diff edit: Serie: "OLD" → "NEW"
  const diffMatch = details.match(
    /Serie:\s*"([^"]*)"\s*(?:→|->)\s*"([^"]*)"/i
  );
  if (diffMatch) {
    const nextVal = cleanAuditField(diffMatch[2]);
    if (nextVal) return nextVal;
    const prevVal = cleanAuditField(diffMatch[1]);
    if (prevVal) return prevVal;
  }

  // Match creation / deletion: · Serie: XYZ ·
  const directMatch = details.match(/Serie:\s*([^·|]+)/i);
  if (directMatch) {
    const val = cleanAuditField(directMatch[1]);
    if (val) return val;
  }

  return '';
}

function extractReturnCustodianFromDetails(details: string): {
  name: string;
  dni: string;
} {
  // Standard return log: "Devuelto al almacén desde NOMBRE (DNI: 12345678, Área: ...)"
  const stdMatch = details.match(
    /Devuelto al almac[eé]n desde\s+(.+?)\s*\(DNI:\s*([^,)]+)/i
  );
  if (stdMatch) {
    return {
      name: cleanAuditField(stdMatch[1]),
      dni: cleanAuditField(stdMatch[2]),
    };
  }

  // Fallback return text without DNI parens
  const simpleMatch = details.match(
    /Devuelto al almac[eé]n desde\s+([^·|(]+)/i
  );
  if (simpleMatch) {
    return {
      name: cleanAuditField(simpleMatch[1]),
      dni: '',
    };
  }

  // Inline edit clearing assignee: Responsable: "NOMBRE" → "—" | DNI: "12345678" → "—"
  const respDiff = details.match(
    /Responsable:\s*"([^"]*)"\s*(?:→|->)\s*"([^"]*)"/i
  );
  const dniDiff = details.match(/DNI:\s*"([^"]*)"\s*(?:→|->)\s*"([^"]*)"/i);
  return {
    name: respDiff ? cleanAuditField(respDiff[1]) : '',
    dni: dniDiff ? cleanAuditField(dniDiff[1]) : '',
  };
}

function extractAssignCustodianFromDetails(details: string): {
  name: string;
  dni: string;
} {
  // Standard assign log: "Asignado a NOMBRE (DNI: 12345678, Cargo: ...)"
  const stdMatch = details.match(
    /Asignado a\s+(.+?)\s*\(DNI:\s*([^,)]+)/i
  );
  if (stdMatch) {
    return {
      name: cleanAuditField(stdMatch[1]),
      dni: cleanAuditField(stdMatch[2]),
    };
  }

  // Inline edit setting/changing assignee: Responsable: "—" → "NOMBRE" | DNI: "—" → "12345678"
  const respDiff = details.match(
    /Responsable:\s*"([^"]*)"\s*(?:→|->)\s*"([^"]*)"/i
  );
  const dniDiff = details.match(/DNI:\s*"([^"]*)"\s*(?:→|->)\s*"([^"]*)"/i);
  return {
    name: respDiff ? cleanAuditField(respDiff[2]) : '',
    dni: dniDiff ? cleanAuditField(dniDiff[2]) : '',
  };
}

export function buildEquipmentLookupMaps(equipment: EquipmentItem[]): {
  byId: Map<string, EquipmentItem>;
  bySical: Map<string, EquipmentItem>;
} {
  const byId = new Map<string, EquipmentItem>();
  const bySical = new Map<string, EquipmentItem>();
  equipment.forEach((eq) => {
    if (eq.id) byId.set(eq.id, eq);
    const sical = (eq.codigoSical || '').trim().toUpperCase();
    if (sical && sical !== 'SIN CÓDIGO' && !bySical.has(sical)) {
      bySical.set(sical, eq);
    }
  });
  return { byId, bySical };
}

export function resolveAuditLogDisplay(
  log: AuditLogEntry,
  byId: Map<string, EquipmentItem>,
  bySical: Map<string, EquipmentItem>
): ResolvedAuditLogDisplay {
  const sicalRaw = (log.codigoSical || '').trim();
  const sicalKey = sicalRaw.toUpperCase();
  const isBulkCode =
    !sicalKey ||
    sicalKey === 'SIN CÓDIGO' ||
    sicalKey === 'CARGA MASIVA' ||
    sicalKey === 'VACIAMIENTO' ||
    sicalKey === 'DATOS EJEMPLO';

  const matched =
    (log.equipmentId ? byId.get(log.equipmentId) : undefined) ||
    (!isBulkCode ? bySical.get(sicalKey) : undefined);

  const codigoSical = sicalRaw || matched?.codigoSical?.trim() || '—';

  const serie =
    cleanAuditField(log.equipmentSerie) ||
    cleanAuditField(matched?.serie) ||
    extractSerieFromDetails(log.details) ||
    '—';

  const descripcion =
    cleanAuditField(log.equipmentDescription) ||
    cleanAuditField(matched?.descripcion) ||
    '—';

  let custodianName = '';
  let custodianDni = '';

  if (log.action === 'DEVOLUCION') {
    const parsed = extractReturnCustodianFromDetails(log.details);
    custodianName = cleanAuditField(log.custodianName) || parsed.name;
    custodianDni = cleanAuditField(log.custodianDni) || parsed.dni;
  } else if (log.action === 'ASIGNACION') {
    const parsed = extractAssignCustodianFromDetails(log.details);
    custodianName =
      cleanAuditField(log.custodianName) ||
      parsed.name ||
      cleanAuditField(matched?.nombreApellido);
    custodianDni =
      cleanAuditField(log.custodianDni) ||
      parsed.dni ||
      cleanAuditField(matched?.dni);
  } else {
    custodianName =
      cleanAuditField(matched?.nombreApellido) ||
      cleanAuditField(log.custodianName);
    custodianDni =
      cleanAuditField(matched?.dni) || cleanAuditField(log.custodianDni);
  }

  let custodianDisplay = '—';
  if (custodianName && custodianDni) {
    custodianDisplay = `${custodianName} (DNI: ${custodianDni})`;
  } else if (custodianName) {
    custodianDisplay = custodianName;
  } else if (custodianDni) {
    custodianDisplay = `DNI: ${custodianDni}`;
  }

  return {
    codigoSical,
    serie,
    descripcion,
    custodianName,
    custodianDni,
    custodianDisplay,
  };
}

