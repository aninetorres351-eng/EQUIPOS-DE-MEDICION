import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  FileUp,
  Folder,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  QrCode,
  ScanBarcode,
  Share2,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { LmtvShieldIcon } from './components/LmtvLogo';
import {
  AssignEquipmentModal,
  AssignmentDetails,
} from './components/AssignEquipmentModal';
import { AuditHistoryView } from './components/AuditHistoryView';
import { AuthGate } from './components/AuthGate';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import {
  BarcodeVerificationView,
  SCAN_DESTINATION_OPTIONS,
  ScanDestinationLocation,
} from './components/BarcodeVerificationView';
import { BulkPdfUploadModal } from './components/BulkPdfUploadModal';
import { CalibrationView } from './components/CalibrationView';
import { EquipmentDrawer } from './components/EquipmentDrawer';
import { EquipmentTable } from './components/EquipmentTable';
import { ImportModal } from './components/ImportModal';
import { LogisticsView } from './components/LogisticsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PersonnelView } from './components/PersonnelView';
import { PdfPreviewModal } from './components/PdfPreviewModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QrCodeModal } from './components/QrCodeModal';
import { ReportExportModal } from './components/ReportExportModal';
import { TeamAccessModal } from './components/TeamAccessModal';
import {
  ConfirmActionModal,
  ConfirmDialogRequest,
  FloatingToastItem,
  FloatingToasts,
  ToastMetaItem,
  ToastVariant,
} from './components/ToastNotifications';
import { WarehouseView } from './components/WarehouseView';
import {
  auth,
  createTeamMemberAccount,
  googleProvider,
} from './firebase';
import {
  AuditAction,
  AuditLogEntry,
  BarcodeScanRecord,
  EquipmentItem,
  EquipmentSection,
  EstadoActual,
  FilterState,
  PersonnelMember,
  SortConfig,
  UbicacionActual,
  ViewTab,
} from './types/equipment';
import {
  calculateDG,
  createEmptyEquipment,
  dniMatches,
  getEquipmentAvailability,
  getLocationOptions,
  inferEstado2,
  inferEstadoFromVencimiento,
} from './utils/equipmentHelpers';
import { exportFullSystemBackup } from './utils/backupService';
import { exportMasterEquipmentExcel } from './utils/excelExport';
import { saveCertificateBase64ToFirestore } from './utils/certificateStorage';
import {
  AccessRequestDoc,
  addOrUpdateAuthorizedMember,
  AuthorizedMemberDoc,
  batchImportPersonnelToFirestore,
  BOOTSTRAP_ADMIN_EMAIL,
  classifyEquipmentChange,
  clearAuditLogsInFirestore,
  clearBarcodeScansInFirestore,
  deleteBarcodeScanByEquipmentIdFromFirestore,
  deleteBarcodeScanByIdFromFirestore,
  deleteEquipmentFromFirestore,
  deleteMultipleEquipmentFromFirestore,
  deletePersonnelFromFirestore,
  deleteSampleEquipmentFromFirestore,
  getBarcodeScanByEquipmentId,
  initializeUserAndCheckAccess,
  isSampleEquipmentCode,
  logEquipmentAuditEvent,
  moveEquipmentSectionInFirestore,
  rejectAccessRequest,
  removeAuthorizedMember,
  revertEquipmentOnScanVoidInFirestore,
  sanitizeDocId,
  saveBarcodeScanToFirestore,
  saveEquipmentToFirestore,
  savePersonnelToFirestore,
  submitAccessRequest,
  subscribeToAccessRequests,
  subscribeToAuditLogs,
  subscribeToAuthorizedUsers,
  subscribeToBarcodeScans,
  subscribeToEquipment,
  subscribeToOwnAuthorizedMember,
  subscribeToPersonnel,
  subscribeToWorkspace,
  TeamRole,
  updateEquipmentLocationOnScanInFirestore,
  updateMemberHistoryPermission,
  upsertImportedEquipmentToFirestore,
  WorkspaceDoc,
} from './utils/firestoreService';

const LEGACY_STORAGE_KEYS = [
  'control_equipos_sical_v1',
  'control_equipos_sical_v2',
  'control_equipos_personal_v1',
  'control_equipos_personal_v2',
];
const LOCAL_PERSONNEL_KEY = 'control_equipos_personal_v3';
const CLOUD_MIGRATED_KEY = 'sepcon_cloud_migrated_v1';
const SCAN_DESTINATION_STORAGE_KEY = 'sepcon_scan_destination_v1';
const SCAN_AUTO_UPDATE_STORAGE_KEY = 'sepcon_scan_auto_update_v1';

function loadStoredScanDestination(): ScanDestinationLocation {
  try {
    const raw = localStorage.getItem(SCAN_DESTINATION_STORAGE_KEY);
    if (
      raw &&
      (SCAN_DESTINATION_OPTIONS as readonly string[]).includes(raw)
    ) {
      return raw as ScanDestinationLocation;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'ALMACEN';
}

function loadStoredScanAutoUpdate(): boolean {
  try {
    const raw = localStorage.getItem(SCAN_AUTO_UPDATE_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage access errors
  }
  return true;
}

function isEquipmentAssignedState(eq: EquipmentItem): boolean {
  return (
    eq.ubicacionActual.trim().toUpperCase() === 'ASIGNADO' ||
    eq.dni.trim() !== '' ||
    eq.nombreApellido.trim() !== ''
  );
}

const INITIAL_FILTERS: FilterState = {
  search: '',
  estadoActual: '',
  estadoActual2: '',
  ubicacionActual: '',
  tipo: '',
  marca: '',
  frecuencia: '',
  area: '',
  contenedor: '',
  soloAsignados: 'all',
  disponibilidad: 'all',
};

function getAuthErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

function formatAuthError(err: unknown): string {
  const code = getAuthErrorCode(err);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/user-disabled':
      return 'Esta cuenta fue deshabilitada por la administradora.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentar.';
    case 'auth/email-already-in-use':
      return 'Ese correo ya existe en Firebase Authentication.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/operation-not-allowed':
      return 'El inicio con Correo y Contraseña debe estar habilitado en Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/unauthorized-domain':
      return 'Este dominio aún no está autorizado en Firebase Authentication. Agrégalo en Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/network-request-failed':
      return 'Error de conexión al iniciar sesión. Verifica tu internet e inténtalo de nuevo.';
    case 'auth/web-storage-unsupported':
      return 'El navegador bloqueó el almacenamiento necesario para iniciar sesión. Abre el enlace directamente en Chrome o Safari.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de Google antes de completar el inicio de sesión. Si estás en celular o usando WhatsApp/Instagram, abre el enlace en Chrome o Safari.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente de Google. Permite las ventanas emergentes o abre el enlace en Chrome o Safari.';
    case 'auth/cancelled-popup-request':
      return 'Se canceló la solicitud anterior. Intenta presionar el botón una sola vez.';
    default:
      return err instanceof Error
        ? err.message
        : 'No se pudo iniciar sesión.';
  }
}

function formatCloudWriteError(actionLabel: string, err: unknown): string {
  let detail = err instanceof Error ? err.message : String(err || '');
  let targetPath = '';
  let opType = '';
  try {
    const parsed = JSON.parse(detail) as {
      error?: string;
      path?: string;
      operationType?: string;
    };
    if (parsed && typeof parsed.error === 'string') {
      detail = parsed.error;
    }
    if (parsed && typeof parsed.path === 'string') {
      targetPath = parsed.path;
    }
    if (parsed && typeof parsed.operationType === 'string') {
      opType = parsed.operationType;
    }
  } catch {
    // Use plain message if not JSON
  }

  const locationSuffix = targetPath
    ? ` [${opType ? `${opType} ` : ''}${targetPath}]`
    : '';
  const lower = detail.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient permissions')) {
    return `No se pudo ${actionLabel} en Firestore: permiso denegado. Verifica que tu cuenta esté autorizada como Editor o Administrador (${detail}${locationSuffix}).`;
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return `No se pudo ${actionLabel}: se alcanzó el límite diario gratuito de escritura en Firestore (Free daily write units per project). La cuota se restablece mañana a la medianoche (hora del Pacífico). Puedes revisar tu base de datos en: https://console.firebase.google.com/project/sepcon-equipos/firestore/databases/ai-studio-controldeequipos-dbc556f0-bf60-4af9-ae06-032723540be4/data?openUpgradeDialog=true`;
  }
  if (lower.includes('offline') || lower.includes('network')) {
    return `No se pudo ${actionLabel}: sin conexión con la base de datos en la nube.`;
  }
  return `No se pudo ${actionLabel} en Firestore: ${detail || 'error desconocido'}${locationSuffix}.`;
}

function getToastEquipmentLabel(
  item: Pick<EquipmentItem, 'descripcion'>
): string {
  return item.descripcion.trim() || 'Equipo sin descripción';
}

function getToastEquipmentSical(
  item: Pick<EquipmentItem, 'codigoSical'>
): string {
  return item.codigoSical.trim() || '—';
}

function getToastEquipmentSerie(
  item: Pick<EquipmentItem, 'serie'>
): string {
  return item.serie.trim() || 'S/N';
}

const NAV_ITEMS: {
  id: ViewTab;
  label: string;
  breadcrumb: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'inventario',
    label: 'Inventario Maestro',
    breadcrumb: 'Inventario Maestro',
    icon: LayoutGrid,
  },
  {
    id: 'piping',
    label: 'Equipos Piping',
    breadcrumb: 'Equipos Piping',
    icon: Folder,
  },
  {
    id: 'verificacion',
    label: 'Verificación / Pistoleo',
    breadcrumb: 'Verificación / Pistoleo',
    icon: ScanBarcode,
  },
  {
    id: 'calibraciones',
    label: 'Calibraciones',
    breadcrumb: 'Control de Calibraciones',
    icon: CalendarClock,
  },
  {
    id: 'guias',
    label: 'Guías y Despachos',
    breadcrumb: 'Guías y Despachos',
    icon: Truck,
  },
  {
    id: 'almacen',
    label: 'Almacén y Custodia',
    breadcrumb: 'Almacén y Custodia',
    icon: PackageCheck,
  },
  {
    id: 'personal',
    label: 'Base de Personal',
    breadcrumb: 'Base de Datos de Personal',
    icon: Users,
  },
  {
    id: 'historial',
    label: 'Historial de Movimientos',
    breadcrumb: 'Historial de Movimientos',
    icon: History,
  },
];

export default function App() {
  // --- Auth & Workspace Authorization State ---
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [userDisplayName, setUserDisplayName] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [userRole, setUserRole] = useState<TeamRole | null>(null);
  const [canViewHistory, setCanViewHistory] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceDoc | null>(null);
  const [accessRequest, setAccessRequest] = useState<AccessRequestDoc | null>(
    null
  );
  const [authorizedUsers, setAuthorizedUsers] = useState<AuthorizedMemberDoc[]>(
    []
  );
  const [accessRequests, setAccessRequests] = useState<AccessRequestDoc[]>([]);

  // --- Shared Cloud Data ---
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [personnel, setPersonnel] = useState<PersonnelMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [equipmentSynced, setEquipmentSynced] = useState(false);
  const [personnelSynced, setPersonnelSynced] = useState(false);
  const migrationAttemptedRef = useRef(false);

  // --- UI State ---
  const [activeTab, setActiveTab] = useState<ViewTab>('inventario');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [pipingFilters, setPipingFilters] =
    useState<FilterState>(INITIAL_FILTERS);
  const [scanHistory, setScanHistory] = useState<BarcodeScanRecord[]>([]);
  const [barcodeScansSynced, setBarcodeScansSynced] = useState(false);
  const [scanDestination, setScanDestination] =
    useState<ScanDestinationLocation>(() => loadStoredScanDestination());
  const [scanAutoUpdate, setScanAutoUpdate] = useState<boolean>(() =>
    loadStoredScanAutoUpdate()
  );
  const scanHistoryRef = useRef<BarcodeScanRecord[]>(scanHistory);
  const [toasts, setToasts] = useState<FloatingToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const [sortConfig, setSortConfig] = useState<SortConfig>({
    key: 'indice',
    direction: 'asc',
  });

  const [drawerItem, setDrawerItem] = useState<EquipmentItem | null>(null);
  const [isNewItem, setIsNewItem] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBulkPdfModal, setShowBulkPdfModal] = useState(false);
  const [showBackupRestoreModal, setShowBackupRestoreModal] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [backupProgressMsg, setBackupProgressMsg] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [cloudError, setCloudError] = useState<string>('');
  const [assignModalState, setAssignModalState] = useState<{
    open: boolean;
    equipment?: EquipmentItem | null;
    person?: PersonnelMember | null;
  }>({ open: false });
  const [pdfPreviewState, setPdfPreviewState] = useState<{
    equipment: EquipmentItem;
    certificateId?: string;
  } | null>(null);
  const [confirmRequest, setConfirmRequest] =
    useState<ConfirmDialogRequest | null>(null);

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message }]);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 5000);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    scanHistoryRef.current = scanHistory;
  }, [scanHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(SCAN_DESTINATION_STORAGE_KEY, scanDestination);
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [scanDestination]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SCAN_AUTO_UPDATE_STORAGE_KEY,
        String(scanAutoUpdate)
      );
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [scanAutoUpdate]);

  const removeAssignedFromScanHistory = useCallback(
    async (equipment: EquipmentItem) => {
      const existsLocally = scanHistoryRef.current.some(
        (r) => r.status === 'FOUND' && r.equipmentId === equipment.id
      );
      if (existsLocally) {
        const nextHistory = scanHistoryRef.current.filter(
          (r) => !(r.status === 'FOUND' && r.equipmentId === equipment.id)
        );
        scanHistoryRef.current = nextHistory;
        setScanHistory(nextHistory);
      }

      try {
        const deletedRemotely =
          await deleteBarcodeScanByEquipmentIdFromFirestore(equipment.id);
        if (existsLocally || deletedRemotely) {
          const serieLabel =
            equipment.serie.trim() || equipment.codigoSical.trim() || 'S/N';
          showToast(
            `Equipo ${serieLabel} retirado de la lista de pistoleo por asignación`
          );
        }
      } catch (err) {
        setCloudError(
          formatCloudWriteError(
            'retirar el equipo de la lista de pistoleo',
            err
          )
        );
      }
    },
    [showToast]
  );

  // Also evict items from the shared Firestore scan session when a real-time
  // update reflects that the equipment was assigned externally.
  useEffect(() => {
    if (
      !equipmentSynced ||
      !barcodeScansSynced ||
      scanHistory.length === 0 ||
      items.length === 0
    ) {
      return;
    }
    const nowMs = Date.now();
    const byId = new Map<string, EquipmentItem>();
    items.forEach((eq) => byId.set(eq.id, eq));

    const toRemove: { id: string; label: string }[] = [];
    for (const r of scanHistory) {
      if (r.status !== 'FOUND' || !r.equipmentId) continue;
      const eq = byId.get(r.equipmentId);
      if (!eq || !isEquipmentAssignedState(eq)) continue;

      // Skip items that were already assigned and only inspected with auto-update off
      const scannedWhileAlreadyAssigned =
        !r.locationUpdated &&
        (r.responsable.trim() !== '' ||
          r.dniResponsable.trim() !== '' ||
          r.ubicacionActual.trim().toUpperCase() === 'ASIGNADO');
      if (scannedWhileAlreadyAssigned) continue;

      // Brief grace window after scanning to avoid transient snapshot races
      const scannedMs = Date.parse(r.scannedAtIso);
      if (!Number.isNaN(scannedMs) && nowMs - scannedMs < 4000) continue;

      toRemove.push({
        id: r.equipmentId,
        label: eq.serie.trim() || eq.codigoSical.trim() || 'S/N',
      });
    }

    if (toRemove.length === 0) return;
    const removeIds = new Set(toRemove.map((t) => t.id));
    const nextHistory = scanHistory.filter(
      (r) =>
        !(r.status === 'FOUND' && r.equipmentId && removeIds.has(r.equipmentId))
    );
    scanHistoryRef.current = nextHistory;
    setScanHistory(nextHistory);
    toRemove.forEach((t) => {
      void deleteBarcodeScanByEquipmentIdFromFirestore(t.id).catch(() => {
        // Ignore deletion race when another machine removes it first
      });
      showToast(
        `Equipo ${t.label} retirado de la lista de pistoleo por asignación`
      );
    });
  }, [equipmentSynced, barcodeScansSynced, items, scanHistory, showToast]);

  const requestActionConfirmation = useCallback(
    (params: {
      variant: ToastVariant;
      title: string;
      detail: string;
      meta: ToastMetaItem[];
      badgeLabel?: string;
      confirmLabel?: string;
      submittingLabel?: string;
      execute: () => Promise<boolean>;
    }): Promise<boolean> => {
      return new Promise((resolve) => {
        const id = `confirm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setConfirmRequest({
          id,
          variant: params.variant,
          title: params.title,
          detail: params.detail,
          meta: params.meta,
          badgeLabel: params.badgeLabel,
          confirmLabel: params.confirmLabel,
          submittingLabel: params.submittingLabel,
          onConfirm: async () => {
            const ok = await params.execute();
            setConfirmRequest(null);
            resolve(ok);
            return ok;
          },
          onCancel: () => {
            setConfirmRequest(null);
            resolve(false);
          },
        });
      });
    },
    []
  );

  // Clean up very old keys
  useEffect(() => {
    try {
      LEGACY_STORAGE_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Auth listener
  useEffect(() => {
    let active = true;

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;

      if (!nextUser) {
        setUser(null);
        setUserDisplayName('');
        setIsAuthorized(false);
        setUserRole(null);
        setCanViewHistory(false);
        setWorkspace(null);
        setAccessRequest(null);
        setItems([]);
        setPersonnel([]);
        setAuditLogs([]);
        setEquipmentSynced(false);
        setPersonnelSynced(false);
        setAuthLoading(false);
        return;
      }

      setAuthError('');
      setUser(nextUser);
      setAuthLoading(true);
      try {
        const res = await initializeUserAndCheckAccess(nextUser);
        if (!active) return;
        setIsAuthorized(res.authorized);
        setUserRole(res.role);
        setCanViewHistory(res.canViewHistory);
        setUserDisplayName(res.displayName);
        setWorkspace(res.workspace);
        setAccessRequest(res.accessRequest);
      } catch (err) {
        if (!active) return;
        setAuthError(
          err instanceof Error
            ? err.message
            : 'No se pudo verificar el acceso en la nube.'
        );
        setIsAuthorized(false);
        setCanViewHistory(false);
      } finally {
        if (active) {
          setAuthLoading(false);
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Real-time Firestore subscriptions when authorized
  useEffect(() => {
    if (!user || !isAuthorized || !user.email) {
      setScanHistory([]);
      setBarcodeScansSynced(false);
      return;
    }

    const isAdmin = userRole === 'ADMIN';
    const unsubs = [
      subscribeToWorkspace((ws) => setWorkspace(ws)),
      subscribeToEquipment(user.email, isAdmin, (nextItems) => {
        setItems(nextItems);
        setEquipmentSynced(true);
      }),
      subscribeToPersonnel(user.email, isAdmin, (nextPersonnel) => {
        setPersonnel(nextPersonnel);
        setPersonnelSynced(true);
      }),
      subscribeToBarcodeScans((nextScans) => {
        setScanHistory(nextScans);
        setBarcodeScansSynced(true);
      }),
    ];

    if (isAdmin) {
      unsubs.push(
        subscribeToAuthorizedUsers((members) => setAuthorizedUsers(members)),
        subscribeToAccessRequests((reqs) => setAccessRequests(reqs))
      );
    } else {
      unsubs.push(
        subscribeToOwnAuthorizedMember(user.email, (member) => {
          setCanViewHistory(member?.canViewHistory === true);
        })
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, isAuthorized, userRole]);

  // Real-time Audit Logs subscription (only when permitted to view history)
  useEffect(() => {
    if (!user || !isAuthorized || !user.email) {
      setAuditLogs([]);
      return;
    }
    const isAdminUser =
      userRole === 'ADMIN' ||
      user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
    if (!isAdminUser && !canViewHistory) {
      setAuditLogs([]);
      return;
    }
    return subscribeToAuditLogs(user.email, isAdminUser, (nextLogs) => {
      setAuditLogs(nextLogs);
    });
  }, [user, isAuthorized, userRole, canViewHistory]);

  // Keep userRole synced if workspace editors change live
  useEffect(() => {
    if (!user?.email || !workspace) return;
    if (user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
      setUserRole('ADMIN');
      setCanViewHistory(true);
      return;
    }
    const emailLower = user.email.toLowerCase();
    if (!workspace.allowedEmails.includes(emailLower)) {
      setIsAuthorized(false);
      setUserRole(null);
      setCanViewHistory(false);
      return;
    }
    setUserRole(
      workspace.editorEmails.includes(emailLower) ? 'EDITOR' : 'VIEWER'
    );
  }, [workspace, user]);

  // One-time migration of existing localStorage personnel records to Firestore when Admin connects
  // (Automatic sample equipment loading on reload is intentionally disabled)
  useEffect(() => {
    if (
      !user ||
      userRole !== 'ADMIN' ||
      !workspace ||
      !equipmentSynced ||
      !personnelSynced ||
      migrationAttemptedRef.current
    ) {
      return;
    }
    migrationAttemptedRef.current = true;

    try {
      if (localStorage.getItem(CLOUD_MIGRATED_KEY) === '1') return;

      const rawPer = localStorage.getItem(LOCAL_PERSONNEL_KEY);
      const localPerRaw: PersonnelMember[] = rawPer ? JSON.parse(rawPer) : [];

      const runMigration = async () => {
        if (
          personnel.length === 0 &&
          Array.isArray(localPerRaw) &&
          localPerRaw.length > 0
        ) {
          const shiftedCount = localPerRaw.filter(
            (p) =>
              p &&
              typeof p.nombreApellido === 'string' &&
              typeof p.cargo === 'string' &&
              /^\d{6,9}$/.test(p.nombreApellido.trim()) &&
              /[A-Za-zÁÉÍÓÚÑ]/.test(p.cargo)
          ).length;

          const cleanedPersonnel =
            shiftedCount >= Math.max(1, Math.floor(localPerRaw.length * 0.25))
              ? localPerRaw.map((p) =>
                  /^\d{6,9}$/.test(String(p.nombreApellido || '').trim()) &&
                  /[A-Za-zÁÉÍÓÚÑ]/.test(String(p.cargo || ''))
                    ? {
                        ...p,
                        dni: String(p.nombreApellido || '').trim(),
                        nombreApellido: String(p.cargo || '')
                          .trim()
                          .toUpperCase(),
                        cargo: String(p.area || '').trim().toUpperCase(),
                        area: '',
                      }
                    : p
                )
              : localPerRaw;

          await batchImportPersonnelToFirestore(
            cleanedPersonnel,
            'append',
            [],
            workspace.allowedEmails,
            user.uid
          );
        }

        localStorage.setItem(CLOUD_MIGRATED_KEY, '1');
      };

      void runMigration();
    } catch {
      // Ignore localStorage parsing issues
    }
  }, [user, userRole, workspace, equipmentSynced, personnelSynced, items.length, personnel.length]);

  const canEdit = userRole === 'ADMIN' || userRole === 'EDITOR';
  const isBootstrapAdmin =
    user?.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
  const isAdmin = userRole === 'ADMIN' || isBootstrapAdmin;
  const effectiveCanViewHistory = isAdmin || canViewHistory;

  useEffect(() => {
    if (activeTab === 'historial' && !effectiveCanViewHistory) {
      setActiveTab('inventario');
    }
  }, [activeTab, effectiveCanViewHistory]);

  const visibleNavItems = useMemo(
    () =>
      NAV_ITEMS.filter(
        (nav) => nav.id !== 'historial' || effectiveCanViewHistory
      ),
    [effectiveCanViewHistory]
  );

  const allowedEmails = useMemo(
    () => workspace?.allowedEmails || [BOOTSTRAP_ADMIN_EMAIL],
    [workspace]
  );

  const isPipingView = activeTab === 'piping';

  const masterItems = useMemo(
    () => items.filter((i) => i.seccion !== 'PIPING'),
    [items]
  );

  const pipingItems = useMemo(
    () => items.filter((i) => i.seccion === 'PIPING'),
    [items]
  );

  const activeSectionItems = isPipingView ? pipingItems : masterItems;
  const activeFilters = isPipingView ? pipingFilters : filters;
  const setActiveFilters = isPipingView ? setPipingFilters : setFilters;

  const metrics = useMemo(() => {
    const source = activeSectionItems;
    const total = source.length;
    const vigentes = source.filter((i) => i.estadoActual === 'VIGENTE').length;
    const porCalibrar = source.filter(
      (i) => i.estadoActual === 'POR CALIBRAR'
    ).length;
    const vencidos = source.filter((i) => i.estadoActual === 'VENCIDO').length;
    const disponibles = source.filter(
      (i) => getEquipmentAvailability(i).code === 'DISPONIBLE'
    ).length;
    const asignados = source.filter(
      (i) => getEquipmentAvailability(i).code === 'ASIGNADO'
    ).length;
    return { total, vigentes, porCalibrar, vencidos, disponibles, asignados };
  }, [activeSectionItems]);

  const nextIndex = useMemo(() => {
    if (items.length === 0) return 1;
    return Math.max(...items.map((i) => i.indice)) + 1;
  }, [items]);

  const locationOptions = useMemo(() => getLocationOptions(items), [items]);
  const activeSectionLocationOptions = useMemo(
    () => getLocationOptions(activeSectionItems),
    [activeSectionItems]
  );

  const sampleEquipmentCount = useMemo(
    () => items.filter((i) => isSampleEquipmentCode(i.codigoSical)).length,
    [items]
  );

  const filteredAndSortedItems = useMemo(() => {
    const q = activeFilters.search.trim().toLowerCase();

    const filtered = activeSectionItems.filter((item) => {
      if (q) {
        const haystack = [
          item.codigoSical,
          item.descripcion,
          item.serie,
          item.marca,
          item.modelo,
          item.grEnvio,
          item.grRecepcion,
          item.dni,
          item.nombreApellido,
          item.area,
          item.certificado,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      if (
        activeFilters.estadoActual &&
        item.estadoActual !== activeFilters.estadoActual
      )
        return false;
      if (
        activeFilters.estadoActual2 &&
        item.estadoActual2 !== activeFilters.estadoActual2
      )
        return false;
      if (
        activeFilters.ubicacionActual &&
        item.ubicacionActual !== activeFilters.ubicacionActual
      )
        return false;
      if (activeFilters.tipo && item.tipo !== activeFilters.tipo) return false;
      if (activeFilters.marca && item.marca !== activeFilters.marca)
        return false;
      if (
        activeFilters.frecuencia &&
        item.frecuenciaCalibracion !== activeFilters.frecuencia
      )
        return false;
      if (activeFilters.area && item.area !== activeFilters.area) return false;
      if (
        activeFilters.contenedor &&
        item.contenedor !== activeFilters.contenedor
      )
        return false;

      if (activeFilters.soloAsignados === 'assigned') {
        if (!item.dni && !item.nombreApellido) return false;
      } else if (activeFilters.soloAsignados === 'unassigned') {
        if (item.dni || item.nombreApellido) return false;
      }

      if (activeFilters.disponibilidad !== 'all') {
        const avail = getEquipmentAvailability(item);
        if (
          activeFilters.disponibilidad === 'DISPONIBLE' &&
          avail.code !== 'DISPONIBLE'
        ) {
          return false;
        }
        if (
          activeFilters.disponibilidad === 'SIN_STOCK' &&
          avail.code === 'DISPONIBLE'
        ) {
          return false;
        }
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      const dir = sortConfig.direction === 'asc' ? 1 : -1;
      if (sortConfig.key === 'dg') {
        const dgA = calculateDG(a.vencimientoCalibracion);
        const dgB = calculateDG(b.vencimientoCalibracion);
        if (dgA === null && dgB === null) return 0;
        if (dgA === null) return 1 * dir;
        if (dgB === null) return -1 * dir;
        return (dgA - dgB) * dir;
      }

      const valA = a[sortConfig.key];
      const valB = b[sortConfig.key];

      if (typeof valA === 'number' && typeof valB === 'number') {
        return (valA - valB) * dir;
      }
      return (
        String(valA || '').localeCompare(String(valB || ''), 'es', {
          numeric: true,
        }) * dir
      );
    });
  }, [activeSectionItems, activeFilters, sortConfig]);

  // --- Auth Handlers ---
  const handleGoogleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError('');
    try {
      await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    } catch (err) {
      setAuthError(formatAuthError(err));
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleRequestAccess = async () => {
    if (!user) return;
    setAuthError('');
    try {
      const req = await submitAccessRequest(user);
      setAccessRequest(req);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'No se pudo enviar la solicitud de acceso.'
      );
    }
  };

  const handleCheckExistingBarcodeScan = useCallback(
    async (equipmentId: string): Promise<BarcodeScanRecord | null> => {
      return getBarcodeScanByEquipmentId(equipmentId);
    },
    []
  );

  const handleAddBarcodeScan = useCallback(
    async (
      record: BarcodeScanRecord
    ): Promise<{ created: boolean; existing?: BarcodeScanRecord }> => {
      return saveBarcodeScanToFirestore(record, {
        uid: user?.uid,
        email: user?.email,
        displayName: user?.displayName || user?.email?.split('@')[0],
      });
    },
    [user]
  );

  if (authLoading || !user || !isAuthorized) {
    return (
      <>
        <div className="fixed top-4 right-4 z-40">
          <PWAInstallButton />
        </div>
        <AuthGate
          loading={authLoading}
          user={user}
          authError={authError}
          accessRequest={accessRequest}
          onGoogleSignIn={handleGoogleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onSignOut={handleSignOut}
          onRequestAccess={handleRequestAccess}
        />
        <OfflineIndicator />
      </>
    );
  }

  const runCloudWrite = async (
    actionLabel: string,
    task: Promise<void>
  ): Promise<boolean> => {
    setCloudError('');
    try {
      await task;
      return true;
    } catch (err) {
      setCloudError(formatCloudWriteError(actionLabel, err));
      return false;
    }
  };

  const recordAudit = (params: {
    action: AuditAction;
    equipmentId: string;
    codigoSical: string;
    equipmentDescription: string;
    equipmentSerie?: string;
    custodianName?: string;
    custodianDni?: string;
    details: string;
  }) => {
    if (!user) return;
    void logEquipmentAuditEvent({
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorName: userDisplayName || user.displayName || user.email || 'Usuario',
      action: params.action,
      equipmentId: params.equipmentId,
      codigoSical: params.codigoSical,
      equipmentDescription: params.equipmentDescription,
      equipmentSerie: params.equipmentSerie,
      custodianName: params.custodianName,
      custodianDni: params.custodianDni,
      details: params.details,
      allowedEmails,
    }).catch((err) => {
      setCloudError(
        formatCloudWriteError('registrar el historial de movimientos', err)
      );
    });
  };

  const handleSortChange = (key: SortConfig['key']) => {
    setSortConfig((prev) => ({
      key,
      direction:
        prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const handleOpenNew = () => {
    if (!canEdit) return;
    setIsNewItem(true);
    setDrawerItem({
      ...createEmptyEquipment(nextIndex),
      seccion: activeTab === 'piping' ? 'PIPING' : 'MASTER',
    });
  };

  const handleSelectItem = (item: EquipmentItem) => {
    setIsNewItem(false);
    setDrawerItem(item);
  };

  const handleSaveItem = async (rawSaved: EquipmentItem) => {
    if (!canEdit || !user) {
      setDrawerItem(null);
      return;
    }
    const hasAssignee =
      rawSaved.dni.trim() !== '' || rawSaved.nombreApellido.trim() !== '';
    const resolvedEstado = rawSaved.vencimientoCalibracion.trim()
      ? inferEstadoFromVencimiento(rawSaved.vencimientoCalibracion)
      : rawSaved.estadoActual;
    const resolvedUbicacion: UbicacionActual =
      hasAssignee && rawSaved.ubicacionActual !== 'ASIGNADO'
        ? 'ASIGNADO'
        : rawSaved.ubicacionActual;
    const prevAutoEstado2 = inferEstado2(
      rawSaved.estadoActual,
      rawSaved.ubicacionActual
    );
    const shouldSyncEstado2 =
      resolvedUbicacion !== rawSaved.ubicacionActual ||
      (resolvedEstado !== rawSaved.estadoActual &&
        (rawSaved.estadoActual2.trim() === '' ||
          rawSaved.estadoActual2.trim().toUpperCase() === prevAutoEstado2));
    const saved: EquipmentItem = {
      ...rawSaved,
      estadoActual: resolvedEstado,
      ubicacionActual: resolvedUbicacion,
      estadoActual2: shouldSyncEstado2
        ? inferEstado2(resolvedEstado, resolvedUbicacion)
        : rawSaved.estadoActual2,
    };
    const creatingNew = isNewItem;
    const prev = creatingNew ? undefined : items.find((i) => i.id === saved.id);
    const change = !creatingNew && prev ? classifyEquipmentChange(prev, saved) : null;

    const executeSave = async (): Promise<boolean> => {
      const ok = await runCloudWrite(
        'guardar los cambios del equipo',
        saveEquipmentToFirestore(saved, creatingNew, allowedEmails, user.uid)
      );
      if (!ok) return false;

      if (saved.certificadosHistorial?.length) {
        const pendingCerts = saved.certificadosHistorial.filter(
          (c) => c.base64Data
        );
        for (const cert of pendingCerts) {
          const certOk = await runCloudWrite(
            'guardar el certificado PDF en Firestore',
            saveCertificateBase64ToFirestore({
              equipmentId: saved.id,
              certId: cert.id,
              fileName: cert.fileName,
              base64Data: cert.base64Data || '',
              sizeBytes: cert.sizeBytes || 0,
              calibrationDate: cert.calibrationDate,
              uploadedBy: cert.uploadedBy,
              allowedEmails,
              uid: user.uid,
            }).then(() => {})
          );
          if (!certOk) break;
        }
      }

      if (creatingNew) {
        recordAudit({
          action: 'CREACION',
          equipmentId: saved.id,
          codigoSical: saved.codigoSical,
          equipmentDescription: saved.descripcion,
          equipmentSerie: saved.serie,
          custodianName: saved.nombreApellido,
          custodianDni: saved.dni,
          details: `Nuevo equipo registrado (Ítem #${saved.indice}) · Serie: ${
            saved.serie || '—'
          } · Ubicación: ${saved.ubicacionActual} · Estado: ${saved.estadoActual}`,
        });
      } else if (change) {
        recordAudit({
          action: change.action,
          equipmentId: saved.id,
          codigoSical: saved.codigoSical,
          equipmentDescription: saved.descripcion,
          equipmentSerie: saved.serie,
          custodianName:
            change.action === 'DEVOLUCION'
              ? prev?.nombreApellido
              : saved.nombreApellido,
          custodianDni:
            change.action === 'DEVOLUCION' ? prev?.dni : saved.dni,
          details: change.details,
        });
      }

      if (
        !creatingNew &&
        (change?.action === 'ASIGNACION' ||
          (isEquipmentAssignedState(saved) &&
            (!prev || !isEquipmentAssignedState(prev))))
      ) {
        removeAssignedFromScanHistory(saved);
      }

      setDrawerItem(null);
      return true;
    };

    const eqLabel = getToastEquipmentLabel(saved);
    const sicalCode = getToastEquipmentSical(saved);
    const serieCode = getToastEquipmentSerie(saved);

    if (creatingNew) {
      await requestActionConfirmation({
        variant: 'create-equipment',
        title: '¿Confirmar registro de equipo?',
        detail: `¿Deseas registrar el equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) en el Inventario Maestro?`,
        meta: [
          { label: 'Equipo', value: eqLabel },
          { label: 'Código SICAL', value: sicalCode, mono: true },
          { label: 'N° de Serie', value: serieCode, mono: true },
          { label: 'Ubicación inicial', value: saved.ubicacionActual || '—' },
        ],
        execute: executeSave,
      });
      return;
    }

    if (change?.action === 'ASIGNACION') {
      const personName =
        saved.nombreApellido.trim() ||
        (saved.dni.trim() ? `DNI ${saved.dni.trim()}` : 'Trabajador');
      await requestActionConfirmation({
        variant: 'assign',
        title: '¿Confirmar asignación de equipo?',
        detail: `¿Deseas asignar el equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) a ${personName}?`,
        meta: [
          { label: 'Equipo', value: eqLabel },
          { label: 'Código SICAL', value: sicalCode, mono: true },
          { label: 'N° de Serie', value: serieCode, mono: true },
          { label: 'Trabajador', value: personName },
          ...(saved.dni.trim()
            ? [{ label: 'DNI', value: saved.dni.trim(), mono: true }]
            : []),
        ],
        execute: executeSave,
      });
      return;
    }

    if (change?.action === 'DEVOLUCION' && prev) {
      const personName =
        prev.nombreApellido.trim() ||
        (prev.dni.trim() ? `DNI ${prev.dni.trim()}` : 'el trabajador');
      await requestActionConfirmation({
        variant: 'return',
        title: '¿Confirmar devolución de equipo?',
        detail: `¿Deseas registrar la devolución del equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) por parte de ${personName}?`,
        meta: [
          { label: 'Equipo', value: eqLabel },
          { label: 'Código SICAL', value: sicalCode, mono: true },
          { label: 'N° de Serie', value: serieCode, mono: true },
          { label: 'Devuelto por', value: personName },
          ...(prev.dni.trim()
            ? [{ label: 'DNI', value: prev.dni.trim(), mono: true }]
            : []),
        ],
        execute: executeSave,
      });
      return;
    }

    await executeSave();
  };

  const handleUpdateInline = async (updated: EquipmentItem) => {
    if (!canEdit || !user) return;
    const prev = items.find((i) => i.id === updated.id);
    const ok = await runCloudWrite(
      'actualizar el equipo',
      saveEquipmentToFirestore(updated, false, allowedEmails, user.uid)
    );
    if (!ok) return;
    if (prev) {
      const change = classifyEquipmentChange(prev, updated);
      if (change) {
        recordAudit({
          action: change.action,
          equipmentId: updated.id,
          codigoSical: updated.codigoSical,
          equipmentDescription: updated.descripcion,
          equipmentSerie: updated.serie,
          custodianName:
            change.action === 'DEVOLUCION'
              ? prev.nombreApellido
              : updated.nombreApellido,
          custodianDni:
            change.action === 'DEVOLUCION' ? prev.dni : updated.dni,
          details: change.details,
        });
      }
    }
    if (
      isEquipmentAssignedState(updated) &&
      (!prev || !isEquipmentAssignedState(prev))
    ) {
      removeAssignedFromScanHistory(updated);
    }
  };

  const handleAutoPersistCertificates = async (updated: EquipmentItem) => {
    if (!canEdit || !user) return;
    const prev = items.find((i) => i.id === updated.id);
    setCloudError('');
    try {
      await saveEquipmentToFirestore(updated, false, allowedEmails, user.uid);
    } catch (err) {
      setCloudError(
        formatCloudWriteError('guardar la URL del certificado PDF', err)
      );
      throw err;
    }
    setDrawerItem(updated);
    if (prev) {
      const change = classifyEquipmentChange(prev, updated);
      if (change) {
        recordAudit({
          action: change.action,
          equipmentId: updated.id,
          codigoSical: updated.codigoSical,
          equipmentDescription: updated.descripcion,
          equipmentSerie: updated.serie,
          custodianName: updated.nombreApellido,
          custodianDni: updated.dni,
          details: change.details,
        });
      }
    }
  };

  const handleDeleteItem = async (id: string) => {
    if (!canEdit) {
      setDrawerItem(null);
      return;
    }
    const target = items.find((i) => i.id === id);
    const certIds = (target?.certificadosHistorial || []).map((c) => c.id);
    setDrawerItem(null);
    const ok = await runCloudWrite(
      'eliminar el equipo',
      deleteEquipmentFromFirestore(id, certIds)
    );
    if (!ok) return;
    if (target) {
      recordAudit({
        action: 'ELIMINACION',
        equipmentId: target.id,
        codigoSical: target.codigoSical,
        equipmentDescription: target.descripcion,
        equipmentSerie: target.serie,
        custodianName: target.nombreApellido,
        custodianDni: target.dni,
        details: `Equipo eliminado del inventario · Serie: ${
          target.serie || '—'
        } · Última ubicación: ${target.ubicacionActual}`,
      });
    }
  };

  const handleDeleteMultipleItems = async (
    selectedItems: EquipmentItem[]
  ): Promise<boolean> => {
    if (!user || selectedItems.length === 0) {
      return false;
    }
    const count = selectedItems.length;
    const assignedCount = selectedItems.filter(
      (eq) => getEquipmentAvailability(eq).code === 'ASIGNADO'
    ).length;
    const previewCodes = selectedItems
      .slice(0, 5)
      .map((eq) => eq.codigoSical || eq.descripcion || eq.id)
      .join(', ');
    const codesSummary =
      count > 5 ? `${previewCodes} y ${count - 5} más` : previewCodes;

    const meta: ToastMetaItem[] = [
      {
        label: 'Equipos a eliminar',
        value: String(count),
        mono: true,
      },
      {
        label: 'Códigos / Referencias',
        value: codesSummary,
      },
    ];
    if (assignedCount > 0) {
      meta.push({
        label: 'Actualmente asignados',
        value: String(assignedCount),
        mono: true,
      });
    }

    return requestActionConfirmation({
      variant: 'danger',
      title:
        count === 1
          ? '¿Eliminar 1 equipo permanentemente?'
          : `¿Eliminar ${count} equipos permanentemente?`,
      detail:
        count === 1
          ? 'Se eliminará de forma permanente 1 equipo de la base de datos (workspaces/sepcon-main/equipment). Esta acción no se puede deshacer.'
          : `Se eliminarán de forma permanente ${count} equipos de la base de datos (workspaces/sepcon-main/equipment). Esta acción no se puede deshacer.`,
      meta,
      confirmLabel:
        count === 1
          ? 'Eliminar equipo'
          : `Eliminar ${count} equipos`,
      submittingLabel: 'Eliminando...',
      execute: async () => {
        const targets = selectedItems.map((eq) => ({
          id: eq.id,
          legacyCertIds: (eq.certificadosHistorial || [])
            .filter((c) => !c.url || c.url.startsWith('firestore:'))
            .map((c) => c.id),
        }));
        let deletedCount = 0;
        const ok = await runCloudWrite(
          'eliminar los equipos seleccionados',
          deleteMultipleEquipmentFromFirestore(targets).then((res) => {
            deletedCount = res;
          })
        );
        if (!ok) return false;

        const deletedIdSet = new Set(selectedItems.map((eq) => eq.id));
        if (drawerItem && deletedIdSet.has(drawerItem.id)) {
          setDrawerItem(null);
        }

        recordAudit({
          action: 'ELIMINACION',
          equipmentId: 'bulk-delete',
          codigoSical:
            count === 1
              ? selectedItems[0].codigoSical || '—'
              : `MÚLTIPLE (${deletedCount})`,
          equipmentDescription: `${deletedCount} ${
            deletedCount === 1 ? 'equipo eliminado' : 'equipos eliminados'
          }`,
          details: `Eliminación múltiple en Inventario Maestro: ${deletedCount} equipo(s) eliminado(s) permanentemente · Referencias: ${codesSummary}`,
        });
        return true;
      },
    });
  };

  const handleMoveSelectedSection = async (
    selectedItems: EquipmentItem[],
    targetSection: EquipmentSection
  ): Promise<boolean> => {
    if (!user || selectedItems.length === 0) {
      return false;
    }
    const count = selectedItems.length;
    const toPiping = targetSection === 'PIPING';
    const targetLabel = toPiping ? 'Equipos Piping' : 'Inventario Maestro';
    const previewCodes = selectedItems
      .slice(0, 5)
      .map((eq) => eq.codigoSical || eq.descripcion || eq.id)
      .join(', ');
    const codesSummary =
      count > 5 ? `${previewCodes} y ${count - 5} más` : previewCodes;

    return requestActionConfirmation({
      variant: toPiping ? 'create-person' : 'return',
      badgeLabel: toPiping
        ? 'Traslado a Equipos Piping'
        : 'Retorno a Inventario Maestro',
      title: toPiping
        ? count === 1
          ? '¿Mover 1 equipo a Equipos Piping?'
          : `¿Mover ${count} equipos a Equipos Piping?`
        : count === 1
          ? '¿Devolver 1 equipo a Inventario Maestro?'
          : `¿Devolver ${count} equipos a Inventario Maestro?`,
      detail: toPiping
        ? `Se trasladarán ${count === 1 ? '1 equipo' : `${count} equipos`} a la sección «Equipos Piping». Sus códigos SICAL, series, estados, asignaciones, certificados PDF e historial permanecerán 100% intactos.`
        : `Se devolverán ${count === 1 ? '1 equipo' : `${count} equipos`} a la sección «Inventario Maestro». Sus códigos SICAL, series, estados, asignaciones, certificados PDF e historial permanecerán 100% intactos.`,
      meta: [
        {
          label: toPiping ? 'Equipos a mover' : 'Equipos a devolver',
          value: String(count),
          mono: true,
        },
        {
          label: 'Destino',
          value: targetLabel,
        },
        {
          label: 'Códigos / Referencias',
          value: codesSummary,
        },
      ],
      confirmLabel: toPiping
        ? count === 1
          ? 'Mover a Piping'
          : `Mover ${count} equipos`
        : count === 1
          ? 'Devolver a Maestro'
          : `Devolver ${count} equipos`,
      submittingLabel: toPiping ? 'Moviendo...' : 'Devolviendo...',
      execute: async () => {
        let movedCount = 0;
        const ok = await runCloudWrite(
          toPiping
            ? 'mover los equipos a Equipos Piping'
            : 'devolver los equipos a Inventario Maestro',
          moveEquipmentSectionInFirestore(
            selectedItems.map((eq) => eq.id),
            targetSection
          ).then((res) => {
            movedCount = res;
          })
        );
        if (!ok) return false;

        const movedIdSet = new Set(selectedItems.map((eq) => eq.id));
        if (drawerItem && movedIdSet.has(drawerItem.id)) {
          setDrawerItem(null);
        }

        recordAudit({
          action: 'EDICION',
          equipmentId: toPiping ? 'bulk-move-piping' : 'bulk-move-master',
          codigoSical:
            count === 1
              ? selectedItems[0].codigoSical || '—'
              : `MÚLTIPLE (${movedCount})`,
          equipmentDescription: `${movedCount} ${
            movedCount === 1 ? 'equipo trasladado' : 'equipos trasladados'
          }`,
          details: toPiping
            ? `Traslado a sección Equipos Piping: ${movedCount} equipo(s) movido(s) sin alterar datos, certificados ni historial · Referencias: ${codesSummary}`
            : `Retorno a sección Inventario Maestro: ${movedCount} equipo(s) devuelto(s) sin alterar datos, certificados ni historial · Referencias: ${codesSummary}`,
        });
        return true;
      },
    });
  };

  const handleDuplicateItem = async (source: EquipmentItem) => {
    if (!canEdit || !user) return;
    const copy: EquipmentItem = {
      ...source,
      id: sanitizeDocId(
        `eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        'eq'
      ),
      indice: nextIndex,
      serie: source.serie ? `${source.serie}-COPIA` : '',
      certificadoPdfUrl: '',
      certificadoPdfNombre: '',
      certificadoPdfFecha: '',
      certificadosHistorial: [],
    };
    const eqLabel = getToastEquipmentLabel(copy);
    const sicalCode = getToastEquipmentSical(copy);
    const serieCode = getToastEquipmentSerie(copy);

    await requestActionConfirmation({
      variant: 'create-equipment',
      title: '¿Confirmar registro de equipo?',
      detail: `¿Deseas registrar el equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) en el Inventario Maestro?`,
      meta: [
        { label: 'Equipo', value: eqLabel },
        { label: 'Código SICAL', value: sicalCode, mono: true },
        { label: 'N° de Serie', value: serieCode, mono: true },
        { label: 'Ubicación inicial', value: copy.ubicacionActual || '—' },
      ],
      execute: async () => {
        const ok = await runCloudWrite(
          'duplicar el equipo',
          saveEquipmentToFirestore(copy, true, allowedEmails, user.uid)
        );
        if (!ok) return false;
        setIsNewItem(false);
        setDrawerItem(copy);
        recordAudit({
          action: 'CREACION',
          equipmentId: copy.id,
          codigoSical: copy.codigoSical,
          equipmentDescription: copy.descripcion,
          equipmentSerie: copy.serie,
          custodianName: copy.nombreApellido,
          custodianDni: copy.dni,
          details: `Equipo duplicado desde ${
            source.codigoSical || source.descripcion
          } (nuevo ítem #${copy.indice})`,
        });
        return true;
      },
    });
  };

  const handleImportItems = async (imported: EquipmentItem[]) => {
    if (!canEdit || !user) return;
    setCloudError('');
    try {
      const result = await upsertImportedEquipmentToFirestore(
        imported,
        items,
        allowedEmails,
        user.uid
      );
      recordAudit({
        action: 'IMPORTACION',
        equipmentId: 'bulk-import',
        codigoSical: 'CARGA MASIVA',
        equipmentDescription: `${imported.length} equipo(s)`,
        details: `Carga masiva protegida (Sumar y Actualizar): ${result.createdCount} equipo(s) nuevo(s) agregado(s) y ${result.updatedCount} existente(s) actualizado(s) conservando sus certificados PDF.`,
      });
    } catch (err) {
      setCloudError(formatCloudWriteError('importar los equipos', err));
    }
  };

  const handleDownloadFullBackup = async () => {
    if (!isBootstrapAdmin || exportingBackup) return;
    setCloudError('');
    setExportingBackup(true);
    setBackupProgressMsg('Preparando respaldo...');
    try {
      await exportFullSystemBackup((msg) => setBackupProgressMsg(msg));
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el respaldo total (.JSON).'
      );
    } finally {
      setExportingBackup(false);
      setBackupProgressMsg('');
    }
  };

  const handleClearAuditHistory = async () => {
    if (user?.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL) return;
    await runCloudWrite(
      'limpiar el historial de movimientos',
      clearAuditLogsInFirestore(auditLogs.map((l) => l.id))
    );
  };

  const handleDeleteSampleEquipment = async () => {
    if (!isBootstrapAdmin || !user) return;
    setMobileMenuOpen(false);
    const realCount = items.length - sampleEquipmentCount;

    await requestActionConfirmation({
      variant: 'danger',
      title: '¿Eliminar datos de ejemplo (8080-...)?',
      detail:
        sampleEquipmentCount > 0
          ? `Se eliminarán en lote de Firestore únicamente los ${sampleEquipmentCount} registro(s) cuyo código SICAL comienza con "8080-". Los ${realCount} equipo(s) reales (códigos B...) y sus certificados PDF quedarán 100% intactos.`
          : 'Se revisará Firestore para eliminar en lote únicamente cualquier registro cuyo código SICAL comience con "8080-", dejando 100% intactos los equipos reales (códigos B...) y sus certificados PDF.',
      meta: [
        {
          label: 'Registros 8080-... detectados',
          value: String(sampleEquipmentCount),
          mono: true,
        },
        {
          label: 'Equipos reales intactos',
          value: String(realCount),
          mono: true,
        },
      ],
      execute: async () => {
        let result = { deletedCount: 0, keptCount: realCount };
        const ok = await runCloudWrite(
          'eliminar los datos de ejemplo',
          deleteSampleEquipmentFromFirestore().then((res) => {
            result = res;
          })
        );
        if (!ok) return false;

        if (drawerItem && isSampleEquipmentCode(drawerItem.codigoSical)) {
          setDrawerItem(null);
        }

        if (result.deletedCount > 0) {
          recordAudit({
            action: 'ELIMINACION',
            equipmentId: 'bulk-sample-cleanup',
            codigoSical: '8080-*',
            equipmentDescription: `${result.deletedCount} registro(s) de ejemplo`,
            details: `Limpieza en lote de datos de ejemplo: ${result.deletedCount} registro(s) eliminado(s) únicamente con código SICAL "8080-..."; ${result.keptCount} equipo(s) real(es) conservado(s) intacto(s) con sus certificados PDF.`,
          });
        }
        return true;
      },
    });
  };

  const handleSavePerson = async (
    person: PersonnelMember,
    isNew: boolean
  ): Promise<boolean> => {
    if (!canEdit || !user) return false;
    if (!isNew) {
      return runCloudWrite(
        'guardar el trabajador',
        savePersonnelToFirestore(person, false, allowedEmails, user.uid)
      );
    }

    const personName = person.nombreApellido.trim() || 'Trabajador';
    const personDni = person.dni.trim() || 'Sin documento';

    return requestActionConfirmation({
      variant: 'create-person',
      title: '¿Confirmar registro de personal?',
      detail: `¿Deseas registrar a ${personName} (DNI: ${personDni}) en la Base de Personal?`,
      meta: [
        { label: 'Trabajador', value: personName },
        { label: 'DNI', value: personDni, mono: true },
        ...(person.cargo.trim()
          ? [{ label: 'Cargo', value: person.cargo.trim() }]
          : []),
        ...(person.area.trim()
          ? [{ label: 'Área', value: person.area.trim() }]
          : []),
      ],
      execute: () =>
        runCloudWrite(
          'guardar el trabajador',
          savePersonnelToFirestore(person, true, allowedEmails, user.uid)
        ),
    });
  };

  const handleDeletePerson = (id: string) => {
    if (!canEdit) return;
    void runCloudWrite(
      'eliminar el trabajador',
      deletePersonnelFromFirestore(id)
    );
  };

  const handleBulkImportPersonnel = (
    members: PersonnelMember[],
    mode: 'append' | 'replace'
  ) => {
    if (!canEdit || !user) return;
    void runCloudWrite(
      'importar la base de personal',
      batchImportPersonnelToFirestore(
        members,
        mode,
        personnel.map((p) => p.id),
        allowedEmails,
        user.uid
      )
    );
  };

  const handleQuickAddPerson = async (person: PersonnelMember) => {
    if (!canEdit || !user) return;
    if (
      personnel.some(
        (p) => p.dni.trim() !== '' && dniMatches(p.dni, person.dni)
      )
    ) {
      return;
    }
    const personName = person.nombreApellido.trim() || 'Trabajador';
    const personDni = person.dni.trim() || 'Sin documento';
    await requestActionConfirmation({
      variant: 'create-person',
      title: '¿Confirmar registro de personal?',
      detail: `¿Deseas registrar a ${personName} (DNI: ${personDni}) en la Base de Personal?`,
      meta: [
        { label: 'Trabajador', value: personName },
        { label: 'DNI', value: personDni, mono: true },
        ...(person.cargo.trim()
          ? [{ label: 'Cargo', value: person.cargo.trim() }]
          : []),
        ...(person.area.trim()
          ? [{ label: 'Área', value: person.area.trim() }]
          : []),
      ],
      execute: () =>
        runCloudWrite(
          'registrar el trabajador',
          savePersonnelToFirestore(person, true, allowedEmails, user.uid)
        ),
    });
  };

  const handleConfirmAssign = async (
    equipmentId: string,
    assignee: AssignmentDetails,
    fechaAsignacion: string,
    ubicacion: UbicacionActual
  ): Promise<boolean> => {
    if (!canEdit || !user) return false;
    const target = items.find((eq) => eq.id === equipmentId);
    if (!target) return false;

    const finalUbicacion: UbicacionActual =
      assignee.dni.trim() !== '' || assignee.nombreApellido.trim() !== ''
        ? 'ASIGNADO'
        : ubicacion;

    const updated: EquipmentItem = {
      ...target,
      dni: assignee.dni,
      nombreApellido: assignee.nombreApellido,
      cargo: assignee.cargo,
      area: assignee.area,
      fechaAsignacion,
      ubicacionActual: finalUbicacion,
      estadoActual2: inferEstado2(target.estadoActual, finalUbicacion),
    };

    const eqLabel = getToastEquipmentLabel(updated);
    const sicalCode = getToastEquipmentSical(updated);
    const serieCode = getToastEquipmentSerie(updated);
    const personName =
      assignee.nombreApellido.trim() ||
      (assignee.dni.trim() ? `DNI ${assignee.dni.trim()}` : 'Trabajador');

    return requestActionConfirmation({
      variant: 'assign',
      title: '¿Confirmar asignación de equipo?',
      detail: `¿Deseas asignar el equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) a ${personName}?`,
      meta: [
        { label: 'Equipo', value: eqLabel },
        { label: 'Código SICAL', value: sicalCode, mono: true },
        { label: 'N° de Serie', value: serieCode, mono: true },
        { label: 'Trabajador', value: personName },
        ...(assignee.dni.trim()
          ? [{ label: 'DNI', value: assignee.dni.trim(), mono: true }]
          : []),
      ],
      execute: async () => {
        const ok = await runCloudWrite(
          'asignar el equipo',
          saveEquipmentToFirestore(updated, false, allowedEmails, user.uid)
        );
        if (!ok) return false;
        recordAudit({
          action: 'ASIGNACION',
          equipmentId: updated.id,
          codigoSical: updated.codigoSical,
          equipmentDescription: updated.descripcion,
          equipmentSerie: updated.serie,
          custodianName: assignee.nombreApellido,
          custodianDni: assignee.dni,
          details: `Asignado a ${assignee.nombreApellido || '—'} (DNI: ${
            assignee.dni || '—'
          }, Cargo: ${assignee.cargo || '—'}, Área: ${
            assignee.area || '—'
          }) · Ubicación: ${finalUbicacion} · Fecha: ${fechaAsignacion || '—'}`,
        });

        if (isEquipmentAssignedState(updated)) {
          removeAssignedFromScanHistory(updated);
        }

        if (
          assignee.saveToPersonnel &&
          (assignee.dni || assignee.nombreApellido) &&
          !personnel.some(
            (p) => p.dni.trim() !== '' && dniMatches(p.dni, assignee.dni)
          )
        ) {
          await runCloudWrite(
            'registrar el trabajador',
            savePersonnelToFirestore(
              {
                id: sanitizeDocId(`per-q-${Date.now()}`, 'per'),
                dni: assignee.dni,
                nombreApellido: assignee.nombreApellido,
                cargo: assignee.cargo,
                area: assignee.area,
                estado: 'ACTIVO',
              },
              true,
              allowedEmails,
              user.uid
            )
          );
        }
        return true;
      },
    });
  };

  const handleReturnToWarehouse = async (item: EquipmentItem) => {
    if (!canEdit || !user) return;
    const updated: EquipmentItem = {
      ...item,
      dni: '',
      nombreApellido: '',
      cargo: '',
      area: '',
      fechaAsignacion: '',
      ubicacionActual: 'ALMACEN',
      estadoActual2: inferEstado2(item.estadoActual, 'ALMACEN'),
    };

    const eqLabel = getToastEquipmentLabel(item);
    const sicalCode = getToastEquipmentSical(item);
    const serieCode = getToastEquipmentSerie(item);
    const personName =
      item.nombreApellido.trim() ||
      (item.dni.trim() ? `DNI ${item.dni.trim()}` : 'el trabajador');

    await requestActionConfirmation({
      variant: 'return',
      title: '¿Confirmar devolución de equipo?',
      detail: `¿Deseas registrar la devolución del equipo ${eqLabel} (Código SICAL: ${sicalCode} · N° de Serie: ${serieCode}) por parte de ${personName}?`,
      meta: [
        { label: 'Equipo', value: eqLabel },
        { label: 'Código SICAL', value: sicalCode, mono: true },
        { label: 'N° de Serie', value: serieCode, mono: true },
        { label: 'Devuelto por', value: personName },
        ...(item.dni.trim()
          ? [{ label: 'DNI', value: item.dni.trim(), mono: true }]
          : []),
      ],
      execute: async () => {
        const ok = await runCloudWrite(
          'devolver el equipo al almacén',
          saveEquipmentToFirestore(updated, false, allowedEmails, user.uid)
        );
        if (!ok) return false;
        recordAudit({
          action: 'DEVOLUCION',
          equipmentId: item.id,
          codigoSical: item.codigoSical,
          equipmentDescription: item.descripcion,
          equipmentSerie: item.serie,
          custodianName: item.nombreApellido,
          custodianDni: item.dni,
          details: `Devuelto al almacén desde ${
            item.nombreApellido || 'custodio anterior'
          } (DNI: ${item.dni || '—'}, Área: ${item.area || '—'})`,
        });
        return true;
      },
    });
  };

  const handleScanLocationUpdate = async (
    equipment: EquipmentItem,
    newLocation: ScanDestinationLocation
  ): Promise<{ updated: boolean; releasedFromAssignment: boolean }> => {
    const previousLocation = String(equipment.ubicacionActual || '')
      .trim()
      .toUpperCase();
    const wasAssigned =
      equipment.dni.trim() !== '' || equipment.nombreApellido.trim() !== '';

    // Skip redundant Firestore write if already in destination and not assigned
    if (!wasAssigned && previousLocation === newLocation) {
      return { updated: false, releasedFromAssignment: false };
    }

    const nextEstado2 = inferEstado2(equipment.estadoActual, newLocation);
    await updateEquipmentLocationOnScanInFirestore(
      equipment.id,
      newLocation,
      wasAssigned,
      nextEstado2
    );

    recordAudit({
      action: wasAssigned ? 'DEVOLUCION' : 'EDICION',
      equipmentId: equipment.id,
      codigoSical: equipment.codigoSical,
      equipmentDescription: equipment.descripcion,
      equipmentSerie: equipment.serie,
      custodianName: wasAssigned ? equipment.nombreApellido : undefined,
      custodianDni: wasAssigned ? equipment.dni : undefined,
      details: wasAssigned
        ? `Verificación / Pistoleo: equipo liberado de ${equipment.nombreApellido || 'asignación'} y actualizado de ${previousLocation || 'ASIGNADO'} a ${newLocation} (En stock)`
        : `Verificación / Pistoleo: ubicación actualizada de ${previousLocation || '—'} a ${newLocation}`,
    });

    return { updated: true, releasedFromAssignment: wasAssigned };
  };

  const handleVoidBarcodeScan = async (
    record: BarcodeScanRecord
  ): Promise<boolean> => {
    const isFound = record.status === 'FOUND' && Boolean(record.equipmentId);
    const shouldRevertEquipment = isFound && Boolean(record.locationUpdated);
    const prevLocDisplay = record.ubicacionAnterior || 'SIN UBICACIÓN';
    const refLabel = isFound
      ? record.serie.trim() || record.codigoSical.trim() || record.scannedCode
      : record.scannedCode;

    return requestActionConfirmation({
      variant: 'danger',
      badgeLabel: 'Anular Escaneo',
      title: '¿Anular este escaneo y revertir el equipo a su estado anterior?',
      detail: shouldRevertEquipment
        ? `Se devolverá el equipo "${record.descripcion || refLabel}" a su ubicación anterior (${prevLocDisplay}) en Firestore y se eliminará este registro de la sesión compartida para que pueda volver a pistolearse.`
        : isFound
          ? `Se eliminará este registro de la lista compartida para que el equipo pueda volver a pistolearse. Su ubicación en el inventario no había sido modificada por este escaneo.`
          : `Se eliminará el código no registrado "${record.scannedCode}" de la lista compartida de la sesión actual.`,
      meta: [
        {
          label: isFound ? 'Serie' : 'Código escaneado',
          value: refLabel,
          mono: true,
        },
        ...(isFound
          ? [
              {
                label: 'Código SICAL',
                value: record.codigoSical || '—',
                mono: true,
              },
              {
                label: 'Ubicación anterior',
                value: prevLocDisplay,
              },
              {
                label: 'Ubicación tras escaneo',
                value: record.ubicacionNueva || '—',
              },
            ]
          : []),
      ],
      confirmLabel: 'Anular escaneo',
      submittingLabel: 'Anulando...',
      execute: async () => {
        if (shouldRevertEquipment && record.equipmentId) {
          const liveEq = items.find((i) => i.id === record.equipmentId);
          const prevLocRaw =
            record.ubicacionAnterior.trim().toUpperCase() === 'SIN UBICACIÓN'
              ? ''
              : record.ubicacionAnterior.trim();
          const estadoActualBase: EstadoActual =
            liveEq?.estadoActual ||
            (record.estadoActual === 'VIGENTE' ||
            record.estadoActual === 'POR CALIBRAR' ||
            record.estadoActual === 'VENCIDO'
              ? record.estadoActual
              : 'VIGENTE');
          const nextEstado2 = inferEstado2(estadoActualBase, prevLocRaw);
          const restoreCustodian =
            record.releasedFromAssignment &&
            (record.previousResponsable || record.previousDni)
              ? {
                  nombreApellido: record.previousResponsable || '',
                  dni: record.previousDni || '',
                }
              : undefined;

          const revertedOk = await runCloudWrite(
            'revertir el equipo a su ubicación anterior',
            revertEquipmentOnScanVoidInFirestore({
              id: record.equipmentId,
              previousLocation: record.ubicacionAnterior,
              nextEstado2,
              restoreCustodian,
            })
          );
          if (!revertedOk) return false;

          recordAudit({
            action: restoreCustodian ? 'ASIGNACION' : 'EDICION',
            equipmentId: record.equipmentId,
            codigoSical: record.codigoSical,
            equipmentDescription: record.descripcion,
            equipmentSerie: record.serie,
            custodianName: restoreCustodian?.nombreApellido,
            custodianDni: restoreCustodian?.dni,
            details: `Escaneo anulado en Verificación / Pistoleo: ubicación revertida de ${record.ubicacionNueva || '—'} a ${prevLocDisplay}${
              restoreCustodian
                ? ` y custodio restaurado (${restoreCustodian.nombreApellido || restoreCustodian.dni})`
                : ''
            }`,
          });
        }

        const deletedOk = await runCloudWrite(
          'eliminar el registro de la lista de pistoleo',
          deleteBarcodeScanByIdFromFirestore(record.id)
        );
        if (!deletedOk) return false;

        const nextHistory = scanHistoryRef.current.filter(
          (r) => r.id !== record.id
        );
        scanHistoryRef.current = nextHistory;
        setScanHistory(nextHistory);

        showToast(
          shouldRevertEquipment
            ? `Escaneo anulado: equipo ${refLabel} revertido a ${prevLocDisplay}`
            : `Registro ${refLabel} eliminado de la lista de pistoleo`
        );
        return true;
      },
    });
  };

  const handleClearScanHistoryWithConfirm = async (): Promise<boolean> => {
    const uniqueCount = scanHistory.filter((r) => r.status === 'FOUND').length;
    return requestActionConfirmation({
      variant: 'danger',
      badgeLabel: 'Nueva Sesión Compartida',
      title: '¿Limpiar lista e iniciar nueva sesión?',
      detail:
        'Se vaciará el historial de conteo en la nube y se reiniciará la detección de duplicados en todas las computadoras conectadas. No se eliminará ningún equipo del inventario.',
      meta: [
        {
          label: 'Equipos únicos en sesión',
          value: String(uniqueCount),
          mono: true,
        },
        {
          label: 'Total registros en lista',
          value: String(scanHistory.length),
          mono: true,
        },
      ],
      confirmLabel: 'Limpiar lista',
      submittingLabel: 'Limpiando...',
      execute: async () => {
        const ok = await runCloudWrite(
          'limpiar la lista de pistoleo',
          clearBarcodeScansInFirestore(
            scanHistoryRef.current.map((r) => r.id)
          )
        );
        if (!ok) return false;
        scanHistoryRef.current = [];
        setScanHistory([]);
        return true;
      },
    });
  };

  const currentNav =
    visibleNavItems.find((n) => n.id === activeTab) || visibleNavItems[0];
  const pendingRequestsCount = accessRequests.filter(
    (r) => r.status === 'PENDING'
  ).length;

  const handleMetricQuickFilter = (estado: string) => {
    const targetTab: ViewTab = activeTab === 'piping' ? 'piping' : 'inventario';
    const updateFilters =
      targetTab === 'piping' ? setPipingFilters : setFilters;
    setActiveTab(targetTab);
    updateFilters((prev) => ({
      ...prev,
      estadoActual: prev.estadoActual === estado ? '' : estado,
    }));
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#0f172a] border-r border-[#334155] text-slate-100">
      {/* Brand Lockup: Lmtv1983 app System SVG Logo above Control de Equipos */}
      <div className="px-4 py-4 border-b border-[#334155] shrink-0 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="shrink-0 flex items-center justify-center w-9 h-9 rounded-lg bg-[#0b1120] border border-[#38bdf8]/35 shadow-[0_0_16px_-4px_rgba(56,189,248,0.45)]">
            <LmtvShieldIcon className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-xs font-bold tracking-tight text-white truncate">
              Lmtv1983 app System
            </div>
            <div className="text-[11px] font-medium text-[#38bdf8] truncate">
              SEPCON · 4500 F&amp;G
            </div>
          </div>
        </div>
        <div className="pt-2.5 border-t border-[#334155]/75">
          <span className="font-display text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap block">
            Control de Equipos
          </span>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {visibleNavItems.map((nav) => {
          const Icon = nav.icon;
          const active = activeTab === nav.id;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => {
                setActiveTab(nav.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#38bdf8]/15 text-[#38bdf8] border border-[#38bdf8]/35 shadow-[0_0_16px_-6px_rgba(56,189,248,0.45)]'
                  : 'text-slate-300 border border-transparent hover:text-white hover:bg-[#1e293b]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active ? 'text-[#38bdf8]' : 'text-slate-400'
                }`}
              />
              <span className="truncate">{nav.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#334155] space-y-1">
        {canEdit && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowImportModal(true);
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#1e293b] hover:text-white rounded-md transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              <span>Carga Masiva / Importar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowBulkPdfModal(true);
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[#38bdf8] hover:bg-[#38bdf8]/10 rounded-md transition-colors whitespace-nowrap"
            >
              <FileUp className="w-3.5 h-3.5 shrink-0" />
              <span>Carga Masiva de PDFs</span>
            </button>
          </>
        )}
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => {
            void exportMasterEquipmentExcel(items, personnel, {
              scopeLabel: `Todos los equipos (${items.length})`,
              filenamePrefix: 'reporte_completo_todos_equipos',
            });
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/10 rounded-md transition-colors whitespace-nowrap disabled:opacity-45"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span>Exportar Excel (Todos)</span>
        </button>
        {isBootstrapAdmin && (
          <button
            type="button"
            onClick={() => {
              void handleDeleteSampleEquipment();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-amber-300 hover:bg-amber-500/10 rounded-md transition-colors whitespace-nowrap"
            title="Eliminar en lote únicamente registros cuyo código SICAL comience con 8080-"
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Eliminar datos de ejemplo (8080-...)</span>
          </button>
        )}

        {isBootstrapAdmin && (
          <div className="pt-2.5 mt-2 border-t border-[#334155]/80 space-y-1">
            <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
              Copia de Seguridad
            </div>
            <button
              type="button"
              disabled={exportingBackup}
              onClick={() => {
                void handleDownloadFullBackup();
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/10 rounded-md transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {exportingBackup ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {exportingBackup
                  ? backupProgressMsg || 'Exportando...'
                  : 'Descargar Respaldo Total (.JSON)'}
              </span>
            </button>
            <button
              type="button"
              disabled={exportingBackup}
              onClick={() => {
                setShowBackupRestoreModal(true);
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-sky-500/10 rounded-md transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <DatabaseBackup className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Restaurar Respaldo (.JSON)</span>
            </button>
          </div>
        )}

        <div className="pt-2.5 mt-2 border-t border-[#334155]/80">
          {userDisplayName && (
            <div className="px-3 pt-1 text-xs font-semibold text-slate-100 truncate">
              {userDisplayName}
            </div>
          )}
          <div className="px-3 pb-1.5 text-[11px] text-slate-400 truncate">
            {user.email}
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white hover:bg-[#1e293b] rounded-md transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#0b1120] text-slate-100 overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[82vw] h-full z-10">
            <button
              type="button"
              aria-label="Cerrar menú"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3.5 p-1.5 text-slate-400 hover:text-white rounded-md hover:bg-[#1e293b]"
            >
              <X className="w-4 h-4" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#0b1120]">
        {/* Top Bar Contract */}
        <header className="h-14 bg-[#0f172a]/90 backdrop-blur-md border-b border-[#334155] px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir navegación"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-md hover:bg-[#1e293b]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                Control de Equipos
              </span>
              <span
                className="text-slate-600 hidden sm:inline"
                aria-hidden="true"
              >
                /
              </span>
              <h1 className="font-display font-semibold text-white truncate">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowTeamModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d] hover:border-[#38bdf8]/40 transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span className="hidden md:inline">
                  Equipo ({authorizedUsers.length + 1})
                </span>
                {pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                    +{pendingRequestsCount}
                  </span>
                )}
              </button>
            )}
            {!canEdit && (
              <span className="px-2.5 py-1.5 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-300 rounded-lg whitespace-nowrap">
                Solo lectura
              </span>
            )}
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              aria-label="Código QR de acceso"
              title="Compartir acceso con código QR"
              className="inline-flex items-center justify-center p-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-300 rounded-lg hover:bg-[#26354d] hover:text-white hover:border-[#38bdf8]/40 transition-colors shrink-0"
            >
              <QrCode className="w-4 h-4 text-[#38bdf8]" />
            </button>
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d] hover:border-emerald-500/40 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden md:inline">Exportar Reporte</span>
              <span className="md:hidden">Excel</span>
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setAssignModalState({ open: true, equipment: null })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d] hover:border-[#38bdf8]/40 transition-colors whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#38bdf8]" />
                  <span>Asignar Equipo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#334155] text-slate-200 rounded-lg hover:bg-[#26354d] hover:border-slate-500 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-300" />
                  <span className="hidden sm:inline">Carga Masiva</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowBulkPdfModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#1e293b] border border-[#38bdf8]/40 text-[#38bdf8] rounded-lg hover:bg-[#38bdf8]/15 transition-colors whitespace-nowrap shrink-0"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">Carga Masiva de PDFs</span>
                  <span className="lg:hidden">PDFs</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenNew}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#38bdf8] text-[#061325] rounded-lg hover:bg-[#7dd3fc] shadow-[0_0_20px_-6px_rgba(56,189,248,0.6)] transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nuevo Equipo</span>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 min-w-0 w-full p-4 lg:p-6 space-y-5">
          {cloudError && (
            <div
              role="alert"
              className="bg-red-950/70 border border-red-500/45 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-red-100"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-red-200">
                    Error al guardar en la nube
                  </p>
                  <p className="mt-0.5 leading-relaxed text-red-200/90">
                    {cloudError}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Cerrar alerta"
                onClick={() => setCloudError('')}
                className="p-1 text-red-300 hover:text-white rounded shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Dynamic Interactive 4-Column KPI Filter Cards */}
          {activeTab !== 'verificacion' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {/* 1. Total Equipos (#38bdf8 Cyan) */}
            <button
              type="button"
              onClick={() => handleMetricQuickFilter('')}
              aria-pressed={
                activeFilters.estadoActual === '' &&
                (activeTab === 'inventario' || activeTab === 'piping')
              }
              className={`group relative overflow-hidden rounded-xl bg-[#1e293b] p-4 text-left transition-all duration-150 border ${
                activeFilters.estadoActual === '' &&
                (activeTab === 'inventario' || activeTab === 'piping')
                  ? 'border-[#38bdf8]/60 shadow-[0_0_26px_-8px_rgba(56,189,248,0.45)]'
                  : 'border-[#334155] hover:border-[#38bdf8]/45 hover:shadow-[0_0_22px_-10px_rgba(56,189,248,0.35)]'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#38bdf8]/75 to-transparent"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-300">
                    {isPipingView ? 'Total Piping' : 'Total Equipos'}
                  </div>
                  <div className="text-3xl font-display font-bold text-white tabular-nums tracking-tight">
                    {metrics.total}
                  </div>
                </div>
                <div className="shrink-0 w-10 h-10 rounded-lg bg-[#38bdf8]/12 border border-[#38bdf8]/35 flex items-center justify-center shadow-[0_0_16px_-4px_rgba(56,189,248,0.4)]">
                  <Layers className="w-5 h-5 text-[#38bdf8]" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#334155]/70 flex items-center justify-between gap-2 text-xs text-slate-400 tabular-nums">
                <span>
                  <strong className="text-[#10b981] font-semibold">
                    {metrics.disponibles}
                  </strong>{' '}
                  disp.{' '}
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>{' '}
                  <strong className="text-[#ef4444] font-semibold">
                    {metrics.asignados}
                  </strong>{' '}
                  asign.
                </span>
                <span className="text-[11px] font-medium text-[#38bdf8]">
                  Ver todos
                </span>
              </div>
            </button>

            {/* 2. Vigentes / Al día (#10b981 Emerald) */}
            <button
              type="button"
              onClick={() => handleMetricQuickFilter('VIGENTE')}
              aria-pressed={
                activeFilters.estadoActual === 'VIGENTE' &&
                (activeTab === 'inventario' || activeTab === 'piping')
              }
              className={`group relative overflow-hidden rounded-xl bg-[#1e293b] p-4 text-left transition-all duration-150 border ${
                activeFilters.estadoActual === 'VIGENTE' &&
                (activeTab === 'inventario' || activeTab === 'piping')
                  ? 'border-[#10b981]/75 bg-[#10b981]/10 shadow-[0_0_28px_-8px_rgba(16,185,129,0.5)]'
                  : 'border-[#334155] hover:border-[#10b981]/50 hover:shadow-[0_0_22px_-10px_rgba(16,185,129,0.35)]'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#10b981]/75 to-transparent"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-300">
                    Vigentes / Al día
                  </div>
                  <div className="text-3xl font-display font-bold text-[#10b981] tabular-nums tracking-tight">
                    {metrics.vigentes}
                  </div>
                </div>
                <div className="shrink-0 w-10 h-10 rounded-lg bg-[#10b981]/15 border border-[#10b981]/35 flex items-center justify-center shadow-[0_0_16px_-4px_rgba(16,185,129,0.45)]">
                  <CheckCircle2 className="w-5 h-5 text-[#10b981]" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#334155]/70 flex items-center justify-between gap-2 text-xs">
                <span className="text-emerald-300/90 font-medium">
                  Calibración activa
                </span>
                <span className="text-[11px] font-medium text-[#10b981]">
                  {activeFilters.estadoActual === 'VIGENTE'
                    ? 'Filtro activo'
                    : 'Filtrar'}
                </span>
              </div>
            </button>

            {/* 3. Por Calibrar (#f59e0b Amber) */}
            <button
              type="button"
              onClick={() => handleMetricQuickFilter('POR CALIBRAR')}
              aria-pressed={
                activeFilters.estadoActual === 'POR CALIBRAR' &&
                (activeTab === 'inventario' || activeTab === 'piping')
              }
              className={`group relative overflow-hidden rounded-xl bg-[#1e293b] p-4 text-left transition-all duration-150 border ${
                activeFilters.estadoActual === 'POR CALIBRAR' &&
                (activeTab === 'inventario' || activeTab === 'piping')
                  ? 'border-[#f59e0b]/75 bg-[#f59e0b]/10 shadow-[0_0_28px_-8px_rgba(245,158,11,0.5)]'
                  : 'border-[#334155] hover:border-[#f59e0b]/50 hover:shadow-[0_0_22px_-10px_rgba(245,158,11,0.35)]'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#f59e0b]/75 to-transparent"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-300">
                    Por Calibrar
                  </div>
                  <div className="text-3xl font-display font-bold text-[#f59e0b] tabular-nums tracking-tight">
                    {metrics.porCalibrar}
                  </div>
                </div>
                <div className="shrink-0 w-10 h-10 rounded-lg bg-[#f59e0b]/15 border border-[#f59e0b]/35 flex items-center justify-center shadow-[0_0_16px_-4px_rgba(245,158,11,0.45)]">
                  <Clock className="w-5 h-5 text-[#f59e0b]" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#334155]/70 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-300/90 font-medium">
                  Requiere programación
                </span>
                <span className="text-[11px] font-medium text-[#f59e0b]">
                  {activeFilters.estadoActual === 'POR CALIBRAR'
                    ? 'Filtro activo'
                    : 'Filtrar'}
                </span>
              </div>
            </button>

            {/* 4. Vencidos (#ef4444 Coral Red) */}
            <button
              type="button"
              onClick={() => handleMetricQuickFilter('VENCIDO')}
              aria-pressed={
                activeFilters.estadoActual === 'VENCIDO' &&
                (activeTab === 'inventario' || activeTab === 'piping')
              }
              className={`group relative overflow-hidden rounded-xl bg-[#1e293b] p-4 text-left transition-all duration-150 border ${
                activeFilters.estadoActual === 'VENCIDO' &&
                (activeTab === 'inventario' || activeTab === 'piping')
                  ? 'border-[#ef4444]/75 bg-[#ef4444]/10 shadow-[0_0_28px_-8px_rgba(239,68,68,0.5)]'
                  : 'border-[#334155] hover:border-[#ef4444]/50 hover:shadow-[0_0_22px_-10px_rgba(239,68,68,0.35)]'
              }`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#ef4444]/75 to-transparent"
              />
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-medium text-slate-300">
                    Vencidos
                  </div>
                  <div className="text-3xl font-display font-bold text-[#ef4444] tabular-nums tracking-tight">
                    {metrics.vencidos}
                  </div>
                </div>
                <div className="shrink-0 w-10 h-10 rounded-lg bg-[#ef4444]/15 border border-[#ef4444]/35 flex items-center justify-center shadow-[0_0_16px_-4px_rgba(239,68,68,0.45)]">
                  <AlertTriangle className="w-5 h-5 text-[#ef4444]" />
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#334155]/70 flex items-center justify-between gap-2 text-xs">
                <span className="text-red-300/90 font-medium">
                  Fuera de vigencia
                </span>
                <span className="text-[11px] font-medium text-[#ef4444]">
                  {activeFilters.estadoActual === 'VENCIDO'
                    ? 'Filtro activo'
                    : 'Filtrar'}
                </span>
              </div>
            </button>
          </div>
          )}

          {/* Active Workspace View */}
          {(activeTab === 'inventario' || activeTab === 'piping') && (
            <EquipmentTable
              items={filteredAndSortedItems}
              totalCount={activeSectionItems.length}
              canEdit={canEdit}
              isAdmin={isAdmin}
              sectionMode={isPipingView ? 'PIPING' : 'MASTER'}
              locationOptions={activeSectionLocationOptions}
              filters={activeFilters}
              onFiltersChange={setActiveFilters}
              sortConfig={sortConfig}
              onSortChange={handleSortChange}
              onSelectItem={handleSelectItem}
              onCreateNew={handleOpenNew}
              onOpenImport={
                !isPipingView && canEdit
                  ? () => setShowImportModal(true)
                  : undefined
              }
              onOpenBulkPdf={
                canEdit ? () => setShowBulkPdfModal(true) : undefined
              }
              onOpenExport={() => setShowExportModal(true)}
              onDeleteSelected={handleDeleteMultipleItems}
              onMoveSelected={(selected) =>
                handleMoveSelectedSection(
                  selected,
                  isPipingView ? 'MASTER' : 'PIPING'
                )
              }
              onRequestAssign={(eq) => {
                if (!canEdit) return;
                setAssignModalState({ open: true, equipment: eq, person: null });
              }}
              onReturnToWarehouse={handleReturnToWarehouse}
              onPreviewPdf={(eq) => setPdfPreviewState({ equipment: eq })}
            />
          )}

          {activeTab === 'verificacion' && (
            <BarcodeVerificationView
              items={items}
              scanHistory={scanHistory}
              destinationLocation={scanDestination}
              autoUpdateLocation={scanAutoUpdate}
              onDestinationChange={setScanDestination}
              onAutoUpdateChange={setScanAutoUpdate}
              onCheckExistingScan={handleCheckExistingBarcodeScan}
              onAddScan={handleAddBarcodeScan}
              onClearHistory={handleClearScanHistoryWithConfirm}
              onUpdateEquipmentLocation={handleScanLocationUpdate}
              onVoidScan={handleVoidBarcodeScan}
              onSelectEquipment={handleSelectItem}
            />
          )}

          {activeTab === 'calibraciones' && (
            <CalibrationView
              items={items}
              canEdit={canEdit}
              onUpdateItem={handleUpdateInline}
              onSelectItem={handleSelectItem}
              onPreviewPdf={(eq) => setPdfPreviewState({ equipment: eq })}
              onOpenBulkPdf={
                canEdit ? () => setShowBulkPdfModal(true) : undefined
              }
            />
          )}

          {activeTab === 'guias' && (
            <LogisticsView
              items={items}
              onUpdateItem={handleUpdateInline}
              onSelectItem={handleSelectItem}
            />
          )}

          {activeTab === 'almacen' && (
            <WarehouseView
              items={items}
              onSelectItem={handleSelectItem}
              onRequestAssign={(eq) => {
                if (!canEdit) return;
                setAssignModalState({ open: true, equipment: eq, person: null });
              }}
              onReturnToWarehouse={handleReturnToWarehouse}
            />
          )}

          {activeTab === 'personal' && (
            <PersonnelView
              personnel={personnel}
              equipment={items}
              onSavePerson={handleSavePerson}
              onDeletePerson={handleDeletePerson}
              onBulkImportPersonnel={handleBulkImportPersonnel}
              onRequestAssignToPerson={(person) => {
                if (!canEdit) return;
                setAssignModalState({ open: true, equipment: null, person });
              }}
              onSelectEquipment={handleSelectItem}
              onReturnToWarehouse={handleReturnToWarehouse}
            />
          )}

          {activeTab === 'historial' && effectiveCanViewHistory && (
            <AuditHistoryView
              logs={auditLogs}
              equipment={items}
              userEmail={user.email}
              onClearHistory={handleClearAuditHistory}
            />
          )}
        </main>
      </div>

      {/* Edit / Create Slide-over Drawer */}
      <EquipmentDrawer
        item={drawerItem}
        isNew={isNewItem}
        canEdit={canEdit}
        currentUserName={userDisplayName || user.displayName || user.email || ''}
        currentUserUid={user.uid}
        allowedEmails={allowedEmails}
        personnel={personnel}
        locationOptions={locationOptions}
        onClose={() => setDrawerItem(null)}
        onSave={handleSaveItem}
        onDelete={handleDeleteItem}
        onDuplicate={handleDuplicateItem}
        onQuickAddPerson={handleQuickAddPerson}
        onPreviewPdf={(eq, certId) =>
          setPdfPreviewState({ equipment: eq, certificateId: certId })
        }
        onAutoPersistCertificates={handleAutoPersistCertificates}
      />

      {/* PDF Calibration Certificate Preview Modal */}
      <PdfPreviewModal
        equipment={pdfPreviewState?.equipment || null}
        initialCertificateId={pdfPreviewState?.certificateId}
        onClose={() => setPdfPreviewState(null)}
      />

      {/* Bulk Entry & Excel/CSV Import Modal */}
      {showImportModal && canEdit && (
        <ImportModal
          nextIndex={nextIndex}
          existingItems={items}
          personnel={personnel}
          locationOptions={locationOptions}
          onClose={() => setShowImportModal(false)}
          onImport={handleImportItems}
        />
      )}

      {/* Bulk PDF Certificates Upload Modal */}
      {showBulkPdfModal && canEdit && (
        <BulkPdfUploadModal
          items={items}
          allowedEmails={allowedEmails}
          currentUserUid={user.uid}
          currentUserEmail={user.email || ''}
          currentUserName={
            userDisplayName || user.displayName || user.email || ''
          }
          onClose={() => setShowBulkPdfModal(false)}
        />
      )}

      {/* Admin-Only Full JSON Backup Restore Modal */}
      {showBackupRestoreModal && isBootstrapAdmin && (
        <BackupRestoreModal
          onClose={() => setShowBackupRestoreModal(false)}
        />
      )}

      {/* Excel Reports Export Modal */}
      {showExportModal && (
        <ReportExportModal
          allItems={activeSectionItems}
          filteredItems={filteredAndSortedItems}
          personnel={personnel}
          sectionLabel={
            isPipingView ? 'Equipos Piping' : 'Inventario Maestro'
          }
          filenameSlug={isPipingView ? 'equipos_piping' : 'inventario_maestro'}
          hasActiveFilters={
            activeFilters.search !== '' ||
            activeFilters.estadoActual !== '' ||
            activeFilters.estadoActual2 !== '' ||
            activeFilters.ubicacionActual !== '' ||
            activeFilters.tipo !== '' ||
            activeFilters.marca !== '' ||
            activeFilters.frecuencia !== '' ||
            activeFilters.area !== '' ||
            activeFilters.contenedor !== '' ||
            activeFilters.soloAsignados !== 'all' ||
            activeFilters.disponibilidad !== 'all'
          }
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* QR Code Share Modal */}
      {showQrModal && (
        <QrCodeModal onClose={() => setShowQrModal(false)} />
      )}

      {/* Team Access Management Modal (Admin Only) */}
      {showTeamModal && isAdmin && workspace && (
        <TeamAccessModal
          adminUid={user.uid}
          workspace={workspace}
          authorizedUsers={authorizedUsers}
          accessRequests={accessRequests}
          equipmentIds={items.map((i) => i.id)}
          personnelIds={personnel.map((p) => p.id)}
          onCreateUserWithPassword={async ({
            displayName,
            email,
            password,
            role,
            canViewHistory: memberCanViewHistory,
          }) => {
            try {
              await createTeamMemberAccount(email, password, displayName);
            } catch (err) {
              throw new Error(formatAuthError(err));
            }
            await addOrUpdateAuthorizedMember({
              email,
              displayName,
              role,
              canViewHistory: memberCanViewHistory,
              adminUid: user.uid,
              currentWorkspace: workspace,
              equipmentIds: items.map((i) => i.id),
              personnelIds: personnel.map((p) => p.id),
              auditLogIds: auditLogs.map((l) => l.id),
              certificateRefs: items.flatMap((eq) =>
                (eq.certificadosHistorial || []).map((c) => ({
                  equipoId: eq.id,
                  certId: c.id,
                }))
              ),
            });
          }}
          onAddOrUpdateMember={(params) =>
            addOrUpdateAuthorizedMember({
              ...params,
              adminUid: user.uid,
              currentWorkspace: workspace,
              equipmentIds: items.map((i) => i.id),
              personnelIds: personnel.map((p) => p.id),
              auditLogIds: auditLogs.map((l) => l.id),
              certificateRefs: items.flatMap((eq) =>
                (eq.certificadosHistorial || []).map((c) => ({
                  equipoId: eq.id,
                  certId: c.id,
                }))
              ),
            })
          }
          onToggleHistoryPermission={(email, nextCanViewHistory) =>
            updateMemberHistoryPermission(email, nextCanViewHistory, user.uid)
          }
          onRemoveMember={(email) =>
            removeAuthorizedMember({
              email,
              currentWorkspace: workspace,
              equipmentIds: items.map((i) => i.id),
              personnelIds: personnel.map((p) => p.id),
              auditLogIds: auditLogs.map((l) => l.id),
              certificateRefs: items.flatMap((eq) =>
                (eq.certificadosHistorial || []).map((c) => ({
                  equipoId: eq.id,
                  certId: c.id,
                }))
              ),
            })
          }
          onRejectRequest={(uid) => rejectAccessRequest(uid)}
          onClose={() => setShowTeamModal(false)}
        />
      )}

      {/* Assign Equipment to Personnel Modal */}
      {assignModalState.open && canEdit && (
        <AssignEquipmentModal
          initialEquipment={assignModalState.equipment}
          initialPerson={assignModalState.person}
          allEquipment={items}
          personnel={personnel}
          onClose={() => setAssignModalState({ open: false })}
          onConfirmAssign={handleConfirmAssign}
        />
      )}

      <ConfirmActionModal request={confirmRequest} />
      <FloatingToasts toasts={toasts} onDismiss={dismissToast} />
      <OfflineIndicator />
    </div>
  );
}
