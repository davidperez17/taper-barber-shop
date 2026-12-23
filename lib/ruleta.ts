// Cómo se DIBUJA cada premio de la ruleta. Las probabilidades reales, el sorteo
// y el canje viven en la base (0044_ruleta.sql); el `id` une las dos partes.

export type PremioIcono = "mascarilla" | "peine" | "corte" | "descuento" | "otra";

/** Cuánto se festeja: 0 nada, 1 regalo, 2 descuento, 3 premio mayor. */
export type NivelPremio = 0 | 1 | 2 | 3;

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
  /** 0 = no gana nada: sin vale, sin sonido de premio y no se guarda. El festejo crece con el valor; el 3 además lleva gajo dorado y su propio sonido. */
  nivel: NivelPremio;
  /** Solo vale para un corte de cabello, sin barba. */
  soloCabello?: boolean;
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
  /** Primer día de canje; null = desde que se gana. */
  canje_desde?: string | null;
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
  canjeDesde?: string | null;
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
  canje_desde?: string | null;
  vence_en: string;
  /** false = aún no llega su primer día de canje. */
  disponible?: boolean;
  /** true = el cliente aún no tiene ninguna compra pagada (0054). */
  falta_compra?: boolean;
}

/** La probabilidad (%) en palabras; sale del valor vigente en la base. */
export function probEnPalabras(prob: number): string {
  if (prob <= 0) return "Agotado por ahora"; // llegó a su tope o ya no se sortea
  if (prob >= 30) return "Alta";
  if (prob >= 18) return "Media";
  if (prob >= 12) return "Baja";
  return "Muy baja";
}

export function fmtVence(iso: string): string {
  return new Date(iso).toLocaleDateString("es-GT", { day: "numeric", month: "long", timeZone: "America/Guatemala" });
}

/** "Vence el…" o, si tiene fecha de inicio, "Se canjea del… al…". */
export function fmtCanje(desde: string | null | undefined, vence: string): string {
  return desde ? `Se canjea del ${fmtVence(desde)} al ${fmtVence(vence)}` : `Vence el ${fmtVence(vence)}`;
}

export const VIGENCIA_DIAS = 15;

/** Último día para girar. Solo texto: el cierre real es ruleta_config.termina_en (0050). Cambiar los dos. */
export const ULTIMO_DIA = "15 de enero";

const MASCARILLA: Premio = { id: "mascarilla", titulo: "MASCARILLA", detalle: "gratis", nombre: "Mascarilla gratis", icono: "mascarilla", nivel: 1, prob: 40 };
const PEINE: Premio = { id: "peine", titulo: "PEINE", detalle: "de regalo", nombre: "Peine de regalo", icono: "peine", nivel: 1, prob: 15 };
const CORTE: Premio = { id: "corte", titulo: "CORTE", detalle: "gratis", nombre: "Corte gratis", icono: "corte", nivel: 3, prob: 10, soloCabello: true };
const DESCUENTO: Premio = { id: "desc35", titulo: "35%", detalle: "descuento", nombre: "35% de descuento", icono: "descuento", nivel: 2, prob: 15, soloCabello: true };
const OTRO_ANIO: Premio = { id: "otro-anio", titulo: "NI MODO", detalle: "el otro año", nombre: "Inténtalo el otro año", icono: "otra", nivel: 0, prob: 20 };

export const PREMIOS: Premio[] = [MASCARILLA, OTRO_ANIO, PEINE, DESCUENTO, CORTE];

/** Gajos en orden horario. Se repiten para que el tamaño que ocupa cada premio
 *  se parezca a su probabilidad real. La cantidad debe ser par (dos tonos). */
export const GAJOS: Premio[] = [MASCARILLA, PEINE, OTRO_ANIO, MASCARILLA, CORTE, OTRO_ANIO, MASCARILLA, DESCUENTO];
