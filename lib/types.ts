// Tipos de dominio compartidos (espejo de las respuestas de los RPC).

export type ItemTipo = "servicio" | "producto";
export type MetodoPago = "efectivo" | "tarjeta" | "transferencia";

export interface ClienteInfo {
  id: string;
  numero: number;
  nombre: string;
  telefono: string;
  qr_token: string;
  created_at: string;
}

export interface VentaItemDetalle {
  nombre: string;
  precio: number;
  tipo: ItemTipo;
  cantidad: number;
}

export interface HistorialVenta {
  id: string;
  total: number;
  created_at: string;
  recompensa_canjeada: boolean;
  barbero: string | null;
  items: VentaItemDetalle[];
  // Para editar la venta desde la ficha (se completan en getClienteFicha).
  metodo_pago?: "efectivo" | "tarjeta" | "transferencia";
  barbero_id?: string | null;
}

export interface LoyaltyRawData {
  cortes_total: number;
  visitas_12m: number;
  recompensas_canjeadas: number;
  cortes_objetivo: number;
  ultima_visita: string | null;
}

/** Tarjeta de lealtad de UNA sucursal (la lealtad es por sucursal). */
export interface LoyaltySucursal extends LoyaltyRawData {
  sucursal_id: string;
  sucursal_nombre: string;
}

export interface ClienteDashboard {
  cliente: ClienteInfo;
  /** Tarjeta de la sucursal primaria/activa (compat: objeto único). */
  loyalty: LoyaltySucursal;
  /** Una tarjeta por sucursal activa (la app cliente deja elegir). */
  loyalty_sucursales: LoyaltySucursal[];
  historial: HistorialVenta[];
}

// ── CRM: clientes ───────────────────────────────────────────────
export interface ClienteRow {
  id: string;
  numero: number;
  nombre: string;
  telefono: string;
  correo: string | null;
  created_at: string;
  loyalty: LoyaltyRawData;
}

export interface ClienteNota {
  id: string;
  texto: string;
  created_at: string;
  autor_nombre: string | null;
}

export interface ClienteFicha {
  cliente: {
    id: string;
    numero: number;
    nombre: string;
    telefono: string;
    correo: string | null;
    created_at: string;
    activo: boolean;
  };
  loyalty: LoyaltyRawData;
  historial: HistorialVenta[];
  notas: ClienteNota[];
  etiquetas: string[];
  // Contexto para gestión (editar venta / ajustar sellos) desde el panel.
  sucursalId: string | null;
  barberos: { id: string; nombre: string }[];
  // De get_cliente_by_id (0035); undefined si la base aún no la tiene.
  totalInvertido?: number;
  tienePin?: boolean;
}

// ── Catálogo (panel admin) ──────────────────────────────────────
export interface Servicio {
  id: string;
  nombre: string;
  precio: number;
  categoria: string | null;
  duracion_min: number | null;
  /** Puntos de lealtad que otorga cada unidad vendida. 0 = no suma. */
  puntos: number;
  /** Corte de cabello: acepta los premios de descuento de la ruleta (0046). */
  ruleta_corte?: boolean;
  activo: boolean;
  orden: number;
  imagen_url: string | null;
}

export interface Producto {
  id: string;
  nombre: string;
  precio: number;
  categoria: string | null;
  activo: boolean;
  imagen_url: string | null;
  stock: number;
  stock_min: number;
  controla_stock: boolean;
  /** Puntos de lealtad que otorga cada unidad vendida. 0 = no suma. */
  puntos: number;
}

export interface Barbero {
  id: string;
  nombre: string;
  activo: boolean;
}

export interface ConfigLealtad {
  id: number;
  cortes_objetivo: number;
  ventana_meses: number;
}

// ── Sucursales ──────────────────────────────────────────────────
export interface Sucursal {
  id: string;
  nombre: string;
  direccion: string | null;
  telefono: string | null;
  activo: boolean;
  orden: number;
  created_at: string;
}

// ── Personal (staff con login) ──────────────────────────────────
export type RolStaff = "cajero" | "barbero" | "admin" | "dueno";

export interface StaffRow {
  id: string;
  user_id: string | null;
  nombre: string;
  rol: RolStaff;
  email: string | null;
  activo: boolean;
  created_at: string;
  last_sign_in_at: string | null;
  sucursal_id: string | null;
  sucursal_nombre: string | null;
  barbero_id: string | null; // ficha de barberos vinculada
}

// ── Agenda (citas) ──────────────────────────────────────────────
export type CitaUbicacion = "barberia" | "domicilio";
export type CitaEstado = "pendiente" | "confirmada" | "completada" | "cancelada";

export interface CitaRow {
  id: string;
  cliente_id: string | null;
  cliente_nombre: string | null;
  barbero_id: string | null;
  servicio_id: string | null;
  inicia_en: string;
  duracion_min: number;
  ubicacion: CitaUbicacion;
  direccion: string | null;
  nota: string | null;
  estado: CitaEstado;
  cliente: { nombre: string; telefono: string } | null;
  barbero: { nombre: string } | null;
  servicio: { nombre: string; precio: number; duracion_min: number | null } | null;
}

// ── Cupones (promociones) ───────────────────────────────────────
export type CuponTipo = "porcentaje" | "monto";

export interface Cupon {
  id: string;
  codigo: string;
  tipo: CuponTipo;
  valor: number;
  min_compra: number;
  vigencia_desde: string | null;
  vigencia_hasta: string | null;
  usos_max: number | null;
  usos: number;
  activo: boolean;
  created_at: string;
}
