import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  CalendarClock,
  FileSpreadsheet,
  LayoutGrid,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AssignEquipmentModal,
  AssignmentDetails,
} from './components/AssignEquipmentModal';
import { AuthGate } from './components/AuthGate';
import { CalibrationView } from './components/CalibrationView';
import { EquipmentDrawer } from './components/EquipmentDrawer';
import { EquipmentTable } from './components/EquipmentTable';
import { ImportModal } from './components/ImportModal';
import { LogisticsView } from './components/LogisticsView';
import { PersonnelView } from './components/PersonnelView';
import { ReportExportModal } from './components/ReportExportModal';
import { TeamAccessModal } from './components/TeamAccessModal';
import { WarehouseView } from './components/WarehouseView';
import { INITIAL_EQUIPMENT } from './data/initialEquipment';
import { auth, googleProvider } from './firebase';
import {
  EquipmentItem,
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
  inferEstado2,
} from './utils/equipmentHelpers';
import { exportMasterEquipmentExcel } from './utils/excelExport';
import {
  AccessRequestDoc,
  addOrUpdateAuthorizedMember,
  AuthorizedMemberDoc,
  batchImportEquipmentToFirestore,
  batchImportPersonnelToFirestore,
  BOOTSTRAP_ADMIN_EMAIL,
  clearWorkspaceDataInFirestore,
  deleteEquipmentFromFirestore,
  deletePersonnelFromFirestore,
  initializeUserAndCheckAccess,
  rejectAccessRequest,
  removeAuthorizedMember,
  sanitizeDocId,
  saveEquipmentToFirestore,
  savePersonnelToFirestore,
  submitAccessRequest,
  subscribeToAccessRequests,
  subscribeToAuthorizedUsers,
  subscribeToEquipment,
  subscribeToPersonnel,
  subscribeToWorkspace,
  TeamRole,
  WorkspaceDoc,
} from './utils/firestoreService';

const LEGACY_STORAGE_KEYS = [
  'control_equipos_sical_v1',
  'control_equipos_personal_v1',
  'control_equipos_personal_v2',
];
const LOCAL_EQUIPMENT_KEY = 'control_equipos_sical_v2';
const LOCAL_PERSONNEL_KEY = 'control_equipos_personal_v3';
const CLOUD_MIGRATED_KEY = 'sepcon_cloud_migrated_v1';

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

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(pointer: coarse)').matches) &&
      window.innerWidth <= 900)
  );
}

function formatAuthError(err: unknown): string {
  const code = getAuthErrorCode(err);
  switch (code) {
    case 'auth/unauthorized-domain':
      return 'Este dominio aún no está autorizado en Firebase Authentication. Agrégalo en Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/network-request-failed':
      return 'Error de conexión al iniciar sesión con Google. Verifica tu internet e inténtalo de nuevo.';
    case 'auth/web-storage-unsupported':
      return 'El navegador bloqueó el almacenamiento necesario para iniciar sesión. Abre el enlace directamente en Chrome o Safari.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de Google antes de completar el inicio de sesión.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente de Google.';
    default:
      return err instanceof Error
        ? err.message
        : 'No se pudo iniciar sesión con Google.';
  }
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
];

export default function App() {
  // --- Auth & Workspace Authorization State ---
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState('');
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [userRole, setUserRole] = useState<TeamRole | null>(null);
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
  const [equipmentSynced, setEquipmentSynced] = useState(false);
  const [personnelSynced, setPersonnelSynced] = useState(false);
  const migrationAttemptedRef = useRef(false);

  // --- UI State ---
  const [activeTab, setActiveTab] = useState<ViewTab>('inventario');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [sortConfig, setSortConfig] = useState<SortConfig>({
    key: 'indice',
    direction: 'asc',
  });

  const [drawerItem, setDrawerItem] = useState<EquipmentItem | null>(null);
  const [isNewItem, setIsNewItem] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [assignModalState, setAssignModalState] = useState<{
    open: boolean;
    equipment?: EquipmentItem | null;
    person?: PersonnelMember | null;
  }>({ open: false });

  // Clean up very old keys
  useEffect(() => {
    try {
      LEGACY_STORAGE_KEYS.forEach((k) => localStorage.removeItem(k));
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Auth & redirect result listener
  useEffect(() => {
    let active = true;
    let redirectCheckDone = false;

    void getRedirectResult(auth)
      .then((result) => {
        if (!active) return;
        redirectCheckDone = true;
        if (!result && !auth.currentUser) {
          setAuthLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        redirectCheckDone = true;
        setAuthError(formatAuthError(err));
        setAuthLoading(false);
      });

    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;

      if (!nextUser) {
        setUser(null);
        setIsAuthorized(false);
        setUserRole(null);
        setWorkspace(null);
        setAccessRequest(null);
        setItems([]);
        setPersonnel([]);
        setEquipmentSynced(false);
        setPersonnelSynced(false);
        if (redirectCheckDone) {
          setAuthLoading(false);
        }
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
    if (!user || !isAuthorized || !user.email) return;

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
    ];

    if (isAdmin) {
      unsubs.push(
        subscribeToAuthorizedUsers((members) => setAuthorizedUsers(members)),
        subscribeToAccessRequests((reqs) => setAccessRequests(reqs))
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, isAuthorized, userRole]);

  // Keep userRole synced if workspace editors change live
  useEffect(() => {
    if (!user?.email || !workspace) return;
    if (user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL) {
      setUserRole('ADMIN');
      return;
    }
    const emailLower = user.email.toLowerCase();
    if (!workspace.allowedEmails.includes(emailLower)) {
      setIsAuthorized(false);
      setUserRole(null);
      return;
    }
    setUserRole(
      workspace.editorEmails.includes(emailLower) ? 'EDITOR' : 'VIEWER'
    );
  }, [workspace, user]);

  // One-time migration of existing localStorage records to Firestore when Admin connects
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

      const rawEq = localStorage.getItem(LOCAL_EQUIPMENT_KEY);
      const rawPer = localStorage.getItem(LOCAL_PERSONNEL_KEY);

      const localEq: EquipmentItem[] = rawEq ? JSON.parse(rawEq) : [];
      const localPerRaw: PersonnelMember[] = rawPer ? JSON.parse(rawPer) : [];

      const runMigration = async () => {
        if (items.length === 0 && Array.isArray(localEq) && localEq.length > 0) {
          await batchImportEquipmentToFirestore(
            localEq,
            'append',
            [],
            workspace.allowedEmails,
            user.uid
          );
        }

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
  const isAdmin = userRole === 'ADMIN';
  const allowedEmails = useMemo(
    () => workspace?.allowedEmails || [BOOTSTRAP_ADMIN_EMAIL],
    [workspace]
  );

  const metrics = useMemo(() => {
    const total = items.length;
    const vigentes = items.filter((i) => i.estadoActual === 'VIGENTE').length;
    const porCalibrar = items.filter(
      (i) => i.estadoActual === 'POR CALIBRAR'
    ).length;
    const vencidos = items.filter((i) => i.estadoActual === 'VENCIDO').length;
    const disponibles = items.filter(
      (i) => getEquipmentAvailability(i).code === 'DISPONIBLE'
    ).length;
    const asignados = items.filter(
      (i) => getEquipmentAvailability(i).code === 'ASIGNADO'
    ).length;
    return { total, vigentes, porCalibrar, vencidos, disponibles, asignados };
  }, [items]);

  const nextIndex = useMemo(() => {
    if (items.length === 0) return 1;
    return Math.max(...items.map((i) => i.indice)) + 1;
  }, [items]);

  const filteredAndSortedItems = useMemo(() => {
    const q = filters.search.trim().toLowerCase();

    const filtered = items.filter((item) => {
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

      if (filters.estadoActual && item.estadoActual !== filters.estadoActual)
        return false;
      if (filters.estadoActual2 && item.estadoActual2 !== filters.estadoActual2)
        return false;
      if (
        filters.ubicacionActual &&
        item.ubicacionActual !== filters.ubicacionActual
      )
        return false;
      if (filters.tipo && item.tipo !== filters.tipo) return false;
      if (filters.marca && item.marca !== filters.marca) return false;
      if (
        filters.frecuencia &&
        item.frecuenciaCalibracion !== filters.frecuencia
      )
        return false;
      if (filters.area && item.area !== filters.area) return false;
      if (filters.contenedor && item.contenedor !== filters.contenedor)
        return false;

      if (filters.soloAsignados === 'assigned') {
        if (!item.dni && !item.nombreApellido) return false;
      } else if (filters.soloAsignados === 'unassigned') {
        if (item.dni || item.nombreApellido) return false;
      }

      if (filters.disponibilidad !== 'all') {
        const avail = getEquipmentAvailability(item);
        if (filters.disponibilidad === 'DISPONIBLE' && avail.code !== 'DISPONIBLE') {
          return false;
        }
        if (filters.disponibilidad === 'SIN_STOCK' && avail.code === 'DISPONIBLE') {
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
  }, [items, filters, sortConfig]);

  // --- Auth Handlers ---
  const handleSignIn = async (forceRedirect = false) => {
    setAuthError('');
    if (forceRedirect || isMobileDevice()) {
      try {
        await signInWithRedirect(auth, googleProvider);
      } catch (err) {
        setAuthError(formatAuthError(err));
      }
      return;
    }

    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = getAuthErrorCode(err);
      const shouldFallbackToRedirect =
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment';

      if (shouldFallbackToRedirect) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(formatAuthError(redirectErr));
          return;
        }
      }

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

  if (authLoading || !user || !isAuthorized) {
    return (
      <AuthGate
        loading={authLoading}
        user={user}
        authError={authError}
        accessRequest={accessRequest}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onRequestAccess={handleRequestAccess}
      />
    );
  }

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
    setDrawerItem(createEmptyEquipment(nextIndex));
  };

  const handleSelectItem = (item: EquipmentItem) => {
    setIsNewItem(false);
    setDrawerItem(item);
  };

  const handleSaveItem = (saved: EquipmentItem) => {
    if (!canEdit || !user) {
      setDrawerItem(null);
      return;
    }
    setDrawerItem(null);
    void saveEquipmentToFirestore(saved, isNewItem, allowedEmails, user.uid);
  };

  const handleUpdateInline = (updated: EquipmentItem) => {
    if (!canEdit || !user) return;
    void saveEquipmentToFirestore(updated, false, allowedEmails, user.uid);
  };

  const handleDeleteItem = (id: string) => {
    if (!canEdit) {
      setDrawerItem(null);
      return;
    }
    setDrawerItem(null);
    void deleteEquipmentFromFirestore(id);
  };

  const handleDuplicateItem = (source: EquipmentItem) => {
    if (!canEdit || !user) return;
    const copy: EquipmentItem = {
      ...source,
      id: sanitizeDocId(
        `eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        'eq'
      ),
      indice: nextIndex,
      serie: source.serie ? `${source.serie}-COPIA` : '',
    };
    setIsNewItem(false);
    setDrawerItem(copy);
    void saveEquipmentToFirestore(copy, true, allowedEmails, user.uid);
  };

  const handleImportItems = (
    imported: EquipmentItem[],
    mode: 'append' | 'replace'
  ) => {
    if (!canEdit || !user) return;
    void batchImportEquipmentToFirestore(
      imported,
      mode,
      items.map((i) => i.id),
      allowedEmails,
      user.uid
    );
  };

  const handleClearData = (target: 'equipment' | 'personnel' | 'all') => {
    if (!canEdit) return;
    setShowClearModal(false);
    if (target === 'equipment' || target === 'all') {
      setFilters(INITIAL_FILTERS);
      setDrawerItem(null);
      try {
        localStorage.removeItem(LOCAL_EQUIPMENT_KEY);
      } catch {
        // Ignore
      }
    }
    if (target === 'personnel' || target === 'all') {
      try {
        localStorage.removeItem(LOCAL_PERSONNEL_KEY);
      } catch {
        // Ignore
      }
    }
    void clearWorkspaceDataInFirestore(
      target,
      items.map((i) => i.id),
      personnel.map((p) => p.id)
    );
  };

  const handleLoadSampleData = () => {
    if (!canEdit || !user) return;
    setFilters(INITIAL_FILTERS);
    void batchImportEquipmentToFirestore(
      INITIAL_EQUIPMENT,
      'replace',
      items.map((i) => i.id),
      allowedEmails,
      user.uid
    );
  };

  const handleSavePerson = (person: PersonnelMember, isNew: boolean) => {
    if (!canEdit || !user) return;
    void savePersonnelToFirestore(person, isNew, allowedEmails, user.uid);
  };

  const handleDeletePerson = (id: string) => {
    if (!canEdit) return;
    void deletePersonnelFromFirestore(id);
  };

  const handleBulkImportPersonnel = (
    members: PersonnelMember[],
    mode: 'append' | 'replace'
  ) => {
    if (!canEdit || !user) return;
    void batchImportPersonnelToFirestore(
      members,
      mode,
      personnel.map((p) => p.id),
      allowedEmails,
      user.uid
    );
  };

  const handleQuickAddPerson = (person: PersonnelMember) => {
    if (!canEdit || !user) return;
    if (
      personnel.some(
        (p) => p.dni.trim() !== '' && dniMatches(p.dni, person.dni)
      )
    ) {
      return;
    }
    void savePersonnelToFirestore(person, true, allowedEmails, user.uid);
  };

  const handleConfirmAssign = (
    equipmentId: string,
    assignee: AssignmentDetails,
    fechaAsignacion: string,
    ubicacion: UbicacionActual
  ) => {
    if (!canEdit || !user) return;
    if (assignee.saveToPersonnel && (assignee.dni || assignee.nombreApellido)) {
      handleQuickAddPerson({
        id: sanitizeDocId(`per-q-${Date.now()}`, 'per'),
        dni: assignee.dni,
        nombreApellido: assignee.nombreApellido,
        cargo: assignee.cargo,
        area: assignee.area,
        estado: 'ACTIVO',
      });
    }

    const target = items.find((eq) => eq.id === equipmentId);
    if (!target) return;

    const updated: EquipmentItem = {
      ...target,
      dni: assignee.dni,
      nombreApellido: assignee.nombreApellido,
      cargo: assignee.cargo,
      area: assignee.area,
      fechaAsignacion,
      ubicacionActual: ubicacion,
      estadoActual2: inferEstado2(target.estadoActual, ubicacion),
    };
    void saveEquipmentToFirestore(updated, false, allowedEmails, user.uid);
  };

  const handleReturnToWarehouse = (item: EquipmentItem) => {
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
    void saveEquipmentToFirestore(updated, false, allowedEmails, user.uid);
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const pendingRequestsCount = accessRequests.filter(
    (r) => r.status === 'PENDING'
  ).length;

  const handleMetricQuickFilter = (estado: string) => {
    setActiveTab('inventario');
    setFilters((prev) => ({
      ...prev,
      estadoActual: prev.estadoActual === estado ? '' : estado,
    }));
  };

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-14 px-5 flex items-center border-b border-slate-200 shrink-0">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Control de Equipos
        </span>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((nav) => {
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
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{nav.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 space-y-1">
        {canEdit && (
          <button
            type="button"
            onClick={() => {
              setShowImportModal(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Carga Masiva / Importar</span>
          </button>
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
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors whitespace-nowrap disabled:opacity-45"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span>Exportar Excel (Todos)</span>
        </button>
        {canEdit && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowClearModal(true);
                setMobileMenuOpen(false);
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Vaciar datos</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSampleData}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Cargar datos de ejemplo</span>
            </button>
          </>
        )}

        <div className="pt-2 mt-2 border-t border-slate-100">
          <div className="px-3 py-1 text-[11px] text-slate-500 truncate">
            {user.email}
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-56 shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10">
            <button
              type="button"
              aria-label="Cerrar menú"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3.5 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <X className="w-4 h-4" />
            </button>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir navegación"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                Control de Equipos
              </span>
              <span
                className="text-slate-300 hidden sm:inline"
                aria-hidden="true"
              >
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowTeamModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5 text-blue-700" />
                <span className="hidden md:inline">
                  Equipo ({authorizedUsers.length + 1})
                </span>
                {pendingRequestsCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-900">
                    +{pendingRequestsCount}
                  </span>
                )}
              </button>
            )}
            {!canEdit && (
              <span className="px-2.5 py-1.5 text-xs font-medium bg-slate-100 text-slate-600 rounded-md whitespace-nowrap">
                Solo lectura
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <UserCheck className="w-3.5 h-3.5 text-blue-700" />
                  <span>Asignar Equipo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-slate-500" />
                  <span className="hidden sm:inline">Carga Masiva</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenNew}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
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
          {/* Flat 4-Column Summary Strip */}
          <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-2 xl:grid-cols-4 divide-y xl:divide-y-0 xl:divide-x divide-slate-200">
            <button
              type="button"
              onClick={() => handleMetricQuickFilter('')}
              className="p-4 text-left hover:bg-slate-50 transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">
                Total Equipos
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-display font-bold text-slate-900 tabular-nums">
                  {metrics.total}
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  <strong className="text-emerald-700">{metrics.disponibles}</strong> disp. ·{' '}
                  <strong className="text-red-700">{metrics.asignados}</strong> asign.
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleMetricQuickFilter('VIGENTE')}
              className={`p-4 text-left hover:bg-slate-50 transition-colors ${
                filters.estadoActual === 'VIGENTE' && activeTab === 'inventario'
                  ? 'bg-emerald-50/50'
                  : ''
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                Vigentes (Al día)
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-display font-bold text-emerald-700 tabular-nums">
                  {metrics.vigentes}
                </span>
                <span className="text-xs text-emerald-700 font-medium">
                  Calibración activa
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleMetricQuickFilter('POR CALIBRAR')}
              className={`p-4 text-left hover:bg-slate-50 transition-colors ${
                filters.estadoActual === 'POR CALIBRAR' &&
                activeTab === 'inventario'
                  ? 'bg-amber-50/50'
                  : ''
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                Por Calibrar
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-display font-bold text-amber-700 tabular-nums">
                  {metrics.porCalibrar}
                </span>
                <span className="text-xs text-amber-700 font-medium">
                  Requiere programación
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleMetricQuickFilter('VENCIDO')}
              className={`p-4 text-left hover:bg-slate-50 transition-colors ${
                filters.estadoActual === 'VENCIDO' && activeTab === 'inventario'
                  ? 'bg-red-50/50'
                  : ''
              }`}
            >
              <div className="text-xs font-medium text-slate-500">
                Vencidos
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-display font-bold text-red-700 tabular-nums">
                  {metrics.vencidos}
                </span>
                <span className="text-xs text-red-700 font-medium">
                  Fuera de vigencia
                </span>
              </div>
            </button>
          </div>

          {/* Active Workspace View */}
          {activeTab === 'inventario' && (
            <EquipmentTable
              items={filteredAndSortedItems}
              totalCount={items.length}
              filters={filters}
              onFiltersChange={setFilters}
              sortConfig={sortConfig}
              onSortChange={handleSortChange}
              onSelectItem={handleSelectItem}
              onCreateNew={handleOpenNew}
              onOpenImport={canEdit ? () => setShowImportModal(true) : undefined}
              onOpenExport={() => setShowExportModal(true)}
              onRequestAssign={(eq) => {
                if (!canEdit) return;
                setAssignModalState({ open: true, equipment: eq, person: null });
              }}
              onReturnToWarehouse={handleReturnToWarehouse}
            />
          )}

          {activeTab === 'calibraciones' && (
            <CalibrationView
              items={items}
              onUpdateItem={handleUpdateInline}
              onSelectItem={handleSelectItem}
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
        </main>
      </div>

      {/* Edit / Create Slide-over Drawer */}
      <EquipmentDrawer
        item={drawerItem}
        isNew={isNewItem}
        personnel={personnel}
        onClose={() => setDrawerItem(null)}
        onSave={handleSaveItem}
        onDelete={handleDeleteItem}
        onDuplicate={handleDuplicateItem}
        onQuickAddPerson={handleQuickAddPerson}
      />

      {/* Bulk Entry & CSV Import Modal */}
      {showImportModal && canEdit && (
        <ImportModal
          nextIndex={nextIndex}
          personnel={personnel}
          onClose={() => setShowImportModal(false)}
          onImport={handleImportItems}
        />
      )}

      {/* Excel Reports Export Modal */}
      {showExportModal && (
        <ReportExportModal
          allItems={items}
          filteredItems={filteredAndSortedItems}
          personnel={personnel}
          hasActiveFilters={
            filters.search !== '' ||
            filters.estadoActual !== '' ||
            filters.estadoActual2 !== '' ||
            filters.ubicacionActual !== '' ||
            filters.tipo !== '' ||
            filters.marca !== '' ||
            filters.frecuencia !== '' ||
            filters.area !== '' ||
            filters.contenedor !== '' ||
            filters.soloAsignados !== 'all' ||
            filters.disponibilidad !== 'all'
          }
          onClose={() => setShowExportModal(false)}
        />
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
          onAddOrUpdateMember={(params) =>
            addOrUpdateAuthorizedMember({
              ...params,
              adminUid: user.uid,
              currentWorkspace: workspace,
              equipmentIds: items.map((i) => i.id),
              personnelIds: personnel.map((p) => p.id),
            })
          }
          onRemoveMember={(email) =>
            removeAuthorizedMember({
              email,
              currentWorkspace: workspace,
              equipmentIds: items.map((i) => i.id),
              personnelIds: personnel.map((p) => p.id),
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

      {/* Clear All Data Confirmation Modal */}
      {showClearModal && canEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <Trash2 className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Vaciar Datos en la Nube
                </h3>
              </div>
              <button
                type="button"
                aria-label="Cerrar"
                onClick={() => setShowClearModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Elige qué información deseas eliminar de la base de datos en la
                nube para volver a ingresar tus registros desde cero.
              </p>

              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  Equipos actuales:{' '}
                  <strong className="text-slate-900 tabular-nums">
                    {items.length}
                  </strong>
                </span>
                <span className="text-slate-600">
                  Personal actual:{' '}
                  <strong className="text-slate-900 tabular-nums">
                    {personnel.length}
                  </strong>
                </span>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => handleClearData('all')}
                  className="w-full px-4 py-2.5 text-xs font-semibold bg-red-600 text-white rounded-md hover:bg-red-700 transition-colors"
                >
                  Borrar todo (Equipos y Personal)
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleClearData('equipment')}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors"
                  >
                    Solo borrar Equipos
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearData('personnel')}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 transition-colors"
                  >
                    Solo borrar Personal
                  </button>
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setShowClearModal(false)}
                className="px-4 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-100"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
