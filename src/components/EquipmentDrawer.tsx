import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Copy,
  FileText,
  History,
  RefreshCw,
  Trash2,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {
  EquipmentCertificate,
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
  formatDateDisplay,
  inferEstado2,
  inferEstadoFromVencimiento,
  PRIMARY_LOCATIONS,
} from '../utils/equipmentHelpers';
import {
  deleteCertificateFromFirestore,
  deletePdfFromSupabaseStorage,
  extractDetailedErrorMessage,
  formatBytes,
  isSupabaseStorageUrl,
  uploadPdfToSupabaseStorage,
} from '../utils/certificateStorage';
import { sanitizeDocId } from '../utils/firestoreService';
import { LocationField } from './LocationField';
import { getEquipmentCertificates } from './PdfPreviewModal';

interface EquipmentDrawerProps {
  item: EquipmentItem | null;
  isNew: boolean;
  canEdit: boolean;
  currentUserName?: string;
  currentUserUid: string;
  allowedEmails: string[];
  personnel: PersonnelMember[];
  locationOptions?: string[];
  onClose: () => void;
  onSave: (item: EquipmentItem) => void;
  onDelete: (id: string) => void;
  onDuplicate: (item: EquipmentItem) => void;
  onQuickAddPerson: (person: PersonnelMember) => void;
  onPreviewPdf?: (item: EquipmentItem, certificateId?: string) => void;
  onAutoPersistCertificates?: (updatedItem: EquipmentItem) => Promise<void>;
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
  canEdit,
  currentUserName,
  currentUserUid: _currentUserUid,
  allowedEmails: _allowedEmails,
  personnel,
  locationOptions,
  onClose,
  onSave,
  onDelete,
  onDuplicate,
  onQuickAddPerson,
  onPreviewPdf,
  onAutoPersistCertificates,
}) => {
  const [form, setForm] = useState<EquipmentItem | null>(item);
  const [activeSection, setActiveSection] =
    useState<DrawerSection>('identificacion');
  const [showAllSections, setShowAllSections] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [wasAutoFilled, setWasAutoFilled] = useState(false);

  const [certCalDate, setCertCalDate] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const [pdfNotice, setPdfNotice] = useState('');
  const [deletingCertId, setDeletingCertId] = useState<string | null>(null);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const prevItemIdRef = useRef<string | null>(null);

  useEffect(() => {
    const nextId = item?.id ?? null;
    const isDifferentItem = prevItemIdRef.current !== nextId;
    prevItemIdRef.current = nextId;

    if (item && item.vencimientoCalibracion.trim()) {
      const nextEstado = inferEstadoFromVencimiento(
        item.vencimientoCalibracion
      );
      const shouldSyncEstado2 =
        nextEstado !== item.estadoActual &&
        (item.estadoActual2.trim() === '' ||
          item.estadoActual2.trim().toUpperCase() ===
            inferEstado2(item.estadoActual, item.ubicacionActual));
      setForm(
        nextEstado !== item.estadoActual || shouldSyncEstado2
          ? {
              ...item,
              estadoActual: nextEstado,
              estadoActual2: shouldSyncEstado2
                ? inferEstado2(nextEstado, item.ubicacionActual)
                : item.estadoActual2,
            }
          : item
      );
    } else {
      setForm(item);
    }

    if (isDifferentItem) {
      setConfirmDelete(false);
      setWasAutoFilled(false);
      setCertCalDate(
        item?.certificadoPdfFecha ||
          item?.fechaCalibracion ||
          new Date().toISOString().slice(0, 10)
      );
      setUploadingPdf(false);
      setPdfError('');
      setPdfNotice('');
      setDeletingCertId(null);
      setReplaceTargetId(null);
    }
  }, [item]);

  if (!form) return null;

  const certificates = getEquipmentCertificates(form);

  const dg = calculateDG(form.vencimientoCalibracion);

  const applyCalibrationEstado = (
    base: EquipmentItem,
    nextVenc: string
  ): Pick<EquipmentItem, 'estadoActual' | 'estadoActual2'> => {
    const nextEstado = inferEstadoFromVencimiento(nextVenc);
    const shouldSyncEstado2 =
      base.estadoActual2.trim() === '' ||
      base.estadoActual2.trim().toUpperCase() ===
        inferEstado2(base.estadoActual, base.ubicacionActual);
    return {
      estadoActual: nextEstado,
      estadoActual2: shouldSyncEstado2
        ? inferEstado2(nextEstado, base.ubicacionActual)
        : base.estadoActual2,
    };
  };

  const updateField = <K extends keyof EquipmentItem>(
    field: K,
    value: EquipmentItem[K]
  ) => {
    setForm((prev) => {
      if (!prev) return null;
      if (field === 'vencimientoCalibracion') {
        const nextVenc = String(value || '');
        return {
          ...prev,
          vencimientoCalibracion: nextVenc,
          ...applyCalibrationEstado(prev, nextVenc),
        };
      }
      if (field === 'fechaCalibracion') {
        const nextFecha = String(value || '');
        if (nextFecha && prev.frecuenciaCalibracion !== 'NO APLICA') {
          const nextVenc = computeExpirationDate(
            nextFecha,
            prev.frecuenciaCalibracion
          );
          if (nextVenc) {
            return {
              ...prev,
              fechaCalibracion: nextFecha,
              vencimientoCalibracion: nextVenc,
              ...applyCalibrationEstado(prev, nextVenc),
            };
          }
        }
        return {
          ...prev,
          fechaCalibracion: nextFecha,
        };
      }
      if (field === 'frecuenciaCalibracion') {
        const nextFreq = value as FrecuenciaCalibracion;
        if (prev.fechaCalibracion && nextFreq !== 'NO APLICA') {
          const nextVenc = computeExpirationDate(
            prev.fechaCalibracion,
            nextFreq
          );
          if (nextVenc) {
            return {
              ...prev,
              frecuenciaCalibracion: nextFreq,
              vencimientoCalibracion: nextVenc,
              ...applyCalibrationEstado(prev, nextVenc),
            };
          }
        }
        return {
          ...prev,
          frecuenciaCalibracion: nextFreq,
        };
      }
      return { ...prev, [field]: value };
    });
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
    const nextUbic =
      form.ubicacionActual === 'ASIGNADO' ? 'ALMACEN' : form.ubicacionActual;
    setForm({
      ...form,
      dni: '',
      nombreApellido: '',
      cargo: '',
      area: '',
      fechaAsignacion: '',
      ubicacionActual: nextUbic,
      estadoActual2:
        nextUbic !== form.ubicacionActual
          ? inferEstado2(form.estadoActual, nextUbic)
          : form.estadoActual2,
    });
  };

  const syncCertificateFields = (
    base: EquipmentItem,
    nextHistory: EquipmentCertificate[]
  ): EquipmentItem => {
    const primary = nextHistory[0];
    return {
      ...base,
      certificadosHistorial: nextHistory,
      certificadoPdfUrl: primary?.url || '',
      certificadoPdfNombre: primary?.fileName || '',
      certificadoPdfFecha: primary?.calibrationDate || '',
    };
  };

  const formatPdfActionError = (err: unknown, fallback: string): string => {
    const detailed = extractDetailedErrorMessage(err, '');
    return detailed || fallback;
  };

  const applyCertificateChange = async (
    nextHistory: EquipmentCertificate[],
    successMessage: string
  ) => {
    const previousForm = form;
    const nextForm = syncCertificateFields(form, nextHistory);
    setForm(nextForm);
    if (!isNew && onAutoPersistCertificates) {
      try {
        await onAutoPersistCertificates(nextForm);
        setPdfNotice(successMessage);
      } catch (err) {
        setForm(previousForm);
        throw err;
      }
    } else {
      setPdfNotice(
        `${successMessage} Haz clic en "Registrar Equipo" para guardar el registro.`
      );
    }
  };

  const buildCertificateFromFile = async (
    file: File,
    effectiveCalDate: string
  ): Promise<EquipmentCertificate> => {
    const safeEquipoId = sanitizeDocId(form.id, 'eq');
    const safeCertId = sanitizeDocId(
      `cert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      'cert'
    );

    return uploadPdfToSupabaseStorage({
      equipmentId: safeEquipoId,
      certId: safeCertId,
      file,
      calibrationDate: effectiveCalDate,
      uploadedBy: currentUserName,
    });
  };

  const handleUploadNewPdf = async (file: File) => {
    if (!canEdit || uploadingPdf) return;
    setPdfError('');
    setPdfNotice('');
    setUploadingPdf(true);
    let uploaded: EquipmentCertificate | null = null;
    try {
      const effectiveCalDate =
        certCalDate ||
        form.fechaCalibracion ||
        new Date().toISOString().slice(0, 10);
      uploaded = await buildCertificateFromFile(file, effectiveCalDate);
      const nextHistory = [uploaded, ...certificates].slice(0, 50);
      await applyCertificateChange(
        nextHistory,
        'Certificado PDF subido a Supabase Storage y enlazado en Firestore.'
      );
    } catch (err) {
      if (uploaded) {
        await deletePdfFromSupabaseStorage(uploaded).catch(() => {});
      }
      setPdfError(
        formatPdfActionError(err, 'No se pudo subir el certificado PDF.')
      );
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleReplacePdf = async (file: File, targetCertId: string) => {
    if (!canEdit || uploadingPdf) return;
    setPdfError('');
    setPdfNotice('');
    setUploadingPdf(true);
    let uploaded: EquipmentCertificate | null = null;
    try {
      const targetCert =
        certificates.find((c) => c.id === targetCertId) || certificates[0];
      const effectiveCalDate =
        certCalDate ||
        targetCert?.calibrationDate ||
        form.fechaCalibracion ||
        new Date().toISOString().slice(0, 10);

      uploaded = await buildCertificateFromFile(file, effectiveCalDate);

      const nextHistory = targetCert
        ? certificates.map((c) => (c.id === targetCert.id ? uploaded! : c))
        : [uploaded, ...certificates];

      await applyCertificateChange(
        nextHistory.slice(0, 50),
        'Certificado PDF reemplazado en Supabase Storage y URL actualizada en Firestore.'
      );

      if (targetCert) {
        if (isSupabaseStorageUrl(targetCert.url)) {
          await deletePdfFromSupabaseStorage(targetCert).catch(() => {});
        } else if (!isNew && !targetCert.base64Data) {
          await deleteCertificateFromFirestore(form.id, targetCert.id).catch(
            () => {}
          );
        }
      }
    } catch (err) {
      if (uploaded) {
        await deletePdfFromSupabaseStorage(uploaded).catch(() => {});
      }
      setPdfError(
        formatPdfActionError(err, 'No se pudo reemplazar el certificado PDF.')
      );
    } finally {
      setUploadingPdf(false);
      setReplaceTargetId(null);
    }
  };

  const handleDeleteCertificate = async (cert: EquipmentCertificate) => {
    if (!canEdit) return;
    setPdfError('');
    setPdfNotice('');
    setDeletingCertId(cert.id);
    try {
      const nextHistory = certificates.filter((c) => c.id !== cert.id);
      await applyCertificateChange(
        nextHistory,
        'Certificado PDF eliminado.'
      );
      if (isSupabaseStorageUrl(cert.url)) {
        await deletePdfFromSupabaseStorage(cert).catch(() => {});
      } else if (!isNew && !cert.base64Data) {
        await deleteCertificateFromFirestore(form.id, cert.id).catch(() => {});
      }
    } catch (err) {
      setPdfError(
        formatPdfActionError(err, 'No se pudo eliminar el certificado PDF.')
      );
    } finally {
      setDeletingCertId(null);
    }
  };

  const handlePromoteCertificate = async (certId: string) => {
    if (!canEdit) return;
    const target = certificates.find((c) => c.id === certId);
    if (!target) return;
    setPdfError('');
    setPdfNotice('');
    const nextHistory = [
      target,
      ...certificates.filter((c) => c.id !== certId),
    ];
    try {
      await applyCertificateChange(
        nextHistory,
        'Certificado marcado como vigente.'
      );
    } catch (err) {
      setPdfError(
        formatPdfActionError(
          err,
          'No se pudo actualizar el certificado vigente.'
        )
      );
    }
  };

  const effectiveLocations =
    locationOptions && locationOptions.length > 0
      ? locationOptions
      : [...PRIMARY_LOCATIONS];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const hasAssignee =
      form.dni.trim() !== '' || form.nombreApellido.trim() !== '';
    const rawUbic = form.ubicacionActual.trim().toUpperCase();
    const mappedUbic = rawUbic === 'ALM MALV' ? 'ALMACEN' : rawUbic;
    const baseUbic = effectiveLocations.includes(mappedUbic)
      ? mappedUbic
      : effectiveLocations[0] || 'ALMACEN';
    const finalUbic = hasAssignee ? 'ASIGNADO' : baseUbic;
    const finalEstado = form.vencimientoCalibracion.trim()
      ? inferEstadoFromVencimiento(form.vencimientoCalibracion)
      : form.estadoActual;
    const needsEstado2Sync =
      finalUbic !== form.ubicacionActual ||
      (finalEstado !== form.estadoActual &&
        (form.estadoActual2.trim() === '' ||
          form.estadoActual2.trim().toUpperCase() ===
            inferEstado2(form.estadoActual, form.ubicacionActual)));
    const nextForm: EquipmentItem = {
      ...form,
      ubicacionActual: finalUbic,
      estadoActual: finalEstado,
      estadoActual2: needsEstado2Sync
        ? inferEstado2(finalEstado, finalUbic)
        : form.estadoActual2,
    };
    onSave(nextForm);
  };

  const isVisible = (sec: DrawerSection) =>
    showAllSections || activeSection === sec;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-[#1e293b] h-full shadow-2xl border-l border-[#334155] flex flex-col"
        role="dialog"
        aria-modal="true"
        aria-label={isNew ? 'Nuevo equipo' : 'Detalle del equipo'}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#334155] bg-[#0f172a] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
              <span>Ítem #{form.indice}</span>
              <span aria-hidden="true">·</span>
              <span>{form.codigoSical || 'Sin código SICAL'}</span>
              {dg !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      dg < 0
                        ? 'text-[#ef4444] font-semibold'
                        : dg <= 30
                          ? 'text-[#f59e0b] font-semibold'
                          : 'text-[#10b981] font-semibold'
                    }
                  >
                    DG: {dg > 0 ? `+${dg}` : dg} días
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-100 mt-1 truncate">
              {isNew
                ? 'Registrar Nuevo Equipo'
                : form.descripcion || 'Detalle del Equipo'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel"
            className="p-2 text-slate-400 hover:text-slate-100 rounded-md hover:bg-[#1e293b] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-6 py-2.5 border-b border-[#334155] bg-[#0b1120] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 overflow-x-auto">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={showAllSections}
                onClick={() => setActiveSection(s.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  !showAllSections && activeSection === s.id
                    ? 'bg-[#38bdf8] text-slate-950 font-semibold shadow-xs'
                    : showAllSections
                      ? 'text-slate-500 cursor-default'
                      : 'text-slate-300 hover:text-slate-100 hover:bg-[#1e293b]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={showAllSections}
              onChange={(e) => setShowAllSections(e.target.checked)}
              className="rounded border-[#334155] bg-[#0b1120] text-[#38bdf8] focus:ring-[#38bdf8]"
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
              <div className="flex items-center justify-between border-b border-[#334155] pb-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  1. Identificación del Equipo
                </h3>
                <span className="text-xs text-slate-400">Campos 1–9</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Índice (Item N°)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.indice}
                    onChange={(e) =>
                      updateField('indice', parseInt(e.target.value, 10) || 1)
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Código SICAL *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.codigoSical}
                    onChange={(e) => updateField('codigoSical', e.target.value)}
                    placeholder="Ej. 8080-000-0014"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Descripción del Equipo *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.descripcion}
                    onChange={(e) => updateField('descripcion', e.target.value)}
                    placeholder="Ej. MANOMETRO CON GLICERINA 0 - 3000 PSI"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tipo
                  </label>
                  <input
                    type="text"
                    value={form.tipo}
                    onChange={(e) => updateField('tipo', e.target.value)}
                    placeholder="BIENES"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Unidad
                  </label>
                  <input
                    type="text"
                    value={form.unidad}
                    onChange={(e) => updateField('unidad', e.target.value)}
                    placeholder="UND"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Serie
                  </label>
                  <input
                    type="text"
                    value={form.serie}
                    onChange={(e) => updateField('serie', e.target.value)}
                    placeholder="Ej. 147-5166011"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Marca
                  </label>
                  <input
                    type="text"
                    value={form.marca}
                    onChange={(e) => updateField('marca', e.target.value)}
                    placeholder="Ej. MITUTOYO"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Modelo
                  </label>
                  <input
                    type="text"
                    value={form.modelo}
                    onChange={(e) => updateField('modelo', e.target.value)}
                    placeholder="Ej. WINTERS"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>
            </section>
          )}

          {/* 2. Calibración */}
          {isVisible('calibracion') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#334155] pb-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  2. Calibración, Estado y Certificado
                </h3>
                <button
                  type="button"
                  onClick={handleAutoComputeCalibration}
                  disabled={!form.fechaCalibracion}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38bdf8] hover:text-sky-300 disabled:text-slate-500 transition-colors"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Calcular vencimiento y estado</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                    className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                  >
                    <option value="ANUAL">ANUAL</option>
                    <option value="SEMESTRAL">SEMESTRAL</option>
                    <option value="TRIMESTRAL">TRIMESTRAL</option>
                    <option value="MENSUAL">MENSUAL</option>
                    <option value="NO APLICA">NO APLICA</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fecha de Calibración
                  </label>
                  <input
                    type="date"
                    value={form.fechaCalibracion}
                    onChange={(e) =>
                      updateField('fechaCalibracion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vencimiento de Calibración
                  </label>
                  <input
                    type="date"
                    value={form.vencimientoCalibracion}
                    onChange={(e) =>
                      updateField('vencimientoCalibracion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Estado Actual
                  </label>
                  <select
                    value={form.estadoActual}
                    onChange={(e) =>
                      updateField('estadoActual', e.target.value as EstadoActual)
                    }
                    className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
                  >
                    <option value="VIGENTE">VIGENTE</option>
                    <option value="POR CALIBRAR">POR CALIBRAR</option>
                    <option value="VENCIDO">VENCIDO</option>
                  </select>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Auto según DG (&lt;0: VENCIDO · 0–30: POR CALIBRAR · &gt;30: VIGENTE)
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Estado Actual 2 (Detalle Operativo)
                  </label>
                  <input
                    type="text"
                    value={form.estadoActual2}
                    onChange={(e) => updateField('estadoActual2', e.target.value)}
                    placeholder="Ej. PENDIENTE DE ENVIO A OBRA / VENCIDO EN ALMACEN"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    DG (Días Restantes)
                  </label>
                  <div className="px-3 py-2 text-sm font-mono tabular-nums bg-[#0f172a] border border-[#334155] rounded-md text-slate-200">
                    {dg === null ? 'Sin fecha de vencimiento' : `${dg} días`}
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    N° Certificado de Calibración
                  </label>
                  <input
                    type="text"
                    value={form.certificado}
                    onChange={(e) => updateField('certificado', e.target.value)}
                    placeholder="Ej. CERT-LAB-2026-0842"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>

              {/* Certificado PDF en la nube + historial */}
              <div className="border border-[#334155] rounded-lg bg-[#0f172a] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#38bdf8] shrink-0" />
                    <div>
                      <h4 className="text-xs font-semibold text-slate-100">
                        Certificado de Calibración en PDF
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Formato PDF (máx. 50 MB). Se sube a Supabase Storage y guarda únicamente la URL pública en Firestore, conservando el historial.
                      </p>
                    </div>
                  </div>
                  {certificates.length > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-medium bg-[#38bdf8]/15 border border-[#38bdf8]/30 text-[#38bdf8] rounded">
                      {certificates.length}{' '}
                      {certificates.length === 1 ? 'archivo' : 'archivos'}
                    </span>
                  )}
                </div>

                {canEdit && (
                  <div className="bg-[#0b1120] border border-[#334155] rounded-md p-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Fecha del Certificado PDF
                        </label>
                        <input
                          type="date"
                          value={certCalDate}
                          onChange={(e) => setCertCalDate(e.target.value)}
                          disabled={uploadingPdf}
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#1e293b] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <input
                          ref={uploadInputRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) void handleUploadNewPdf(file);
                          }}
                        />
                        <input
                          ref={replaceInputRef}
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file && replaceTargetId) {
                              void handleReplacePdf(file, replaceTargetId);
                            } else {
                              setReplaceTargetId(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={uploadingPdf}
                          onClick={() => uploadInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50 transition-colors"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {certificates.length > 0
                              ? 'Adjuntar nuevo PDF'
                              : 'Subir certificado PDF'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {uploadingPdf && (
                      <div className="text-[11px] text-[#38bdf8] font-medium">
                        Subiendo PDF a Supabase Storage y guardando URL en Firestore...
                      </div>
                    )}
                  </div>
                )}

                {pdfError && (
                  <div className="flex items-start gap-2 bg-[#ef4444]/10 border border-[#ef4444]/40 rounded-md px-3 py-2 text-xs text-red-200">
                    <AlertCircle className="w-4 h-4 text-[#ef4444] shrink-0 mt-0.5" />
                    <span>{pdfError}</span>
                  </div>
                )}

                {pdfNotice && (
                  <div className="flex items-start gap-2 bg-[#10b981]/10 border border-[#10b981]/40 rounded-md px-3 py-2 text-xs text-emerald-200">
                    <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0 mt-0.5" />
                    <span>{pdfNotice}</span>
                  </div>
                )}

                {certificates.length === 0 ? (
                  <div className="bg-[#0b1120] border border-dashed border-[#334155] rounded-md px-3 py-4 text-center text-xs text-slate-400">
                    Sin certificado PDF cargado para este equipo.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {certificates.map((cert, idx) => {
                      const isPrimary = idx === 0;
                      const isDeleting = deletingCertId === cert.id;
                      return (
                        <div
                          key={cert.id}
                          className={`bg-[#0b1120] border rounded-md p-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${
                            isPrimary ? 'border-[#38bdf8]/50' : 'border-[#334155]'
                          }`}
                        >
                          <div className="min-w-0 flex items-start gap-2.5">
                            <FileText
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                isPrimary ? 'text-[#38bdf8]' : 'text-slate-400'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className="text-xs font-medium text-slate-100 truncate max-w-[230px]"
                                  title={cert.fileName}
                                >
                                  {cert.fileName}
                                </span>
                                {isPrimary ? (
                                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#10b981]/15 border border-[#10b981]/35 text-[#10b981] rounded">
                                    Vigente
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-[#1e293b] border border-[#334155] text-slate-300 rounded">
                                    <History className="w-2.5 h-2.5" />
                                    Historial
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                                {cert.calibrationDate
                                  ? `Calib: ${formatDateDisplay(cert.calibrationDate)}`
                                  : 'Sin fecha de calibración'}
                                {cert.sizeBytes
                                  ? ` · ${formatBytes(cert.sizeBytes)}`
                                  : ''}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {onPreviewPdf && (
                              <button
                                type="button"
                                onClick={() => onPreviewPdf(form, cert.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-[#38bdf8] text-slate-950 hover:bg-sky-300 rounded transition-colors"
                              >
                                <FileText className="w-3 h-3" />
                                <span>Ver PDF</span>
                              </button>
                            )}
                            {canEdit && !isPrimary && (
                              <button
                                type="button"
                                disabled={uploadingPdf || isDeleting}
                                onClick={() =>
                                  void handlePromoteCertificate(cert.id)
                                }
                                className="px-2 py-1 text-[11px] font-medium bg-[#1e293b] border border-[#334155] text-slate-200 hover:bg-[#334155] rounded transition-colors"
                              >
                                Usar como vigente
                              </button>
                            )}
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  disabled={uploadingPdf || isDeleting}
                                  onClick={() => {
                                    setReplaceTargetId(cert.id);
                                    replaceInputRef.current?.click();
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[#1e293b] border border-[#334155] text-slate-200 hover:bg-[#334155] rounded transition-colors"
                                  title="Reemplazar este archivo PDF"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  <span>Reemplazar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={uploadingPdf || isDeleting}
                                  onClick={() =>
                                    void handleDeleteCertificate(cert)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#ef4444] hover:bg-[#ef4444]/15 rounded transition-colors disabled:opacity-50"
                                  title="Eliminar certificado PDF"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>
                                    {isDeleting ? 'Eliminando...' : 'Eliminar'}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 3. Guías y Ubicación */}
          {isVisible('logistica') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#334155] pb-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  3. Guías de Remisión y Ubicación Actual
                </h3>
                <span className="text-xs text-slate-400">Campos 15–19</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    GR de Envío
                  </label>
                  <input
                    type="text"
                    value={form.grEnvio}
                    onChange={(e) => updateField('grEnvio', e.target.value)}
                    placeholder="Ej. 17700 o 000-011895"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fecha de Envío
                  </label>
                  <input
                    type="date"
                    value={form.fechaEnvio}
                    onChange={(e) => updateField('fechaEnvio', e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    GR de Recepción
                  </label>
                  <input
                    type="text"
                    value={form.grRecepcion}
                    onChange={(e) => updateField('grRecepcion', e.target.value)}
                    placeholder="Ej. 000-141471"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fecha de Recepción
                  </label>
                  <input
                    type="date"
                    value={form.fechaRecepcion}
                    onChange={(e) =>
                      updateField('fechaRecepcion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Ubicación Actual
                  </label>
                  <LocationField
                    ariaLabel="Ubicación Actual"
                    value={form.ubicacionActual}
                    options={
                      locationOptions && locationOptions.length > 0
                        ? locationOptions
                        : [...PRIMARY_LOCATIONS]
                    }
                    onChange={(nextLoc) =>
                      updateField('ubicacionActual', nextLoc as UbicacionActual)
                    }
                    required
                  />
                </div>
              </div>
            </section>
          )}

          {/* 4. Asignación de Personal */}
          {isVisible('personal') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#334155] pb-2">
                <h3 className="text-sm font-semibold text-slate-100">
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
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:text-sky-300 transition-colors"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Guardar en Base de Personal</span>
                      </button>
                    )}
                  {(form.dni || form.nombreApellido) && (
                    <button
                      type="button"
                      onClick={handleClearAssignment}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-[#ef4444] transition-colors"
                    >
                      <UserMinus className="w-3.5 h-3.5" />
                      <span>Liberar asignación</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Quick select from company personnel directory */}
              <div className="bg-[#0f172a] border border-[#334155] rounded-md p-3 space-y-1.5">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                  <UserCheck className="w-3.5 h-3.5 text-[#38bdf8]" />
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
                      ubicacionActual: 'ASIGNADO',
                      estadoActual2: inferEstado2(form.estadoActual, 'ASIGNADO'),
                    });
                  }}
                  className="w-full px-3 py-2 text-sm border border-[#334155] rounded-md bg-[#0b1120] text-slate-100 focus:outline-none focus:border-[#38bdf8]"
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                          ubicacionActual: 'ASIGNADO',
                          estadoActual2: inferEstado2(
                            form.estadoActual,
                            'ASIGNADO'
                          ),
                        });
                      } else if (wasAutoFilled) {
                        setWasAutoFilled(false);
                        const nextHasAssignee = nextDni.trim() !== '';
                        const nextUbic = nextHasAssignee
                          ? 'ASIGNADO'
                          : form.ubicacionActual === 'ASIGNADO'
                            ? 'ALMACEN'
                            : form.ubicacionActual;
                        setForm({
                          ...form,
                          dni: nextDni,
                          nombreApellido: '',
                          cargo: '',
                          area: '',
                          ubicacionActual: nextUbic,
                          estadoActual2:
                            nextUbic !== form.ubicacionActual
                              ? inferEstado2(form.estadoActual, nextUbic)
                              : form.estadoActual2,
                        });
                      } else {
                        const nextHasAssignee =
                          nextDni.trim() !== '' ||
                          form.nombreApellido.trim() !== '';
                        const nextUbic = nextHasAssignee
                          ? 'ASIGNADO'
                          : form.ubicacionActual === 'ASIGNADO'
                            ? 'ALMACEN'
                            : form.ubicacionActual;
                        setForm({
                          ...form,
                          dni: nextDni,
                          ubicacionActual: nextUbic,
                          estadoActual2:
                            nextUbic !== form.ubicacionActual
                              ? inferEstado2(form.estadoActual, nextUbic)
                              : form.estadoActual2,
                        });
                      }
                    }}
                    placeholder="Ej. 44891203"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                  {form.dni.trim() !== '' &&
                    (findByDni(personnel, form.dni) ? (
                      <p className="text-[11px] text-[#10b981] mt-1">
                        Trabajador encontrado en Base de Personal
                      </p>
                    ) : personnel.length > 0 ? (
                      <p className="text-[11px] text-slate-400 mt-1">
                        DNI no encontrado en Base de Personal
                      </p>
                    ) : null)}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fecha de Asignación
                  </label>
                  <input
                    type="date"
                    value={form.fechaAsignacion}
                    onChange={(e) =>
                      updateField('fechaAsignacion', e.target.value)
                    }
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0b1120] text-slate-100 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nombre y Apellido
                  </label>
                  <input
                    type="text"
                    value={form.nombreApellido}
                    onChange={(e) => {
                      const nextNombre = e.target.value;
                      const nextHasAssignee =
                        form.dni.trim() !== '' || nextNombre.trim() !== '';
                      const nextUbic = nextHasAssignee
                        ? 'ASIGNADO'
                        : form.ubicacionActual === 'ASIGNADO'
                          ? 'ALMACEN'
                          : form.ubicacionActual;
                      setForm({
                        ...form,
                        nombreApellido: nextNombre,
                        ubicacionActual: nextUbic,
                        estadoActual2:
                          nextUbic !== form.ubicacionActual
                            ? inferEstado2(form.estadoActual, nextUbic)
                            : form.estadoActual2,
                      });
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
                    value={form.cargo}
                    onChange={(e) => updateField('cargo', e.target.value)}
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
                    value={form.area}
                    onChange={(e) => updateField('area', e.target.value)}
                    placeholder="Ej. MONTAJE INDUSTRIAL"
                    className="w-full px-3 py-2 text-sm bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>
            </section>
          )}

          {/* 5. Almacén */}
          {isVisible('almacen') && (
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-[#334155] pb-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  5. Ubicación Física en Almacén
                </h3>
                <span className="text-xs font-mono text-slate-400">
                  {form.contenedor || form.estante || form.letra || form.columna
                    ? `C${form.contenedor || '-'} · E${form.estante || '-'} · ${form.letra || '-'} · Col ${form.columna || '-'}`
                    : 'Sin coordenada'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Contenedor
                  </label>
                  <input
                    type="text"
                    value={form.contenedor}
                    onChange={(e) => updateField('contenedor', e.target.value)}
                    placeholder="1"
                    className="w-full px-3 py-2 text-sm font-mono text-center bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Estante
                  </label>
                  <input
                    type="text"
                    value={form.estante}
                    onChange={(e) => updateField('estante', e.target.value)}
                    placeholder="6"
                    className="w-full px-3 py-2 text-sm font-mono text-center bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Letra
                  </label>
                  <input
                    type="text"
                    value={form.letra}
                    onChange={(e) =>
                      updateField('letra', e.target.value.toUpperCase())
                    }
                    placeholder="A"
                    className="w-full px-3 py-2 text-sm font-mono text-center bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Columna
                  </label>
                  <input
                    type="text"
                    value={form.columna}
                    onChange={(e) => updateField('columna', e.target.value)}
                    placeholder="2"
                    className="w-full px-3 py-2 text-sm font-mono text-center bg-[#0b1120] text-slate-100 placeholder:text-slate-500 border border-[#334155] rounded-md focus:outline-none focus:border-[#38bdf8]"
                  />
                </div>
              </div>
            </section>
          )}
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#334155] bg-[#0f172a] flex flex-wrap items-center justify-between gap-3">
          {!isNew && canEdit ? (
            <div className="flex items-center gap-2">
              {confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onDelete(form.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#ef4444] text-white rounded-md hover:bg-red-500 transition-colors"
                  >
                    Confirmar eliminación
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#ef4444] hover:bg-[#ef4444]/15 rounded-md transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(form)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-[#1e293b] rounded-md transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Duplicar</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="text-xs text-slate-400">
              {!canEdit ? 'Modo solo lectura' : null}
            </div>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-md hover:bg-[#334155] transition-colors"
            >
              {canEdit ? 'Cancelar' : 'Cerrar'}
            </button>
            {canEdit && (
              <button
                type="submit"
                form="equipment-form"
                disabled={uploadingPdf || deletingCertId !== null}
                className="px-4 py-2 text-xs font-semibold bg-[#38bdf8] text-slate-950 rounded-md hover:bg-sky-300 disabled:opacity-50 transition-colors"
              >
                {isNew ? 'Registrar Equipo' : 'Guardar Cambios'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
