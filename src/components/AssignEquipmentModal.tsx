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
  inferEstado2,
} from '../utils/equipmentHelpers';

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
  ) => void;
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
  const [ubicacion, setUbicacion] = useState<UbicacionActual>(
    initialEquipment?.ubicacionActual === 'ALMACEN'
      ? 'OBRA'
      : initialEquipment?.ubicacionActual || 'OBRA'
  );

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
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEqId || (!dni.trim() && !nombreApellido.trim())) return;
    onConfirmAssign(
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
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-lg overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Asignar equipo al personal"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-blue-700" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Asignar Equipo al Personal
              </h3>
              <p className="text-xs text-slate-500">
                El equipo pasará a estado asignado (sin stock disponible en
                almacén).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Equipment selector */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Equipo a Asignar *
            </label>
            {initialEquipment ? (
              <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs">
                <div className="font-mono text-slate-500">
                  #{initialEquipment.indice} · {initialEquipment.codigoSical} ·
                  Serie: {initialEquipment.serie || '—'}
                </div>
                <div className="font-medium text-slate-900 mt-0.5">
                  {initialEquipment.descripcion}
                </div>
              </div>
            ) : (
              <select
                required
                value={selectedEqId}
                onChange={(e) => setSelectedEqId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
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
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>
                Stock en almacén de este equipo:{' '}
                <strong className="font-mono">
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
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Seleccionar desde Base de Personal
              </label>
              <select
                value={selectedPersonId}
                onChange={(e) => handleSelectPerson(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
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
              <label className="block text-xs font-medium text-slate-700 mb-1">
                DNI *
              </label>
              <input
                type="text"
                required
                value={dni}
                onChange={(e) => handleDniChange(e.target.value)}
                placeholder="Escribir DNI..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
              {existsInPersonnel && (
                <p className="text-[11px] text-emerald-700 mt-1">
                  Encontrado en Base de Personal
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Fecha de Asignación *
              </label>
              <input
                type="date"
                required
                value={fechaAsignacion}
                onChange={(e) => setFechaAsignacion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nombre y Apellido *
              </label>
              <input
                type="text"
                required
                value={nombreApellido}
                onChange={(e) => setNombreApellido(e.target.value)}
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
                value={cargo}
                onChange={(e) => setCargo(e.target.value)}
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
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="Ej. MONTAJE INDUSTRIAL"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ubicación Destino
              </label>
              <select
                value={ubicacion}
                onChange={(e) =>
                  setUbicacion(e.target.value as UbicacionActual)
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-md bg-white focus:outline-none focus:border-blue-600"
              >
                <option value="OBRA">OBRA</option>
                <option value="TALLER">TALLER</option>
                <option value="LABORATORIO">LABORATORIO</option>
                <option value="ALMACEN">ALMACEN (En custodia)</option>
              </select>
            </div>
          </div>

          {!existsInPersonnel && (dni.trim() !== '' || nombreApellido.trim() !== '') && (
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToPersonnel}
                onChange={(e) => setSaveToPersonnel(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Guardar este trabajador en la Base de Personal</span>
            </label>
          )}

          {selectedEquipment && (
            <div className="text-[11px] text-slate-500">
              Estado operativo resultante:{' '}
              <span className="font-medium text-slate-700">
                {inferEstado2(selectedEquipment.estadoActual, ubicacion)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!selectedEqId || (!dni.trim() && !nombreApellido.trim())}
              className="px-4 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 disabled:bg-slate-300 disabled:cursor-not-allowed"
            >
              Confirmar Asignación
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
