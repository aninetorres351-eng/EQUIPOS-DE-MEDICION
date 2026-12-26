import ExcelJS from 'exceljs';
import {
  AuditLogEntry,
  BarcodeScanRecord,
  EquipmentItem,
  PersonnelMember,
} from '../types/equipment';
import {
  buildEquipmentLookupMaps,
  calculateDG,
  dniMatches,
  formatDateDisplay,
  getEquipmentAvailability,
  getLocationOptions,
  getStockSummaryByEquipment,
  isWarehouseLocation,
  resolveAuditLogDisplay,
} from './equipmentHelpers';

const COLORS = {
  navyBg: 'FF0F172A',
  headerBg: 'FF1E293B',
  subHeaderBg: 'FFF1F5F9',
  zebraBg: 'FFF8FAFC',
  white: 'FFFFFFFF',
  border: 'FFE2E8F0',
  textDark: 'FF0F172A',
  textMuted: 'FF475569',
  greenBg: 'FFECFDF5',
  greenText: 'FF065F46',
  amberBg: 'FFFFFBEB',
  amberText: 'FF92400E',
  redBg: 'FFFEF2F2',
  redText: 'FF991B1B',
  blueBg: 'FFEFF6FF',
  blueText: 'FF1E40AF',
};

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } },
};

function formatDateForExcel(isoDate: string): string {
  const formatted = formatDateDisplay(isoDate);
  return formatted === '—' ? '' : formatted;
}

function getTimestampStrings() {
  const now = new Date();
  const dateIso = now.toISOString().slice(0, 10);
  const display = now.toLocaleString('es-PE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  return { dateIso, display };
}

async function downloadWorkbook(
  workbook: ExcelJS.Workbook,
  filename: string
): Promise<void> {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function addReportBanner(
  ws: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  colCount: number
): number {
  const safeColCount = Math.max(2, colCount);

  const r1 = ws.addRow([title]);
  r1.height = 28;
  ws.mergeCells(1, 1, 1, safeColCount);
  const c1 = r1.getCell(1);
  c1.font = {
    name: 'Calibri',
    size: 13,
    bold: true,
    color: { argb: COLORS.white },
  };
  c1.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: COLORS.navyBg },
  };
  c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  const r2 = ws.addRow([subtitle]);
  r2.height = 20;
  ws.mergeCells(2, 1, 2, safeColCount);
  const c2 = r2.getCell(1);
  c2.font = {
    name: 'Calibri',
    size: 10,
    italic: true,
    color: { argb: COLORS.textMuted },
  };
  c2.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: COLORS.subHeaderBg },
  };
  c2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

  ws.addRow([]).height = 8;
  return 4; // Next row index is 4
}

function styleTableHeader(row: ExcelJS.Row): void {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: COLORS.white },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COLORS.headerBg },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.navyBg } },
      bottom: { style: 'medium', color: { argb: COLORS.navyBg } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });
}

function applySemanticBadge(
  cell: ExcelJS.Cell,
  kind: 'green' | 'amber' | 'red' | 'blue'
): void {
  const map = {
    green: { bg: COLORS.greenBg, text: COLORS.greenText },
    amber: { bg: COLORS.amberBg, text: COLORS.amberText },
    red: { bg: COLORS.redBg, text: COLORS.redText },
    blue: { bg: COLORS.blueBg, text: COLORS.blueText },
  }[kind];

  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: map.bg },
  };
  cell.font = {
    name: 'Calibri',
    size: 10,
    bold: true,
    color: { argb: map.text },
  };
  cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

function autoFitColumns(
  ws: ExcelJS.Worksheet,
  headerRowIdx: number,
  minWidth = 10,
  maxWidth = 42
): void {
  const colCount = ws.columnCount;
  for (let c = 1; c <= colCount; c++) {
    let maxLen = minWidth;
    ws.eachRow({ includeEmpty: false }, (row, rowNum) => {
      if (rowNum < headerRowIdx) return;
      const cell = row.getCell(c);
      const val = cell.value;
      if (val === null || val === undefined) return;
      const str = String(val);
      const longestLine = str
        .split('\n')
        .reduce((acc, line) => Math.max(acc, line.length), 0);
      if (longestLine + 3 > maxLen) {
        maxLen = longestLine + 3;
      }
    });
    ws.getColumn(c).width = Math.min(maxWidth, Math.max(minWidth, maxLen));
  }
}

const MASTER_HEADERS = [
  'ÍNDICE',
  'CÓDIGO SICAL',
  'DESCRIPCIÓN DEL EQUIPO',
  'DISPONIBILIDAD / STOCK',
  'TIPO',
  'UNIDAD',
  'CANTIDAD',
  'SERIE',
  'MARCA',
  'MODELO',
  'FRECUENCIA CALIBRACIÓN',
  'FECHA CALIBRACIÓN',
  'VENCIMIENTO CALIBRACIÓN',
  'DG (DÍAS)',
  'ESTADO ACTUAL',
  'ESTADO ACTUAL 2',
  'CERTIFICADO',
  'GR DE ENVÍO',
  'FECHA DE ENVÍO',
  'GR DE RECEPCIÓN',
  'FECHA DE RECEPCIÓN',
  'UBICACIÓN ACTUAL',
  'DNI',
  'NOMBRE Y APELLIDO',
  'CARGO',
  'ÁREA',
  'FECHA DE ASIGNACIÓN',
  'CONTENEDOR',
  'ESTANTE',
  'LETRA',
  'COLUMNA',
];

function populateMasterSheet(
  ws: ExcelJS.Worksheet,
  items: EquipmentItem[],
  bannerTitle: string,
  bannerSubtitle: string
): void {
  const headerRowIdx = addReportBanner(
    ws,
    bannerTitle,
    bannerSubtitle,
    MASTER_HEADERS.length
  );

  const headerRow = ws.addRow(MASTER_HEADERS);
  styleTableHeader(headerRow);

  items.forEach((item, idx) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    const avail = getEquipmentAvailability(item);
    const row = ws.addRow([
      item.indice,
      item.codigoSical || '',
      item.descripcion || '',
      avail.label,
      item.tipo || '',
      item.unidad || '',
      item.cantidad,
      item.serie || '',
      item.marca || '',
      item.modelo || '',
      item.frecuenciaCalibracion,
      formatDateForExcel(item.fechaCalibracion),
      formatDateForExcel(item.vencimientoCalibracion),
      dg === null ? 'SIN FECHA' : dg,
      item.estadoActual,
      item.estadoActual2 || '',
      item.certificado || '',
      item.grEnvio || '',
      formatDateForExcel(item.fechaEnvio),
      item.grRecepcion || '',
      formatDateForExcel(item.fechaRecepcion),
      item.ubicacionActual,
      item.dni || '',
      item.nombreApellido || '',
      item.cargo || '',
      item.area || '',
      formatDateForExcel(item.fechaAsignacion),
      item.contenedor || '',
      item.estante || '',
      item.letra || '',
      item.columna || '',
    ]);

    row.height = 21;
    const zebra = idx % 2 === 1;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (zebra) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = { vertical: 'middle', horizontal: 'left' };

      if (colNumber === 1 || colNumber === 7 || colNumber === 14) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
      if (colNumber === 7) {
        cell.numFmt = '0.00';
      }
      if (
        colNumber === 12 ||
        colNumber === 13 ||
        colNumber === 19 ||
        colNumber === 21 ||
        colNumber === 27
      ) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });

    // Availability badge (col 4)
    const availCell = row.getCell(4);
    if (avail.code === 'DISPONIBLE') {
      applySemanticBadge(availCell, 'green');
    } else if (avail.code === 'ASIGNADO') {
      applySemanticBadge(availCell, 'red');
    } else {
      applySemanticBadge(availCell, 'amber');
    }

    // Estado actual badge (col 15)
    const estadoCell = row.getCell(15);
    if (item.estadoActual === 'VIGENTE') {
      applySemanticBadge(estadoCell, 'green');
    } else if (item.estadoActual === 'POR CALIBRAR') {
      applySemanticBadge(estadoCell, 'amber');
    } else {
      applySemanticBadge(estadoCell, 'red');
    }

    // Ubicación color (col 22)
    const ubicCell = row.getCell(22);
    if (item.ubicacionActual === 'ALMACEN') {
      applySemanticBadge(ubicCell, 'green');
    } else if (item.ubicacionActual === 'OBRA') {
      applySemanticBadge(ubicCell, 'amber');
    } else {
      applySemanticBadge(ubicCell, 'blue');
    }
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: MASTER_HEADERS.length },
  };
  autoFitColumns(ws, headerRowIdx, 11, 44);
  ws.getColumn(3).width = 42;
  ws.getColumn(24).width = 30;
}

function populateAssignedSheet(
  ws: ExcelJS.Worksheet,
  assignedItems: EquipmentItem[],
  bannerTitle: string,
  bannerSubtitle: string
): void {
  const headers = [
    'DNI',
    'NOMBRE Y APELLIDO',
    'CARGO',
    'ÁREA',
    'FECHA DE ASIGNACIÓN',
    'ÍNDICE',
    'CÓDIGO SICAL',
    'DESCRIPCIÓN DEL EQUIPO',
    'SERIE',
    'MARCA',
    'MODELO',
    'TIPO',
    'UNIDAD',
    'CANTIDAD',
    'ESTADO ACTUAL',
    'FECHA CALIBRACIÓN',
    'VENCIMIENTO CALIBRACIÓN',
    'DG (DÍAS)',
    'CERTIFICADO',
    'UBICACIÓN ACTUAL',
    'GR DE ENVÍO',
    'FECHA DE ENVÍO',
    'CONTENEDOR',
    'ESTANTE',
    'LETRA',
    'COLUMNA',
  ];

  const headerRowIdx = addReportBanner(
    ws,
    bannerTitle,
    bannerSubtitle,
    headers.length
  );
  const headerRow = ws.addRow(headers);
  styleTableHeader(headerRow);

  const sorted = [...assignedItems].sort((a, b) => {
    const byName = (a.nombreApellido || '').localeCompare(
      b.nombreApellido || '',
      'es'
    );
    if (byName !== 0) return byName;
    return a.indice - b.indice;
  });

  sorted.forEach((item, idx) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    const row = ws.addRow([
      item.dni || '',
      item.nombreApellido || '',
      item.cargo || '',
      item.area || '',
      formatDateForExcel(item.fechaAsignacion),
      item.indice,
      item.codigoSical || '',
      item.descripcion || '',
      item.serie || '',
      item.marca || '',
      item.modelo || '',
      item.tipo || '',
      item.unidad || '',
      item.cantidad,
      item.estadoActual,
      formatDateForExcel(item.fechaCalibracion),
      formatDateForExcel(item.vencimientoCalibracion),
      dg === null ? 'SIN FECHA' : dg,
      item.certificado || '',
      item.ubicacionActual,
      item.grEnvio || '',
      formatDateForExcel(item.fechaEnvio),
      item.contenedor || '',
      item.estante || '',
      item.letra || '',
      item.columna || '',
    ]);

    row.height = 21;
    const zebra = idx % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (zebra) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      if (colNumber === 6 || colNumber === 14 || colNumber === 18) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
      if (colNumber === 14) cell.numFmt = '0.00';
      if (
        colNumber === 5 ||
        colNumber === 16 ||
        colNumber === 17 ||
        colNumber === 22
      ) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });

    const estadoCell = row.getCell(15);
    if (item.estadoActual === 'VIGENTE') applySemanticBadge(estadoCell, 'green');
    else if (item.estadoActual === 'POR CALIBRAR')
      applySemanticBadge(estadoCell, 'amber');
    else applySemanticBadge(estadoCell, 'red');
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 11, 42);
  ws.getColumn(2).width = 30;
  ws.getColumn(8).width = 40;
}

function populateStockSheet(
  ws: ExcelJS.Worksheet,
  items: EquipmentItem[],
  bannerTitle: string,
  bannerSubtitle: string
): void {
  const headers = [
    'DESCRIPCIÓN DEL EQUIPO',
    'CÓDIGOS SICAL',
    'TOTAL UNIDADES',
    'DISPONIBLES (ALMACÉN)',
    'ASIGNADOS (PERSONAL)',
    'EN TALLER / LAB',
    'ESTADO DE STOCK',
  ];

  const headerRowIdx = addReportBanner(
    ws,
    bannerTitle,
    bannerSubtitle,
    headers.length
  );
  const headerRow = ws.addRow(headers);
  styleTableHeader(headerRow);

  const stockGroups = getStockSummaryByEquipment(items);
  stockGroups.forEach((g, idx) => {
    const row = ws.addRow([
      g.descripcion,
      g.codigos.join(', '),
      g.totalUnidades,
      g.disponibles,
      g.asignados,
      g.enTransito,
      g.sinStock ? 'SIN STOCK' : 'DISPONIBLE',
    ]);
    row.height = 22;
    const zebra = idx % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (zebra) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber >= 3 && colNumber <= 6 ? 'right' : 'left',
        wrapText: colNumber === 2,
      };
    });

    const stockCell = row.getCell(7);
    applySemanticBadge(stockCell, g.sinStock ? 'red' : 'green');
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 14, 48);
  ws.getColumn(1).width = 44;
  ws.getColumn(2).width = 32;
}

function populatePersonnelSheet(
  ws: ExcelJS.Worksheet,
  personnel: PersonnelMember[],
  equipment: EquipmentItem[],
  bannerTitle: string,
  bannerSubtitle: string
): void {
  const headers = [
    'DNI',
    'NOMBRE Y APELLIDO',
    'CARGO',
    'ÁREA',
    'ESTADO',
    'EQUIPOS A CARGO',
    'DETALLE DE EQUIPOS ASIGNADOS',
  ];

  const headerRowIdx = addReportBanner(
    ws,
    bannerTitle,
    bannerSubtitle,
    headers.length
  );
  const headerRow = ws.addRow(headers);
  styleTableHeader(headerRow);

  personnel.forEach((p, idx) => {
    const personEquipment = equipment.filter((eq) =>
      p.dni.trim()
        ? dniMatches(eq.dni, p.dni)
        : eq.nombreApellido.trim().toUpperCase() ===
          p.nombreApellido.trim().toUpperCase()
    );

    const detailList = personEquipment
      .map(
        (eq) =>
          `[${eq.codigoSical || 'S/C'}] ${eq.descripcion}${
            eq.serie ? ` (Serie: ${eq.serie})` : ''
          }`
      )
      .join(' | ');

    const row = ws.addRow([
      p.dni,
      p.nombreApellido,
      p.cargo,
      p.area,
      p.estado,
      personEquipment.length,
      detailList || 'Sin equipos asignados',
    ]);

    row.height = personEquipment.length > 1 ? 30 : 22;
    const zebra = idx % 2 === 1;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (zebra) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 6 ? 'right' : 'left',
        wrapText: colNumber === 7,
      };
    });

    applySemanticBadge(row.getCell(5), p.estado === 'ACTIVO' ? 'green' : 'red');
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 12, 60);
  ws.getColumn(2).width = 34;
  ws.getColumn(7).width = 62;
}

/**
 * Generates a full multi-sheet Excel workbook (.xlsx) for reporting.
 */
export async function exportMasterEquipmentExcel(
  items: EquipmentItem[],
  personnel: PersonnelMember[],
  options?: {
    scopeLabel?: string;
    filenamePrefix?: string;
  }
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const scopeLabel =
    options?.scopeLabel || `Inventario completo (${items.length} equipos)`;
  const prefix = options?.filenamePrefix || 'reporte_control_equipos';

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  // Sheet 1: Resumen Gerencial
  const wsSummary = workbook.addWorksheet('Resumen Gerencial');
  addReportBanner(
    wsSummary,
    'REPORTE GENERAL — CONTROL DE EQUIPOS Y CALIBRACIÓN',
    `Generado el ${display} · Alcance: ${scopeLabel}`,
    4
  );

  const total = items.length;
  const disponibles = items.filter(
    (i) => getEquipmentAvailability(i).code === 'DISPONIBLE'
  ).length;
  const asignados = items.filter(
    (i) => getEquipmentAvailability(i).code === 'ASIGNADO'
  ).length;
  const enTransito = total - disponibles - asignados;
  const vigentes = items.filter((i) => i.estadoActual === 'VIGENTE').length;
  const porCalibrar = items.filter(
    (i) => i.estadoActual === 'POR CALIBRAR'
  ).length;
  const vencidos = items.filter((i) => i.estadoActual === 'VENCIDO').length;

  const kpiHeader = wsSummary.addRow([
    'INDICADOR DE CONTROL',
    'CANTIDAD',
    'PORCENTAJE',
    'OBSERVACIÓN',
  ]);
  styleTableHeader(kpiHeader);

  const pct = (n: number) => (total > 0 ? `${((n / total) * 100).toFixed(1)}%` : '0.0%');
  const kpiRows: [string, number, string, string, 'green' | 'amber' | 'red' | 'blue' | null][] = [
    ['Total de Equipos en Reporte', total, '100.0%', 'Universo incluido en el archivo', 'blue'],
    ['Disponibles en Almacén', disponibles, pct(disponibles), 'Listos para asignar a personal', 'green'],
    ['Asignados a Personal (Sin Stock)', asignados, pct(asignados), 'Equipos actualmente bajo custodia', 'red'],
    ['En Taller / Laboratorio / Tránsito', enTransito, pct(enTransito), 'No disponibles en almacén', 'amber'],
    ['Calibración Vigente', vigentes, pct(vigentes), 'Con certificado al día (> 30 días)', 'green'],
    ['Por Calibrar (Próximos 30 días / Sin fecha)', porCalibrar, pct(porCalibrar), 'Requiere programación de calibración', 'amber'],
    ['Calibración Vencida', vencidos, pct(vencidos), 'Fuera de vigencia — retirar o recalibrar', 'red'],
    ['Personal Registrado en Base', personnel.length, '—', 'Trabajadores activos/inactivos cargados', null],
  ];

  kpiRows.forEach(([label, count, percent, obs, badge], idx) => {
    const r = wsSummary.addRow([label, count, percent, obs]);
    r.height = 22;
    r.eachCell((cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        bold: colNumber === 1,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 2 ? 'right' : colNumber === 3 ? 'center' : 'left',
      };
    });
    if (badge) {
      applySemanticBadge(r.getCell(2), badge);
    }
  });

  wsSummary.addRow([]).height = 12;

  const ubicHeader = wsSummary.addRow([
    'DESGLOSE POR UBICACIÓN ACTUAL',
    'CANTIDAD',
    'PORCENTAJE',
    'ESTADO OPERATIVO',
  ]);
  styleTableHeader(ubicHeader);

  getLocationOptions(items).forEach((ubic, idx) => {
    const count = items.filter(
      (i) => i.ubicacionActual.trim().toUpperCase() === ubic
    ).length;
    const r = wsSummary.addRow([
      ubic,
      count,
      pct(count),
      isWarehouseLocation(ubic)
        ? 'Custodia interna en almacén'
        : ubic === 'ASIGNADO'
          ? 'Asignado a personal en campo / frente'
          : `Ubicado en ${ubic}`,
    ]);
      r.height = 21;
      r.eachCell((cell, colNumber) => {
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: colNumber === 1,
          color: { argb: COLORS.textDark },
        };
        cell.border = THIN_BORDER;
        if (idx % 2 === 1) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: COLORS.zebraBg },
          };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal:
            colNumber === 2 ? 'right' : colNumber === 3 ? 'center' : 'left',
        };
      });
    });

  wsSummary.getColumn(1).width = 42;
  wsSummary.getColumn(2).width = 16;
  wsSummary.getColumn(3).width = 16;
  wsSummary.getColumn(4).width = 44;

  // Sheet 2: Inventario Detallado (31 col.)
  const wsMaster = workbook.addWorksheet('Inventario Detallado');
  populateMasterSheet(
    wsMaster,
    items,
    'INVENTARIO MAESTRO DETALLADO (31 COLUMNAS)',
    `Generado el ${display} · Total registros: ${items.length}`
  );

  // Sheet 3: Equipos Asignados
  const assignedItems = items.filter(
    (i) => i.dni.trim() !== '' || i.nombreApellido.trim() !== ''
  );
  const wsAssigned = workbook.addWorksheet('Equipos Asignados');
  populateAssignedSheet(
    wsAssigned,
    assignedItems,
    'EQUIPOS ASIGNADOS AL PERSONAL',
    `Generado el ${display} · Total equipos bajo custodia: ${assignedItems.length}`
  );

  // Sheet 4: Stock por Equipo
  const wsStock = workbook.addWorksheet('Stock por Equipo');
  populateStockSheet(
    wsStock,
    items,
    'RESUMEN DE STOCK Y DISPONIBILIDAD POR EQUIPO',
    `Generado el ${display} · Tipos de equipos distintos: ${
      getStockSummaryByEquipment(items).length
    }`
  );

  // Sheet 5: Base de Personal
  if (personnel.length > 0) {
    const wsPers = workbook.addWorksheet('Base de Personal');
    populatePersonnelSheet(
      wsPers,
      personnel,
      items,
      'BASE DE DATOS DEL PERSONAL Y EQUIPOS A CARGO',
      `Generado el ${display} · Total trabajadores: ${personnel.length}`
    );
  }

  await downloadWorkbook(workbook, `${prefix}_${dateIso}.xlsx`);
}

/**
 * Generates a detailed Excel custody/assignment report (.xlsx) for workers.
 */
export async function exportAssignedReportExcel(
  assignedItems: EquipmentItem[],
  options?: {
    workerTitle?: string;
    filenamePrefix?: string;
  }
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  const title = options?.workerTitle
    ? `CARGO DE EQUIPOS ASIGNADOS — ${options.workerTitle}`
    : 'REPORTE DETALLADO DE EQUIPOS ASIGNADOS POR TRABAJADOR';

  const wsDetail = workbook.addWorksheet('Detalle de Equipos');
  populateAssignedSheet(
    wsDetail,
    assignedItems,
    title,
    `Generado el ${display} · Total equipos incluidos: ${assignedItems.length}`
  );

  // Sheet 2: Resumen agrupado por trabajador
  const wsGrouped = workbook.addWorksheet('Resumen por Trabajador');
  const groupHeaders = [
    'DNI',
    'NOMBRE Y APELLIDO',
    'CARGO',
    'ÁREA',
    'CANTIDAD DE EQUIPOS',
    'DETALLE DE EQUIPOS A CARGO',
  ];
  const headerRowIdx = addReportBanner(
    wsGrouped,
    'RESUMEN AGRUPADO POR TRABAJADOR',
    `Generado el ${display}`,
    groupHeaders.length
  );
  styleTableHeader(wsGrouped.addRow(groupHeaders));

  const grouped = new Map<
    string,
    {
      dni: string;
      nombre: string;
      cargo: string;
      area: string;
      items: EquipmentItem[];
    }
  >();

  assignedItems.forEach((eq) => {
    const key =
      eq.dni.trim() || eq.nombreApellido.trim().toUpperCase() || 'SIN_DNI';
    const existing = grouped.get(key);
    if (existing) {
      existing.items.push(eq);
    } else {
      grouped.set(key, {
        dni: eq.dni,
        nombre: eq.nombreApellido,
        cargo: eq.cargo,
        area: eq.area,
        items: [eq],
      });
    }
  });

  Array.from(grouped.values())
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
    .forEach((g, idx) => {
      const summaryText = g.items
        .map(
          (eq) =>
            `[${eq.codigoSical || 'S/C'}] ${eq.descripcion}${
              eq.serie ? ` · Serie: ${eq.serie}` : ''
            }`
        )
        .join('\n');
      const r = wsGrouped.addRow([
        g.dni,
        g.nombre,
        g.cargo,
        g.area,
        g.items.length,
        summaryText,
      ]);
      r.height = Math.max(22, g.items.length * 15);
      r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = {
          name: 'Calibri',
          size: 10,
          color: { argb: COLORS.textDark },
        };
        cell.border = THIN_BORDER;
        if (idx % 2 === 1) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: COLORS.zebraBg },
          };
        }
        cell.alignment = {
          vertical: 'middle',
          horizontal: colNumber === 5 ? 'right' : 'left',
          wrapText: colNumber === 6,
        };
      });
    });

  wsGrouped.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  wsGrouped.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: groupHeaders.length },
  };
  autoFitColumns(wsGrouped, headerRowIdx, 14, 62);
  wsGrouped.getColumn(2).width = 32;
  wsGrouped.getColumn(6).width = 60;

  const prefix = options?.filenamePrefix || 'reporte_equipos_asignados';
  await downloadWorkbook(workbook, `${prefix}_${dateIso}.xlsx`);
}

/**
 * Generates a Calibration priority report (.xlsx).
 */
export async function exportCalibrationReportExcel(
  items: EquipmentItem[]
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  const sorted = [...items].sort((a, b) => {
    const dgA = calculateDG(a.vencimientoCalibracion);
    const dgB = calculateDG(b.vencimientoCalibracion);
    if (dgA === null && dgB === null) return a.indice - b.indice;
    if (dgA === null) return -1;
    if (dgB === null) return 1;
    return dgA - dgB;
  });

  const headers = [
    'ÍNDICE',
    'CÓDIGO SICAL',
    'DESCRIPCIÓN DEL EQUIPO',
    'SERIE',
    'MARCA',
    'MODELO',
    'FRECUENCIA',
    'FECHA CALIBRACIÓN',
    'VENCIMIENTO CALIBRACIÓN',
    'DG (DÍAS)',
    'ESTADO ACTUAL',
    'ESTADO ACTUAL 2',
    'CERTIFICADO',
    'UBICACIÓN ACTUAL',
    'RESPONSABLE (DNI)',
    'RESPONSABLE (NOMBRE)',
    'ÁREA',
  ];

  const ws = workbook.addWorksheet('Control de Calibraciones');
  const headerRowIdx = addReportBanner(
    ws,
    'REPORTE DE CALIBRACIONES Y VENCIMIENTOS (ORDENADO POR PRIORIDAD DG)',
    `Generado el ${display} · Total equipos evaluados: ${sorted.length}`,
    headers.length
  );
  styleTableHeader(ws.addRow(headers));

  sorted.forEach((item, idx) => {
    const dg = calculateDG(item.vencimientoCalibracion);
    const row = ws.addRow([
      item.indice,
      item.codigoSical,
      item.descripcion,
      item.serie,
      item.marca,
      item.modelo,
      item.frecuenciaCalibracion,
      formatDateForExcel(item.fechaCalibracion),
      formatDateForExcel(item.vencimientoCalibracion),
      dg === null ? 'SIN FECHA' : dg,
      item.estadoActual,
      item.estadoActual2,
      item.certificado,
      item.ubicacionActual,
      item.dni,
      item.nombreApellido,
      item.area,
    ]);
    row.height = 21;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 1 || colNumber === 10
            ? 'right'
            : colNumber === 8 || colNumber === 9
              ? 'center'
              : 'left',
      };
    });

    const estadoCell = row.getCell(11);
    if (item.estadoActual === 'VIGENTE') applySemanticBadge(estadoCell, 'green');
    else if (item.estadoActual === 'POR CALIBRAR')
      applySemanticBadge(estadoCell, 'amber');
    else applySemanticBadge(estadoCell, 'red');
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 12, 44);
  ws.getColumn(3).width = 42;

  await downloadWorkbook(workbook, `reporte_calibraciones_${dateIso}.xlsx`);
}

/**
 * Generates a Stock & Warehouse physical location report (.xlsx).
 */
export async function exportWarehouseReportExcel(
  items: EquipmentItem[]
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  const wsStock = workbook.addWorksheet('Stock por Equipo');
  populateStockSheet(
    wsStock,
    items,
    'REPORTE DE STOCK Y DISPONIBILIDAD EN ALMACÉN',
    `Generado el ${display} · Total equipos: ${items.length}`
  );

  const wsLoc = workbook.addWorksheet('Ubicación Física');
  const locHeaders = [
    'ÍNDICE',
    'CÓDIGO SICAL',
    'DESCRIPCIÓN DEL EQUIPO',
    'SERIE',
    'DISPONIBILIDAD / STOCK',
    'UBICACIÓN ACTUAL',
    'CONTENEDOR',
    'ESTANTE',
    'LETRA',
    'COLUMNA',
    'DNI CUSTODIO',
    'NOMBRE CUSTODIO',
  ];
  const headerRowIdx = addReportBanner(
    wsLoc,
    'LOCALIZACIÓN FÍSICA EN ALMACÉN Y CUSTODIA',
    `Generado el ${display}`,
    locHeaders.length
  );
  styleTableHeader(wsLoc.addRow(locHeaders));

  items.forEach((item, idx) => {
    const avail = getEquipmentAvailability(item);
    const r = wsLoc.addRow([
      item.indice,
      item.codigoSical,
      item.descripcion,
      item.serie,
      avail.label,
      item.ubicacionActual,
      item.contenedor,
      item.estante,
      item.letra,
      item.columna,
      item.dni,
      item.nombreApellido,
    ]);
    r.height = 21;
    r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 1 ? 'right' : 'left',
      };
    });

    const availCell = r.getCell(5);
    if (avail.code === 'DISPONIBLE') applySemanticBadge(availCell, 'green');
    else if (avail.code === 'ASIGNADO') applySemanticBadge(availCell, 'red');
    else applySemanticBadge(availCell, 'amber');
  });

  wsLoc.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  wsLoc.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: locHeaders.length },
  };
  autoFitColumns(wsLoc, headerRowIdx, 12, 42);
  wsLoc.getColumn(3).width = 42;

  await downloadWorkbook(workbook, `reporte_stock_almacen_${dateIso}.xlsx`);
}

/**
 * Generates a detailed Personnel Excel workbook (.xlsx).
 */
export async function exportPersonnelExcel(
  personnel: PersonnelMember[],
  equipment: EquipmentItem[]
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  const wsPers = workbook.addWorksheet('Base de Personal');
  populatePersonnelSheet(
    wsPers,
    personnel,
    equipment,
    'BASE DE DATOS DEL PERSONAL Y EQUIPOS A CARGO',
    `Generado el ${display} · Total trabajadores: ${personnel.length}`
  );

  const assignedItems = equipment.filter(
    (i) => i.dni.trim() !== '' || i.nombreApellido.trim() !== ''
  );
  if (assignedItems.length > 0) {
    const wsAssigned = workbook.addWorksheet('Equipos Asignados');
    populateAssignedSheet(
      wsAssigned,
      assignedItems,
      'DETALLE DE EQUIPOS ASIGNADOS AL PERSONAL',
      `Generado el ${display} · Total equipos asignados: ${assignedItems.length}`
    );
  }

  await downloadWorkbook(workbook, `base_personal_${dateIso}.xlsx`);
}

/**
 * Generates a formatted Audit Trail (Historial de Movimientos) Excel workbook (.xlsx).
 */
export async function exportAuditLogsExcel(
  logs: AuditLogEntry[],
  scopeLabel = 'Todos los movimientos',
  equipment: EquipmentItem[] = []
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Control de Equipos y Calibración';
  workbook.created = new Date();

  const { byId, bySical } = buildEquipmentLookupMaps(equipment);

  const ws = workbook.addWorksheet('Historial de Movimientos');
  const headers = [
    'FECHA Y HORA',
    'USUARIO',
    'CORREO',
    'ACCIÓN',
    'CÓDIGO SICAL',
    'N° DE SERIE',
    'DESCRIPCIÓN DEL EQUIPO',
    'QUIÉN LO DEVUELVE / ASIGNADO A',
    'DETALLE DEL CAMBIO',
  ];

  const headerRowIdx = addReportBanner(
    ws,
    'HISTORIAL DE MOVIMIENTOS Y AUDITORÍA — SEPCON',
    `Generado el ${display} · Filtro: ${scopeLabel} · Registros: ${logs.length}`,
    headers.length
  );
  styleTableHeader(ws.addRow(headers));

  logs.forEach((log, idx) => {
    const dt = new Date(log.timestampIso);
    const formattedDate = Number.isNaN(dt.getTime())
      ? log.timestampIso
      : dt.toLocaleString('es-PE', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

    const resolved = resolveAuditLogDisplay(log, byId, bySical);

    const row = ws.addRow([
      formattedDate,
      log.actorName,
      log.actorEmail,
      log.action,
      resolved.codigoSical,
      resolved.serie,
      resolved.descripcion,
      resolved.custodianDisplay,
      log.details,
    ]);
    row.height = 24;

    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal: 'left',
        wrapText: true,
      };
    });

    const actionCell = row.getCell(4);
    if (log.action === 'CREACION' || log.action === 'DEVOLUCION') {
      applySemanticBadge(actionCell, 'green');
    } else if (log.action === 'CALIBRACION' || log.action === 'ASIGNACION') {
      applySemanticBadge(actionCell, 'blue');
    } else if (log.action === 'ELIMINACION') {
      applySemanticBadge(actionCell, 'red');
    } else {
      applySemanticBadge(actionCell, 'amber');
    }
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 14, 52);
  ws.getColumn(1).width = 22;
  ws.getColumn(6).width = 20;
  ws.getColumn(7).width = 36;
  ws.getColumn(8).width = 32;
  ws.getColumn(9).width = 56;

  await downloadWorkbook(workbook, `historial_movimientos_${dateIso}.xlsx`);
}

export async function exportBarcodeVerificationExcel(
  records: BarcodeScanRecord[]
): Promise<void> {
  const { dateIso, display } = getTimestampStrings();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SEPCON - Control de Equipos y Calibración';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('Conteo Pistoleo');
  const headers = [
    'N°',
    'Hora de Escaneo',
    'Código Escaneado',
    'Resultado',
    'Sección',
    'Código SICAL',
    'N° de Serie',
    'Descripción del Equipo',
    'Marca / Modelo',
    'Ubicación Anterior',
    'Nueva Ubicación',
    'Estado Calibración',
    'Vencimiento',
    'Responsable',
  ];

  const foundCount = records.filter((r) => r.status === 'FOUND').length;
  const updatedCount = records.filter((r) => r.locationUpdated).length;
  const missingCount = records.length - foundCount;

  const headerRowIdx = addReportBanner(
    ws,
    'VERIFICACIÓN / PISTOLEO — CONTEO DE SESIÓN',
    `Generado: ${display}  |  Total únicos verificados: ${foundCount}  |  Ubicaciones actualizadas: ${updatedCount}  |  No registrados: ${missingCount}`,
    headers.length
  );
  styleTableHeader(ws.addRow(headers));

  records.forEach((rec, idx) => {
    const dt = new Date(rec.scannedAtIso);
    const timeStr = Number.isNaN(dt.getTime())
      ? rec.scannedAtIso
      : dt.toLocaleTimeString('es-PE', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

    const isFound = rec.status === 'FOUND';
    const sectionText = !isFound
      ? '—'
      : rec.seccion === 'PIPING'
        ? 'Equipos Piping'
        : 'Inventario Maestro';
    const brandModel = isFound
      ? [rec.marca, rec.modelo].filter(Boolean).join(' / ') || '—'
      : '—';
    const vencimiento =
      isFound && rec.vencimientoCalibracion
        ? formatDateForExcel(rec.vencimientoCalibracion) || '—'
        : '—';
    const responsable = isFound
      ? rec.releasedFromAssignment
        ? `Liberado a stock (antes: ${rec.previousResponsable || 'Asignado'})`
        : rec.responsable
          ? rec.dniResponsable
            ? `${rec.responsable} (${rec.dniResponsable})`
            : rec.responsable
          : 'En stock / Sin asignar'
      : '—';

    const row = ws.addRow([
      idx + 1,
      timeStr,
      rec.scannedCode,
      isFound ? 'VERIFICADO' : 'NO REGISTRADO',
      sectionText,
      isFound ? rec.codigoSical || '—' : '—',
      isFound ? rec.serie || '—' : '—',
      isFound ? rec.descripcion || '—' : 'No encontrado en sistema',
      brandModel,
      isFound ? rec.ubicacionAnterior || rec.ubicacionActual || '—' : '—',
      isFound ? rec.ubicacionNueva || rec.ubicacionActual || '—' : '—',
      isFound ? rec.estadoActual || '—' : 'NO REGISTRADO',
      vencimiento,
      responsable,
    ]);
    row.height = 22;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = {
        name: 'Calibri',
        size: 10,
        color: { argb: COLORS.textDark },
      };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: COLORS.zebraBg },
        };
      }
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          colNumber === 1 ||
          colNumber === 2 ||
          colNumber === 4 ||
          colNumber === 10 ||
          colNumber === 11 ||
          colNumber === 12 ||
          colNumber === 13
            ? 'center'
            : 'left',
        wrapText: colNumber === 8 || colNumber === 14,
      };
    });

    const resultCell = row.getCell(4);
    applySemanticBadge(resultCell, isFound ? 'green' : 'red');

    if (isFound && rec.locationUpdated) {
      applySemanticBadge(row.getCell(11), 'blue');
    }

    const statusCell = row.getCell(12);
    if (!isFound || rec.estadoActual === 'VENCIDO') {
      applySemanticBadge(statusCell, 'red');
    } else if (rec.estadoActual === 'POR CALIBRAR') {
      applySemanticBadge(statusCell, 'amber');
    } else if (rec.estadoActual === 'VIGENTE') {
      applySemanticBadge(statusCell, 'green');
    }
  });

  ws.views = [{ state: 'frozen', ySplit: headerRowIdx }];
  ws.autoFilter = {
    from: { row: headerRowIdx, column: 1 },
    to: { row: headerRowIdx, column: headers.length },
  };
  autoFitColumns(ws, headerRowIdx, 10, 48);
  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 16;
  ws.getColumn(3).width = 22;
  ws.getColumn(8).width = 38;
  ws.getColumn(10).width = 18;
  ws.getColumn(11).width = 18;
  ws.getColumn(14).width = 32;

  await downloadWorkbook(workbook, `verificacion_pistoleo_${dateIso}.xlsx`);
}
