// Cómo se DIBUJA cada premio de la ruleta. Las probabilidades reales, el sorteo
// y el canje viven en la base (0044_ruleta.sql); el `id` une las dos partes.

export type PremioIcono = "mascarilla" | "peine" | "corte" | "descuento" | "otra";

export interface Premio {
  id: string;
  /** Línea grande del gajo (máx. ~10 letras). */
  titulo: string;
  /** Línea chica del gajo. */
  detalle: string;
  /** Nombre completo, para el vale y la lista. */
  nombre: string;
  icono: PremioIcono;
  /** Solo para el prototipo: la app muestra la probabilidad que manda la base. */
  prob: number;
  /** Premio mayor: gajo dorado y confetti. */
  mayor?: boolean;
  /** No gana nada: sin vale, sin sonido de premio y no se guarda. */
  sinPremio?: boolean;
}

/** Probabilidad vigente de un premio, para publicarla. */
export interface PremioProb {
  id: string;
  nombre: string;
  prob: number;
}

/** Premio ganado y aún sin canjear (app del cliente). */
export interface PremioGuardado {
  id: string;
  premio_id: string;
  nombre: string;
  vence_en: string;
  /** Dónde se canjea; null = cualquier sucursal. */
  sucursal: string | null;
}

/** Respuesta de ruleta_estado. */
export interface RuletaEstado {
  giros: number;
  /** Ya usó su único giro (0045). */
  ya_giro?: boolean;
  vigencia_dias: number;
  premios: PremioProb[];
  ganados: PremioGuardado[];
}

export interface ResultadoGiro {
  id: string;
  premioId: string;
  venceEn: string;
  /** Giros que quedan. */
  giros: number;
}

/** Premio que el cajero puede aplicar o entregar. */
export interface PremioPendiente {
  id: string;
  nombre: string;
  tipo: "regalo" | "descuento_corte";
  /** % sobre un corte; null en regalos. */
  valor: number | null;
  vence_en: string;
}

export function fmtVence(iso: string): string {
  return new Date(iso).toLocaleDateString("es-GT", { day: "numeric", month: "long", timeZone: "America/Guatemala" });
}

export const VIGENCIA_DIAS = 15;

const MASCARILLA: Premio = { id: "mascarilla", titulo: "MASCARILLA", detalle: "gratis", nombre: "Mascarilla gratis", icono: "mascarilla", prob: 40 };
const PEINE: Premio = { id: "peine", titulo: "PEINE", detalle: "de regalo", nombre: "Peine de regalo", icono: "peine", prob: 15 };
const CORTE: Premio = { id: "corte", titulo: "CORTE", detalle: "gratis", nombre: "Corte gratis", icono: "corte", prob: 10, mayor: true };
const DESCUENTO: Premio = { id: "desc35", titulo: "35%", detalle: "descuento", nombre: "35% de descuento", icono: "descuento", prob: 15 };
const OTRO_ANIO: Premio = { id: "otro-anio", titulo: "NI MODO", detalle: "el otro año", nombre: "Inténtalo el otro año", icono: "otra", prob: 20, sinPremio: true };

export const PREMIOS: Premio[] = [MASCARILLA, OTRO_ANIO, PEINE, DESCUENTO, CORTE];

/** Gajos en orden horario. Se repiten para que el tamaño que ocupa cada premio
 *  se parezca a su probabilidad real. La cantidad debe ser par (dos tonos). */
export const GAJOS: Premio[] = [MASCARILLA, PEINE, OTRO_ANIO, MASCARILLA, CORTE, OTRO_ANIO, MASCARILLA, DESCUENTO];
