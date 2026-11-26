import React, { useEffect, useState } from 'react';
import {
  Calculator,
  Copy,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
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
  calculateDG,
  computeExpirationDate,
  findByDni,
  inferEstado2,
  inferEstadoFromVencimiento,
} from '../utils/equipmentHelpers';

interface EquipmentDrawerProps {
  item: EquipmentItem | null;
  isNew: boolean;
  personnel: PersonnelMember[];
  onClose: () => void;
  onSave: (item: EquipmentItem) => void;
  onDelete: (id: string) => void;
  onDuplicate: (item: EquipmentItem) => void;
  onQuickAddPerson: (person: PersonnelMember) => void;
}

type DrawerSection =
  | 'identificacion'
  | 'calibracion'
  | 'logistica'
  | 'personal'
  | 'almacen';

const SECTIONS: { id: DrawerSection; label: string }[] = [
  { id: 'identificacion', label: 'Identificación' },
  { id: 'calibracion', label: 'Calibración' },
  { id: 'logistica', label: 'Guías y Ubicación' },
  { id: 'personal', label: 'Asignación' },
  { id: 'almacen', label: 'Almacén' },
];

export const EquipmentDrawer: React.FC<EquipmentDrawerProps> = ({
  item,
  isNew,
  personnel,
  onClose,
  onSave,
  onDelete,
  onDuplicate,
  onQuickAddPerson,
}) => {
  const [form, setForm] = useState<EquipmentItem | null>(item);
  const [activeSection, setActiveSection] =
    useState<DrawerSection>('identificacion');
  const [showAllSections, setShowAllSections] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [wasAutoFilled, setWasAutoFilled] = useState(false);

  useEffect(() => {
    setForm(item);
    setConfirmDelete(false);
    setWasAutoFilled(false);
  }, [item]);

  if (!form) return null;

  const dg = calculateDG(form.vencimientoCalibracion);

  const updateField = <K extends keyof EquipmentItem>(
    field: K,
    value: EquipmentItem[K]
  ) => {
    setForm((prev) => (prev ? { ...prev, [field]: value } : null));
  };

  const handleAutoComputeCalibration = () => {
    if (!form.fechaCalibracion) return;
    const nextVenc = computeExpirationDate(
      form.fechaCalibracion,
      form.frecuenciaCalibracion
    );
    const nextEstado = inferEstadoFromVencimiento(nextVenc);
    const nextEstado2 = inferEstado2(nextEstado, form.ubicacionActual);
    setForm({
      ...form,
      vencimientoCalibracion: nextVenc,
      estadoActual: nextEstado,
      estadoActual2: nextEstado2,
    });
  };

  const handleClearAssignment = () => {
    setForm({
      ...form,
      dni: '',
      nombreApellido: '',
      cargo: '',
      area: '',
      fechaAsignacion: '',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(form);
  };

  const isVisible = (sec: DrawerSection) =>
    showAllSections || activeSection === sec;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/25"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? 'Nuevo equipo' : 'Detalle del equipo'}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
              <span>Ítem #{form.indice}</span>
              <span aria-hidden="true">·</span>
              <span>{form.codigoSical || 'Sin código SICAL'}</span>
              {dg !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      dg < 0
                        ? 'text-red-700 font-semibold'
                        : dg <= 30
                          ? 'text-amber-700 font-semibold'
                          : 'text-emerald-700 font-semibold'
                    }
                  >
                    DG: {dg > 0 ? `+${dg}` : dg} días
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mt-1 truncate">
              {isNew
                ? 'Registrar Nuevo Equipo'
                : form.descripcion || 'Detalle del Equipo'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={showAllSections}
                onClick={() => setActiveSection(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  !showAllSections && activeSection === s.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : showAllSections
                      ? 'text-slate-400 cursor-default'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={showAllSections}
              onChange={(e) => setShowAllSections(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Ver los 30 campos</span>
          </label>
        </div>

        {/* Form Body */}
        <form
          id="equipment-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-5 space-y-8"
        >
          {/* 1. Identificación */}
          {isVisible('identificacion') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  1. Identificación del Equipo
                </h3>
                <span className="text-xs text-slate-400">Campos 1–9</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Índice (Item N°)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.indice}
                    onChange={(e) =>
                      updateField('indice', parseInt(e.target.value, 10) || 1)
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código SICAL *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.codigoSical}
                    onChange={(e) => updateField('codigoSical', e.target.value)}
                    placeholder="Ej. 8080-000-0014"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Descripción del Equipo *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.descripcion}
                    onChange={(e) => updateField('descripcion', e.target.value)}
                    placeholder="Ej. MANOMETRO CON GLICERINA 0 - 3000 PSI"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tipo
                  </label>
                  <input
                    type="text"
                    value={form.tipo}
                    onChange={(e) => updateField('tipo', e.target.value)}
                    placeholder="BIENES"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unidad
                  </label>
                  <input
                    type="text"
                    value={form.unidad}
                    onChange={(e) => updateField('unidad', e.target.value)}
                    placeholder="UND"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cantidad
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={form.cantidad}
                    onChange={(e) =>
                      updateField('cantidad', parseFloat(e.target.value) || 0)
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Serie
                  </label>
                  <input
                    type="text"
                    value={form.serie}
                    onChange={(e) => updateField('serie', e.target.value)}
                    placeholder="Ej. 147-5166011"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Marca
                  </label>
                  <input
                    type="text"
                    value={form.marca}
                    onChange={(e) => updateField('marca', e.target.value)}
                    placeholder="Ej. MITUTOYO"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Modelo
                  </label>
                  <input
                    type="text"
                    value={form.modelo}
                    onChange={(e) => updateField('modelo', e.target.value)}
                    placeholder="Ej. WINTERS"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </section>
          )}

          {/* 2. Calibración */}
          {isVisible('calibracion') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  2. Calibración, Estado y Certificado
                </h3>
                <button
                  type="button"
                  onClick={handleAutoComputeCalibration}
                  disabled={!form.fechaCalibracion}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 disabled:text-slate-400 transition-colors"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Calcular vencimiento y estado</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Frecuencia de Calibración
                  </label>
                  <select
                    value={form.frecuenciaCalibracion}
                    onChange={(e) =>
                      updateField(
                        'frecuenciaCalibracion',
                        e.target.value as FrecuenciaCalibracion
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="ANUAL">ANUAL</option>
                    <option value="SEMESTRAL">SEMESTRAL</option>
                    <option value="TRIMESTRAL">TRIMESTRAL</option>
                    <option value="MENSUAL">MENSUAL</option>
                    <option value="NO APLICA">NO APLICA</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Calibración
                  </label>
                  <input
                    type="date"
                    value={form.fechaCalibracion}
                    onChange={(e) =>
                      updateField('fechaCalibracion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vencimiento de Calibración
                  </label>
                  <input
                    type="date"
                    value={form.vencimientoCalibracion}
                    onChange={(e) =>
                      updateField('vencimientoCalibracion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado Actual
                  </label>
                  <select
                    value={form.estadoActual}
                    onChange={(e) =>
                      updateField('estadoActual', e.target.value as EstadoActual)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="VIGENTE">VIGENTE</option>
                    <option value="POR CALIBRAR">POR CALIBRAR</option>
                    <option value="VENCIDO">VENCIDO</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado Actual 2 (Detalle Operativo)
                  </label>
                  <input
                    type="text"
                    value={form.estadoActual2}
                    onChange={(e) => updateField('estadoActual2', e.target.value)}
                    placeholder="Ej. PENDIENTE DE ENVIO A OBRA / VENCIDO EN ALMACEN"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    DG (Días Restantes)
                  </label>
                  <div className="px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-md text-slate-800">
                    {dg === null ? 'Sin fecha de vencimiento' : `${dg} días`}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    N° Certificado de Calibración
                  </label>
                  <input
                    type="text"
                    value={form.certificado}
                    onChange={(e) => updateField('certificado', e.target.value)}
                    placeholder="Ej. CERT-LAB-2026-0842"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </section>
          )}

          {/* 3. Guías y Ubicación */}
          {isVisible('logistica') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  3. Guías de Remisión y Ubicación Actual
                </h3>
                <span className="text-xs text-slate-400">Campos 15–19</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GR de Envío
                  </label>
                  <input
                    type="text"
                    value={form.grEnvio}
                    onChange={(e) => updateField('grEnvio', e.target.value)}
                    placeholder="Ej. 17700 o 000-011895"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Envío
                  </label>
                  <input
                    type="date"
                    value={form.fechaEnvio}
                    onChange={(e) => updateField('fechaEnvio', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    GR de Recepción
                  </label>
                  <input
                    type="text"
                    value={form.grRecepcion}
                    onChange={(e) => updateField('grRecepcion', e.target.value)}
                    placeholder="Ej. 000-141471"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Recepción
                  </label>
                  <input
                    type="date"
                    value={form.fechaRecepcion}
                    onChange={(e) =>
                      updateField('fechaRecepcion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ubicación Actual
                  </label>
                  <select
                    value={form.ubicacionActual}
                    onChange={(e) =>
                      updateField(
                        'ubicacionActual',
                        e.target.value as UbicacionActual
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                  >
                    <option value="ALMACEN">ALMACEN</option>
                    <option value="OBRA">OBRA</option>
                    <option value="LABORATORIO">LABORATORIO</option>
                    <option value="TALLER">TALLER</option>
                  </select>
                </div>
              </div>
            </section>
          )}

          {/* 4. Asignación de Personal */}
          {isVisible('personal') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  4. Asignación de Personal Responsable
                </h3>
                <div className="flex items-center gap-3">
                  {(form.dni || form.nombreApellido) &&
                    !personnel.some(
                      (p) =>
                        p.dni.trim() !== '' &&
                        p.dni.trim() === form.dni.trim()
                    ) && (
                      <button
                        type="button"
                        onClick={() =>
                          onQuickAddPerson({
                            id: `per-q-${Date.now()}`,
                            dni: form.dni.trim(),
                            nombreApellido: form.nombreApellido
                              .trim()
                              .toUpperCase(),
                            cargo: form.cargo.trim().toUpperCase(),
                            area: form.area.trim().toUpperCase(),
                            estado: 'ACTIVO',
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Guardar en Base de Personal</span>
                      </button>
                    )}
                  {(form.dni || form.nombreApellido) && (
                    <button
                      type="button"
                      onClick={handleClearAssignment}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-700 transition-colors"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span>Liberar asignación</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Quick select from company personnel directory */}
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                  <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                  <span>Seleccionar desde la Base de Personal</span>
                </label>
                <select
                  value={findByDni(personnel, form.dni)?.id || ''}
                  onChange={(e) => {
                    const selected = personnel.find(
                      (p) => p.id === e.target.value
                    );
                    if (!selected) return;
                    const today = new Date().toISOString().slice(0, 10);
                    setForm({
                      ...form,
                      dni: selected.dni,
                      nombreApellido: selected.nombreApellido,
                      cargo: selected.cargo,
                      area: selected.area,
                      fechaAsignacion: form.fechaAsignacion || today,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
                >
                  <option value="">
                    -- Elegir trabajador registrado ({personnel.filter((p) => p.estado === 'ACTIVO').length} activos) --
                  </option>
                  {personnel
                    .filter((p) => p.estado === 'ACTIVO')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.dni} — {p.nombreApellido} ({p.cargo || p.area || 'Personal'})
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    DNI
                  </label>
                  <input
                    type="text"
                    value={form.dni}
                    onChange={(e) => {
                      const nextDni = e.target.value;
                      const personnelMatch = findByDni(personnel, nextDni);
                      if (personnelMatch) {
                        const today = new Date().toISOString().slice(0, 10);
                        setWasAutoFilled(true);
                        setForm({
                          ...form,
                          dni: nextDni,
                          nombreApellido: personnelMatch.nombreApellido,
                          cargo: personnelMatch.cargo,
                          area: personnelMatch.area,
                          fechaAsignacion: form.fechaAsignacion || today,
                        });
                      } else if (wasAutoFilled) {
                        setWasAutoFilled(false);
                        setForm({
                          ...form,
                          dni: nextDni,
                          nombreApellido: '',
                          cargo: '',
                          area: '',
                        });
                      } else {
                        updateField('dni', nextDni);
                      }
                    }}
                    placeholder="Ej. 44891203"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                  {form.dni.trim() !== '' &&
                    (findByDni(personnel, form.dni) ? (
                      <p className="text-[11px] text-emerald-700 mt-1">
                        Trabajador encontrado en Base de Personal
                      </p>
                    ) : personnel.length > 0 ? (
                      <p className="text-[11px] text-slate-500 mt-1">
                        DNI no encontrado en Base de Personal
                      </p>
                    ) : null)}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de Asignación
                  </label>
                  <input
                    type="date"
                    value={form.fechaAsignacion}
                    onChange={(e) =>
                      updateField('fechaAsignacion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nombre y Apellido
                  </label>
                  <input
                    type="text"
                    value={form.nombreApellido}
                    onChange={(e) =>
                      updateField('nombreApellido', e.target.value)
                    }
                    placeholder="Ej. CARLOS MENDOZA RUIZ"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cargo
                  </label>
                  <input
                    type="text"
                    value={form.cargo}
                    onChange={(e) => updateField('cargo', e.target.value)}
                    placeholder="Ej. SUPERVISOR MECANICO"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Área
                  </label>
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => updateField('area', e.target.value)}
                    placeholder="Ej. MONTAJE INDUSTRIAL"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </section>
          )}

          {/* 5. Almacén */}
          {isVisible('almacen') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  5. Ubicación Física en Almacén
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  {form.contenedor || form.estante || form.letra || form.columna
                    ? `C${form.contenedor || '-'} · E${form.estante || '-'} · ${form.letra || '-'} · Col ${form.columna || '-'}`
                    : 'Sin coordenada'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contenedor
                  </label>
                  <input
                    type="text"
                    value={form.contenedor}
                    onChange={(e) => updateField('contenedor', e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 text-sm font-mono text-center border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estante
                  </label>
                  <input
                    type="text"
                    value={form.estante}
                    onChange={(e) => updateField('estante', e.target.value)}
                    placeholder="6"
                    className="w-full px-3 py-2 text-sm font-mono text-center border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Letra
                  </label>
                  <input
                    type="text"
                    value={form.letra}
                    onChange={(e) =>
                      updateField('letra', e.target.value.toUpperCase())
                    }
                    placeholder="A"
                    className="w-full px-3 py-2 text-sm font-mono text-center border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Columna
                  </label>
                  <input
                    type="text"
                    value={form.columna}
                    onChange={(e) => updateField('columna', e.target.value)}
                    placeholder="2"
                    className="w-full px-3 py-2 text-sm font-mono text-center border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>
            </section>
          )}
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          {!isNew ? (
            <div className="flex items-center gap-2">
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDelete(form.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
                  >
                    Confirmar eliminación
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(form)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicar</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="equipment-form"
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 transition-colors"
            >
              {isNew ? 'Registrar Equipo' : 'Guardar Cambios'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
