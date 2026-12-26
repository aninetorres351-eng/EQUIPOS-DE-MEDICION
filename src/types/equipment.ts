export type EstadoActual = 'VIGENTE' | 'POR CALIBRAR' | 'VENCIDO';

export type FrecuenciaCalibracion =
  | 'ANUAL'
  | 'SEMESTRAL'
  | 'TRIMESTRAL'
  | 'MENSUAL'
  | 'NO APLICA';

export type UbicacionActual = string;

export type EquipmentSection = 'MASTER' | 'PIPING';

export interface EquipmentItem {
  id: string;
  seccion?: EquipmentSection;
  // A. Identificación del Equipo (Cols 1-9)
  indice: number;
  codigoSical: string;
  descripcion: string;
  tipo: string;
  unidad: string;
  cantidad: number;
  serie: string;
  marca: string;
  modelo: string;

  // B. Calibración y Estado (Cols 10-14, 25-26)
  frecuenciaCalibracion: FrecuenciaCalibracion;
  fechaCalibracion: string; // YYYY-MM-DD or ''
  vencimientoCalibracion: string; // YYYY-MM-DD or ''
  estadoActual: EstadoActual;
  estadoActual2: string;
  certificado: string;

  // C. Guías y Ubicación (Cols 15-19)
  grEnvio: string;
  fechaEnvio: string; // YYYY-MM-DD or ''
  grRecepcion: string;
  fechaRecepcion: string; // YYYY-MM-DD or ''
  ubicacionActual: UbicacionActual;

  // D. Asignación de Personal (Cols 20-24)
  dni: string;
  nombreApellido: string;
  cargo: string;
  area: string;
  fechaAsignacion: string; // YYYY-MM-DD or ''

  // E. Ubicación Física en Almacén (Cols 27-30)
  contenedor: string;
  estante: string;
  letra: string;
  columna: string;

  // F. Certificados de Calibración en PDF (Firestore Base64 + Historial)
  certificadoPdfUrl?: string;
  certificadoPdfNombre?: string;
  certificadoPdfFecha?: string;
  certificadosHistorial?: EquipmentCertificate[];

  // Transient import hints (never persisted to Firestore)
  hasExplicitLocation?: boolean;
  hasExplicitEstado?: boolean;
  hasExplicitEstado2?: boolean;
}

export interface EquipmentCertificate {
  id: string;
  fileName: string;
  url: string;
  storagePath: string;
  calibrationDate: string; // YYYY-MM-DD or ''
  uploadedAt: string; // ISO timestamp
  uploadedBy?: string;
  sizeBytes?: number;
  // Transient in-memory Base64 used only before a newly created equipment is saved
  base64Data?: string;
}

export interface PersonnelMember {
  id: string;
  dni: string;
  nombreApellido: string;
  cargo: string;
  area: string;
  estado: 'ACTIVO' | 'INACTIVO';
}

export type ViewTab =
  | 'inventario'
  | 'piping'
  | 'verificacion'
  | 'calibraciones'
  | 'guias'
  | 'almacen'
  | 'personal'
  | 'historial';

export type AuditAction =
  | 'CREACION'
  | 'EDICION'
  | 'CALIBRACION'
  | 'ASIGNACION'
  | 'DEVOLUCION'
  | 'ELIMINACION'
  | 'IMPORTACION';

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  action: AuditAction;
  equipmentId: string;
  codigoSical: string;
  equipmentDescription: string;
  equipmentSerie?: string;
  custodianName?: string;
  custodianDni?: string;
  details: string;
  timestampIso: string;
}

export type ColumnGroupPreset =
  | 'all'
  | 'identificacion'
  | 'calibracion'
  | 'logistica'
  | 'personal_almacen';

export interface FilterState {
  search: string;
  estadoActual: string;
  estadoActual2: string;
  ubicacionActual: string;
  tipo: string;
  marca: string;
  frecuencia: string;
  area: string;
  contenedor: string;
  soloAsignados: 'all' | 'assigned' | 'unassigned';
  disponibilidad: 'all' | 'DISPONIBLE' | 'SIN_STOCK';
}

export type SortDirection = 'asc' | 'desc';

export interface SortConfig {
  key: keyof EquipmentItem | 'dg';
  direction: SortDirection;
}

export interface BarcodeScanRecord {
  id: string;
  scannedAtIso: string;
  scannedCode: string;
  status: 'FOUND' | 'NOT_FOUND';
  matchedBy?: 'SERIE' | 'SICAL';
  equipmentId?: string;
  seccion?: EquipmentSection;
  codigoSical: string;
  serie: string;
  descripcion: string;
  marca: string;
  modelo: string;
  ubicacionActual: string;
  ubicacionAnterior: string;
  ubicacionNueva: string;
  locationUpdated?: boolean;
  alreadyAtDestination?: boolean;
  releasedFromAssignment?: boolean;
  estadoActual: EstadoActual | '';
  vencimientoCalibracion: string;
  responsable: string;
  dniResponsable: string;
  previousResponsable?: string;
  previousDni?: string;
  duplicateInSession?: boolean;
  matchCount?: number;
  scannedByEmail?: string;
  scannedByName?: string;
}
