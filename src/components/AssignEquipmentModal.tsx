import React, { useMemo, useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import {
  EquipmentItem,
  PersonnelMember,
  UbicacionActual,
} from '../types/equipment';
import {
  findByDni,
  getEquipmentAvailability,
  getLocationOptions,
  inferEstado2,
} from '../utils/equipmentHelpers';
import { LocationField } from './LocationField';

export interface AssignmentDetails {
  dni: string;
  nombreApellido: string;
  cargo: string;
  area: string;
  saveToPersonnel?: boolean;
}

interface AssignEquipmentModalProps {
  /** Pre-selected equipment item (if initiated from an equipment row) */
  initialEquipment?: EquipmentItem | null;
  /** Pre-selected worker (if initiated from Base de Personal) */
  initialPerson?: PersonnelMember | null;
  allEquipment: EquipmentItem[];
  personnel: PersonnelMember[];
  onClose: () => void;
  onConfirmAssign: (
    equipmentId: string,
    assignee: AssignmentDetails,
    fechaAsignacion: string,
    ubicacion: UbicacionActual
  ) => void | Promise<boolean>;
}

export const AssignEquipmentModal: React.FC<AssignEquipmentModalProps> = ({
  initialEquipment,
  initialPerson,
  allEquipment,
  personnel,
  onClose,
  onConfirmAssign,
}) => {
  const availableEquipment = useMemo(
    () =>
      allEquipment.filter(
        (eq) =>
          getEquipmentAvailability(eq).code === 'DISPONIBLE' ||
          eq.id === initialEquipment?.id
      ),
    [allEquipment, initialEquipment]
  );

  const activePersonnel = useMemo(
    () => personnel.filter((p) => p.estado === 'ACTIVO'),
    [personnel]
  );

  const initialPersonObj =
    initialPerson ||
    personnel.find(
      (p) =>
        initialEquipment?.dni &&
        p.dni.trim() === initialEquipment.dni.trim()
    ) ||
    null;

  const [selectedEqId, setSelectedEqId] = useState<string>(
    initialEquipment?.id || availableEquipment[0]?.id || ''
  );
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    initialPersonObj?.id || ''
  );
  const [dni, setDni] = useState<string>(
    initialPersonObj?.dni || initialEquipment?.dni || ''
  );
  const [nombreApellido, setNombreApellido] = useState<string>(
    initialPersonObj?.nombreApellido || initialEquipment?.nombreApellido || ''
  );
  const [cargo, setCargo] = useState<string>(
    initialPersonObj?.cargo || initialEquipment?.cargo || ''
  );
  const [area, setArea] = useState<string>(
    initialPersonObj?.area || initialEquipment?.area || ''
  );
  const [saveToPersonnel, setSaveToPersonnel] = useState<boolean>(true);
  const [wasAutoFilled, setWasAutoFilled] = useState<boolean>(
    Boolean(initialPersonObj)
  );
  const [fechaAsignacion, setFechaAsignacion] = useState<string>(
    initialEquipment?.fechaAsignacion || new Date().toISOString().slice(0, 10)
  );
  const locationOptions = useMemo(
    () => getLocationOptions(allEquipment),
    [allEquipment]
  );

  const [ubicacion, setUbicacion] = useState<UbicacionActual>('ASIGNADO');

  const selectedEquipment = allEquipment.find((e) => e.id === selectedEqId);

  const existsInPersonnel = useMemo(
    () => Boolean(findByDni(personnel, dni)),
    [dni, personnel]
  );

  const stockInfo = useMemo(() => {
    if (!selectedEquipment) return null;
    const normDesc = selectedEquipment.descripcion.trim().toUpperCase();
    const sameGroup = allEquipment.filter(
      (e) => e.descripcion.trim().toUpperCase() === normDesc
    );
    const currentlyAvailable = sameGroup.filter(
      (e) => getEquipmentAvailability(e).code === 'DISPONIBLE'
    ).length;
    const isThisAlreadyAssigned =
      getEquipmentAvailability(selectedEquipment).code === 'ASIGNADO';
    const remainingAfter = isThisAlreadyAssigned
      ? currentlyAvailable
      : Math.max(0, currentlyAvailable - 1);

    return {
      total: sameGroup.length,
      currentlyAvailable,
      remainingAfter,
    };
  }, [selectedEquipment, allEquipment]);

  const handleDniChange = (nextDni: string) => {
    setDni(nextDni);
    const trimmed = nextDni.trim();
    if (!trimmed) {
      setSelectedPersonId('');
      if (wasAutoFilled) {
        setWasAutoFilled(false);
        setNombreApellido('');
        setCargo('');
        setArea('');
      }
      return;
    }

    setUbicacion('ASIGNADO');
    const personMatch = findByDni(activePersonnel, trimmed);
    if (personMatch) {
      setSelectedPersonId(personMatch.id);
      setWasAutoFilled(true);
      setNombreApellido(personMatch.nombreApellido);
      setCargo(personMatch.cargo);
      setArea(personMatch.area);
      return;
    }

    setSelectedPersonId('');
    if (wasAutoFilled) {
      setWasAutoFilled(false);
      setNombreApellido('');
      setCargo('');
      setArea('');
    }
  };

  const handleSelectPerson = (personId: string) => {
    setSelectedPersonId(personId);
    const person = activePersonnel.find((p) => p.id === personId);
    if (person) {
      setWasAutoFilled(true);
      setDni(person.dni);
      setNombreApellido(person.nombreApellido);
      setCargo(person.cargo);
      setArea(person.area);
      setUbicacion('ASIGNADO');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEqId || (!dni.trim() && !nombreApellido.trim())) return;
    const confirmed = await onConfirmAssign(
      selectedEqId,
      {
        dni: dni.trim(),
        nombreApellido: nombreApellido.trim().toUpperCase(),
        cargo: cargo.trim().toUpperCase(),
        area: area.trim().toUpperCase(),
        saveToPersonnel: !existsInPersonnel && saveToPersonnel,
      },
      fechaAsignacion,
      ubicacion
    );
    if (confirmed !== false) {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#1e293b] border border-[#334155] rounded-xl shadow-2xl w-full max-w-lg overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Asignar equipo al personal"
      >
        <div className="px-5 py-4 border-b border-[#334155] bg-[#0f172a] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#38bdf8]" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Asignar Equipo al Personal
              </h3>
              <p className="text-xs text-slate-400">
                El equipo pasará a estado asignado (sin stock disponible en
                almacén).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-[#1e293b] rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Equipment selector */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Equipo a Asignar *
            </label>
            {initialEquipment ? (
              <div className="px-3 py-2 bg-[#0f172a] border border-[#334155] rounded-md text-xs">
                <div className="font-mono text-slate-400">
                  #{initialEquipment.indice} · {initialEquipment.codigoSical} ·
                  Serie: {initialEquipment.serie || '—'}
                </div>
                <div className="font-medium text-slate-100 mt-0.5">
                  {initialEquipment.descripcion}
                </div>
              </div>
            ) : (
              <select
                required
                value={selectedEqId}
                onChange={(e) => setSelectedEqId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
              >
                <option value="">
                  -- Seleccionar equipo disponible en almacén (
                  {availableEquipment.length}) --
                </option>
                {availableEquipment.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.codigoSical} — {eq.descripcion} (Serie:{' '}
                    {eq.serie || 'S/N'})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Live Stock Impact Banner */}
          {stockInfo && (
            <div
              className={`px-3 py-2.5 rounded-md border text-xs flex items-center justify-between gap-2 ${
                stockInfo.remainingAfter === 0
                  ? 'bg-[#f59e0b]/10 border-[#f59e0b]/40 text-amber-200'
                  : 'bg-[#10b981]/10 border-[#10b981]/40 text-emerald-200'
              }`}
            >
              <span>
                Stock en almacén de este equipo:{' '}
                <strong className="font-mono text-slate-100">
                  {stockInfo.currentlyAvailable} / {stockInfo.total}
                </strong>
              </span>
              <span className="font-semibold">
                {stockInfo.remainingAfter === 0
                  ? 'Quedará SIN STOCK (0 disp.)'
                  : `Quedarán ${stockInfo.remainingAfter} disponibles`}
              </span>
            </div>
          )}

          {/* Optional quick pick from Base de Personal */}
          {activePersonnel.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Seleccionar desde Base de Personal
              </label>
              <select
                value={selectedPersonId}
                onChange={(e) => handleSelectPerson(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
              >
                <option value="">
                  -- Elegir trabajador ({activePersonnel.length} activos) o
                  escribir DNI abajo --
                </option>
                {activePersonnel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.dni} — {p.nombreApellido}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Worker fields (auto-filled on DNI match or editable directly) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                DNI *
              </label>
              <input
                type="text"
                required
                value={dni}
                onChange={(e) => handleDniChange(e.target.value)}
                placeholder="Escribir DNI..."
                className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
              {existsInPersonnel && (
                <p className="text-[11px] text-[#10b981] mt-1">
                  Encontrado en Base de Personal
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Fecha de Asignación *
              </label>
              <input
                type="date"
                required
                value={fechaAsignacion}
                onChange={(e) => setFechaAsignacion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Nombre y Apellido *
              </label>
              <input
                type="text"
                required
                value={nombreApellido}
                onChange={(e) => {
                  const nextNombre = e.target.value;
                  setNombreApellido(nextNombre);
                  if (nextNombre.trim() !== '') {
                    setUbicacion('ASIGNADO');
                  }
                }}
                placeholder="Ej. CARLOS MENDOZA RUIZ"
                className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Cargo
              </label>
              <input
                type="text"
                value={cargo}
                onChange={(e) => setCargo(e.target.value)}
                placeholder="Ej. SUPERVISOR MECANICO"
                className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Área
              </label>
              <input
                type="text"
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Ej. MONTAJE INDUSTRIAL"
                className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Ubicación Destino
              </label>
              <LocationField
                ariaLabel="Ubicación Destino"
                value={ubicacion}
                options={locationOptions}
                onChange={(nextLoc) =>
                  setUbicacion(nextLoc as UbicacionActual)
                }
                required
              />
            </div>
          </div>

          {!existsInPersonnel && (dni.trim() !== '' || nombreApellido.trim() !== '') && (
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToPersonnel}
                onChange={(e) => setSaveToPersonnel(e.target.checked)}
                className="rounded border-[#334155] bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
              />
              <span>Guardar este trabajador en la Base de Personal</span>
            </label>
          )}

          {selectedEquipment && (
            <div className="text-[11px] text-slate-400">
              Estado operativo resultante:{' '}
              <span className="font-medium text-slate-200">
                {inferEstado2(selectedEquipment.estadoActual, ubicacion)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#334155]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-[#0f172a] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!selectedEqId || (!dni.trim() && !nombreApellido.trim())}
              className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:bg-[#334155] disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
            >
              Confirmar Asignación
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
