import React, { useState } from 'react';
import {
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Plus,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  EquipmentItem,
  EstadoActual,
  FrecuenciaCalibracion,
  PersonnelMember,
  UbicacionActual,
} from '../types/equipment';
import {
  computeExpirationDate,
  createEmptyEquipment,
  downloadEquipmentTemplateCSV,
  findByDni,
  inferEstado2,
  inferEstadoFromVencimiento,
  parseCSVToEquipment,
  PRIMARY_LOCATIONS,
} from '../utils/equipmentHelpers';
import { LocationField } from './LocationField';

interface ImportModalProps {
  nextIndex: number;
  personnel: PersonnelMember[];
  locationOptions?: string[];
  onClose: () => void;
  onImport: (items: EquipmentItem[], mode: 'append' | 'replace') => void;
}

type BulkTab = 'manual' | 'paste' | 'file';

export const ImportModal: React.FC<ImportModalProps> = ({
  nextIndex,
  personnel,
  locationOptions,
  onClose,
  onImport,
}) => {
  const effectiveLocations =
    locationOptions && locationOptions.length > 0
      ? locationOptions
      : [...PRIMARY_LOCATIONS];
  const [activeTab, setActiveTab] = useState<BulkTab>('manual');
  const [mode, setMode] = useState<'append' | 'replace'>('append');

  // File & Paste state
  const [parsedItems, setParsedItems] = useState<EquipmentItem[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [pasteText, setPasteText] = useState<string>('');
  const [error, setError] = useState<string>('');

  // Manual multi-row state (start with 3 empty rows ready to type)
  const [manualRows, setManualRows] = useState<EquipmentItem[]>(() => [
    createEmptyEquipment(nextIndex),
    createEmptyEquipment(nextIndex + 1),
    createEmptyEquipment(nextIndex + 2),
  ]);

  const activePersonnel = personnel.filter((p) => p.estado === 'ACTIVO');

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError('');

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || '');
        const items = parseCSVToEquipment(
          text,
          mode === 'replace' ? 1 : nextIndex
        );
        if (items.length === 0) {
          setError(
            'No se detectaron filas válidas. Verifica el formato del archivo CSV.'
          );
        }
        setParsedItems(items);
      } catch {
        setError('No se pudo leer el archivo CSV seleccionado.');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleParsePaste = (text: string) => {
    setPasteText(text);
    setError('');
    if (!text.trim()) {
      setParsedItems([]);
      return;
    }
    const items = parseCSVToEquipment(
      text,
      mode === 'replace' ? 1 : nextIndex
    );
    if (items.length === 0) {
      setError('No se detectaron filas válidas en el texto pegado.');
    }
    setParsedItems(items);
  };

  const addManualRows = (count: number) => {
    setManualRows((prev) => {
      const start =
        prev.length > 0
          ? Math.max(...prev.map((r) => r.indice)) + 1
          : nextIndex;
      const additions = Array.from({ length: count }, (_, idx) =>
        createEmptyEquipment(start + idx)
      );
      return [...prev, ...additions];
    });
  };

  const removeManualRow = (id: string) => {
    setManualRows((prev) => prev.filter((r) => r.id !== id));
  };

  const updateManualRow = <K extends keyof EquipmentItem>(
    id: string,
    field: K,
    value: EquipmentItem[K]
  ) => {
    setManualRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const updated = { ...row, [field]: value };
        if (field === 'dni') {
          const dniStr = String(value).trim();
          const personnelMatch = findByDni(personnel, dniStr);
          if (personnelMatch) {
            const today = new Date().toISOString().slice(0, 10);
            updated.nombreApellido = personnelMatch.nombreApellido;
            updated.cargo = personnelMatch.cargo;
            updated.area = personnelMatch.area;
            updated.fechaAsignacion = updated.fechaAsignacion || today;
          }
        }
        if (
          field === 'fechaCalibracion' ||
          field === 'frecuenciaCalibracion'
        ) {
          if (
            updated.fechaCalibracion &&
            updated.frecuenciaCalibracion !== 'NO APLICA'
          ) {
            const venc = computeExpirationDate(
              updated.fechaCalibracion,
              updated.frecuenciaCalibracion
            );
            const est = inferEstadoFromVencimiento(venc);
            updated.vencimientoCalibracion = venc;
            updated.estadoActual = est;
            updated.estadoActual2 = inferEstado2(est, updated.ubicacionActual);
          }
        }
        return updated;
      })
    );
  };

  const handleAssignPersonToRow = (rowId: string, personId: string) => {
    const person = personnel.find((p) => p.id === personId);
    const today = new Date().toISOString().slice(0, 10);
    setManualRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (!person) {
          return {
            ...row,
            dni: '',
            nombreApellido: '',
            cargo: '',
            area: '',
            fechaAsignacion: '',
          };
        }
        return {
          ...row,
          dni: person.dni,
          nombreApellido: person.nombreApellido,
          cargo: person.cargo,
          area: person.area,
          fechaAsignacion: row.fechaAsignacion || today,
        };
      })
    );
  };

  const validManualRows = manualRows.filter(
    (r) => r.codigoSical.trim() !== '' || r.descripcion.trim() !== ''
  );

  const itemsToImport =
    activeTab === 'manual' ? validManualRows : parsedItems;

  const handleConfirm = () => {
    if (itemsToImport.length === 0) return;
    onImport(itemsToImport, activeTab === 'manual' ? 'append' : mode);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-3 sm:p-5">
      <div className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-[#38bdf8]" />
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Carga Masiva e Importación de Equipos
              </h3>
              <p className="text-xs text-slate-400">
                Registra varios equipos a la vez en pantalla, pega filas desde
                Excel o importa un archivo CSV con las 30 columnas.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={downloadEquipmentTemplateCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>Descargar Plantilla (30 col.)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar modal"
              className="p-1.5 text-slate-400 hover:text-slate-100 rounded-md hover:bg-[#1e293b] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 py-2.5 bg-[#0b1120] border-b border-[#334155] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="inline-flex items-center gap-1 p-1 bg-[#1e293b] border border-[#334155] rounded-md">
            <button
              type="button"
              onClick={() => setActiveTab('manual')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'manual'
                  ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Ingreso Múltiple ({validManualRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('paste')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'paste'
                  ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>Pegar desde Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('file')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                activeTab === 'file'
                  ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Subir Archivo CSV</span>
            </button>
          </div>

          {activeTab !== 'manual' && (
            <div className="flex items-center gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="import-mode"
                  checked={mode === 'append'}
                  onChange={() => setMode('append')}
                />
                <span>Agregar al inventario actual</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="import-mode"
                  checked={mode === 'replace'}
                  onChange={() => setMode('replace')}
                />
                <span>Reemplazar inventario</span>
              </label>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {/* TAB 1: Manual Multi-Row Grid with all 30 fields */}
          {activeTab === 'manual' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-400">
                  Completa varias filas a la vez con todos los campos del
                  control. Desplaza horizontalmente la tabla para llenar guías,
                  personal asignado, certificado y coordenadas de almacén.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addManualRows(1)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded hover:bg-[#334155] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+1 Fila</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addManualRows(5)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded hover:bg-sky-300 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+5 Filas</span>
                  </button>
                </div>
              </div>

              <div className="border border-[#334155] bg-[#0f172a] rounded-lg overflow-x-auto grid-scroll">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="bg-[#0b1120] border-b border-[#334155] text-slate-300 font-semibold whitespace-nowrap">
                      <th className="px-2 py-2 w-10 text-center"></th>
                      <th className="px-2 py-2 min-w-[68px]">Índice</th>
                      <th className="px-2 py-2 min-w-[130px]">Código SICAL *</th>
                      <th className="px-2 py-2 min-w-[230px]">Descripción *</th>
                      <th className="px-2 py-2 min-w-[95px]">Tipo</th>
                      <th className="px-2 py-2 min-w-[75px]">Unidad</th>
                      <th className="px-2 py-2 min-w-[75px]">Cantidad</th>
                      <th className="px-2 py-2 min-w-[120px]">Serie</th>
                      <th className="px-2 py-2 min-w-[110px]">Marca</th>
                      <th className="px-2 py-2 min-w-[110px]">Modelo</th>
                      <th className="px-2 py-2 min-w-[120px]">Frec. Calib.</th>
                      <th className="px-2 py-2 min-w-[130px]">Fecha Calib.</th>
                      <th className="px-2 py-2 min-w-[130px]">Vencimiento</th>
                      <th className="px-2 py-2 min-w-[125px]">Estado Actual</th>
                      <th className="px-2 py-2 min-w-[170px]">Estado Actual 2</th>
                      <th className="px-2 py-2 min-w-[115px]">GR Envío</th>
                      <th className="px-2 py-2 min-w-[130px]">Fecha Envío</th>
                      <th className="px-2 py-2 min-w-[115px]">GR Recepción</th>
                      <th className="px-2 py-2 min-w-[130px]">Fecha Recep.</th>
                      <th className="px-2 py-2 min-w-[125px]">Ubicación</th>
                      <th className="px-2 py-2 min-w-[210px]">
                        Asignar Personal (Base)
                      </th>
                      <th className="px-2 py-2 min-w-[100px]">DNI</th>
                      <th className="px-2 py-2 min-w-[170px]">Nombre y Apellido</th>
                      <th className="px-2 py-2 min-w-[140px]">Cargo</th>
                      <th className="px-2 py-2 min-w-[140px]">Área</th>
                      <th className="px-2 py-2 min-w-[130px]">Fecha Asig.</th>
                      <th className="px-2 py-2 min-w-[140px]">N° Certificado</th>
                      <th className="px-2 py-2 min-w-[85px]">Contenedor</th>
                      <th className="px-2 py-2 min-w-[75px]">Estante</th>
                      <th className="px-2 py-2 min-w-[65px]">Letra</th>
                      <th className="px-2 py-2 min-w-[75px]">Columna</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {manualRows.map((row) => (
                      <tr key={row.id} className="hover:bg-[#1e293b]/70">
                        <td className="px-1.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeManualRow(row.id)}
                            aria-label="Quitar fila"
                            className="p-1 text-slate-400 hover:text-[#ef4444] rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="number"
                            value={row.indice}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'indice',
                                parseInt(e.target.value, 10) || 1
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8] text-right"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.codigoSical}
                            placeholder="8080-000-..."
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'codigoSical',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.descripcion}
                            placeholder="Descripción del equipo"
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'descripcion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.tipo}
                            onChange={(e) =>
                              updateManualRow(row.id, 'tipo', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.unidad}
                            onChange={(e) =>
                              updateManualRow(row.id, 'unidad', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8] text-center"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="number"
                            step="0.01"
                            value={row.cantidad}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'cantidad',
                                parseFloat(e.target.value) || 0
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8] text-right"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.serie}
                            placeholder="Serie"
                            onChange={(e) =>
                              updateManualRow(row.id, 'serie', e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.marca}
                            placeholder="Marca"
                            onChange={(e) =>
                              updateManualRow(row.id, 'marca', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.modelo}
                            placeholder="Modelo"
                            onChange={(e) =>
                              updateManualRow(row.id, 'modelo', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <select
                            value={row.frecuenciaCalibracion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'frecuenciaCalibracion',
                                e.target.value as FrecuenciaCalibracion
                              )
                            }
                            className="w-full px-2 py-1 border border-[#334155] rounded bg-[#0b1120] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value="ANUAL">ANUAL</option>
                            <option value="SEMESTRAL">SEMESTRAL</option>
                            <option value="TRIMESTRAL">TRIMESTRAL</option>
                            <option value="MENSUAL">MENSUAL</option>
                            <option value="NO APLICA">NO APLICA</option>
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="date"
                            value={row.fechaCalibracion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'fechaCalibracion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="date"
                            value={row.vencimientoCalibracion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'vencimientoCalibracion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <select
                            value={row.estadoActual}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'estadoActual',
                                e.target.value as EstadoActual
                              )
                            }
                            className="w-full px-2 py-1 border border-[#334155] rounded bg-[#0b1120] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value="POR CALIBRAR">POR CALIBRAR</option>
                            <option value="VIGENTE">VIGENTE</option>
                            <option value="VENCIDO">VENCIDO</option>
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.estadoActual2}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'estadoActual2',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.grEnvio}
                            onChange={(e) =>
                              updateManualRow(row.id, 'grEnvio', e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="date"
                            value={row.fechaEnvio}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'fechaEnvio',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.grRecepcion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'grRecepcion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="date"
                            value={row.fechaRecepcion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'fechaRecepcion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <LocationField
                            compact
                            ariaLabel="Ubicación"
                            value={row.ubicacionActual}
                            options={effectiveLocations}
                            onChange={(nextLoc) =>
                              updateManualRow(
                                row.id,
                                'ubicacionActual',
                                nextLoc as UbicacionActual
                              )
                            }
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <select
                            aria-label="Seleccionar trabajador"
                            value={
                              personnel.find((p) => p.dni === row.dni)?.id || ''
                            }
                            onChange={(e) =>
                              handleAssignPersonToRow(row.id, e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] rounded bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                          >
                            <option value="">-- Seleccionar personal --</option>
                            {activePersonnel.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.dni} · {p.nombreApellido}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.dni}
                            onChange={(e) =>
                              updateManualRow(row.id, 'dni', e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.nombreApellido}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'nombreApellido',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.cargo}
                            onChange={(e) =>
                              updateManualRow(row.id, 'cargo', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.area}
                            onChange={(e) =>
                              updateManualRow(row.id, 'area', e.target.value)
                            }
                            className="w-full px-2 py-1 border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="date"
                            value={row.fechaAsignacion}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'fechaAsignacion',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.certificado}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'certificado',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.contenedor}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'contenedor',
                                e.target.value
                              )
                            }
                            className="w-full px-2 py-1 font-mono text-center border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.estante}
                            onChange={(e) =>
                              updateManualRow(row.id, 'estante', e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono text-center border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.letra}
                            onChange={(e) =>
                              updateManualRow(
                                row.id,
                                'letra',
                                e.target.value.toUpperCase()
                              )
                            }
                            className="w-full px-2 py-1 font-mono text-center border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                        <td className="px-1.5 py-1.5">
                          <input
                            type="text"
                            value={row.columna}
                            onChange={(e) =>
                              updateManualRow(row.id, 'columna', e.target.value)
                            }
                            className="w-full px-2 py-1 font-mono text-center border border-[#334155] bg-[#0b1120] text-slate-100 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#38bdf8]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: Paste directly from Excel */}
          {activeTab === 'paste' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-300 leading-relaxed bg-[#0f172a] border border-[#334155] rounded-md p-3">
                Selecciona y copia tus filas directamente en Excel (con o sin la
                fila de encabezados) y pégalas aquí abajo. El sistema detecta
                automáticamente las tabulaciones y las 30 columnas del control.
              </div>

              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => handleParsePaste(e.target.value)}
                placeholder="Pega aquí las filas copiadas desde Excel (Ctrl+V)..."
                className="w-full p-3 text-xs font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-lg focus:outline-none focus:border-[#38bdf8]"
              />
            </div>
          )}

          {/* TAB 3: Upload CSV File */}
          {activeTab === 'file' && (
            <div className="space-y-4">
              <label className="block border-2 border-dashed border-[#334155] hover:border-[#38bdf8] bg-[#0f172a]/60 rounded-lg p-8 text-center cursor-pointer transition-colors">
                <Upload className="w-7 h-7 text-slate-400 mx-auto mb-2" />
                <span className="block text-sm font-medium text-slate-100">
                  {fileName || 'Haz clic para seleccionar un archivo CSV'}
                </span>
                <span className="block text-xs text-slate-400 mt-1">
                  Compatible con archivos CSV exportados desde Excel (coma o
                  punto y coma)
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {/* Error & Preview for Paste / File */}
          {activeTab !== 'manual' && error && (
            <div className="p-3 text-xs text-red-200 bg-[#ef4444]/10 border border-[#ef4444]/40 rounded">
              {error}
            </div>
          )}

          {activeTab !== 'manual' && parsedItems.length > 0 && (
            <div className="space-y-2">
              <div className="p-3 bg-[#10b981]/10 border border-[#10b981]/40 rounded text-xs text-emerald-200 flex items-center justify-between">
                <span>
                  Vista previa: <strong className="text-slate-100">{parsedItems.length}</strong> equipos
                  detectados y listos para importar.
                </span>
              </div>
              <div className="border border-[#334155] bg-[#0f172a] rounded-lg overflow-x-auto max-h-56">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#0b1120] border-b border-[#334155] text-slate-300">
                    <tr>
                      <th className="px-3 py-2">Índice</th>
                      <th className="px-3 py-2">Código SICAL</th>
                      <th className="px-3 py-2">Descripción</th>
                      <th className="px-3 py-2">Serie</th>
                      <th className="px-3 py-2">Marca</th>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2">Ubicación</th>
                      <th className="px-3 py-2">Responsable</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60 text-slate-200">
                    {parsedItems.slice(0, 20).map((item) => (
                      <tr key={item.id} className="hover:bg-[#1e293b]/60">
                        <td className="px-3 py-1.5 font-mono">{item.indice}</td>
                        <td className="px-3 py-1.5 font-mono text-[#38bdf8]">
                          {item.codigoSical || '—'}
                        </td>
                        <td className="px-3 py-1.5 truncate max-w-[220px]">
                          {item.descripcion || '—'}
                        </td>
                        <td className="px-3 py-1.5 font-mono">
                          {item.serie || '—'}
                        </td>
                        <td className="px-3 py-1.5">{item.marca || '—'}</td>
                        <td className="px-3 py-1.5">{item.estadoActual}</td>
                        <td className="px-3 py-1.5">{item.ubicacionActual}</td>
                        <td className="px-3 py-1.5">
                          {item.nombreApellido || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-slate-400">
            {activeTab === 'manual'
              ? `${validManualRows.length} filas listas (completa Código SICAL o Descripción para incluir la fila)`
              : `${parsedItems.length} registros listos para importar`}
          </span>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={itemsToImport.length === 0}
              onClick={handleConfirm}
              className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:bg-[#334155] disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              Confirmar Carga ({itemsToImport.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
