import "server-only";
import { createHmac } from "node:crypto";
import { isIPv6 } from "node:net";
import { headers } from "next/headers";

/** IPv6: los primeros 4 grupos (/64). Un mismo teléfono cambia el resto a cada rato. */
function redDe(ip: string): string {
  if (!isIPv6(ip)) return ip;
  const v4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4) return v4[1];
  const [izq, der] = ip.toLowerCase().split("%")[0].split("::");
  const a = izq ? izq.split(":") : [];
  const b = der ? der.split(":") : [];
  const grupos = der === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return grupos.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}

/**
 * Identificador anónimo de la conexión, para límites por IP. Vercel escribe
 * estos headers y descarta los que mande el visitante, así que no se falsifican.
 * Sale como HMAC: la base nunca guarda la IP.
 */
export async function conexionActual(): Promise<string> {
  const llave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!llave) throw new Error("Falta SUPABASE_SERVICE_ROLE_KEY para el límite por conexión.");
  const h = await headers();
  const ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0].trim() || "desconocida";
  return createHmac("sha256", llave).update(`conexion:${redDe(ip)}`).digest("hex").slice(0, 32);
}
