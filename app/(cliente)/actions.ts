"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdmin } from "@/lib/supabase/admin";
import { conexionActual } from "@/lib/ip";
import { setQrToken, clearQrToken, getQrToken } from "@/lib/session";
import { pushNuevoClienteStaff } from "@/lib/push/eventos";
import { qrVigente, type QrVigente } from "@/lib/qr";
import type { ResultadoGiro } from "@/lib/ruleta";

export interface FormState {
  error?: string;
  // Eco de lo escrito (registro): React 19 resetea el form tras cada submit y
  // sin esto un error (teléfono duplicado, PIN) borraba todos los campos.
  valores?: { nombre: string; telefono: string; correo: string };
  /** Login: la cuenta no tiene PIN → la página cambia al paso de crearlo. */
  setup?: boolean;
}

const esPinValido = (pin: string) => /^\d{6}$/.test(pin);

/** Registro: código de recepción + nombre + teléfono + PIN → crea cuenta, abre sesión. */
export async function registerCliente(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const nombre = String(formData.get("nombre") ?? "").trim();
  const telefono = String(formData.get("telefono") ?? "").trim();
  const correo = String(formData.get("correo") ?? "").trim();
  const pin = String(formData.get("pin") ?? "");
  const pin2 = String(formData.get("pin2") ?? "");
  const codigo = String(formData.get("codigo") ?? "").replace(/\D/g, "");
  const valores = { nombre, telefono, correo };
  // Largo máximo del nombre (evita spam en el push "cliente nuevo" al staff).
  const NOMBRE_MAX = 60;

  if (!/^\d{6}$/.test(codigo)) return { error: "Escribe el código de 6 dígitos que te dieron en recepción.", valores };
  if (!nombre) return { error: "Escribe tu nombre.", valores };
  if (nombre.length > NOMBRE_MAX) return { error: `El nombre admite máximo ${NOMBRE_MAX} caracteres.`, valores };
  if (telefono.replace(/\D/g, "").length < 8) return { error: "Escribe un teléfono válido.", valores };
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: "Escribe un correo válido.", valores };
  if (!esPinValido(pin)) return { error: "El PIN debe ser de 6 dígitos.", valores };
  if (pin !== pin2) return { error: "Los PIN no coinciden.", valores };

  // Con service role: solo el servidor conoce la IP real, y la base aplica el
  // límite por conexión y gasta el código (0052, 0054).
  const { data, error } = await createAdmin().rpc("register_cliente_web", {
    p_conexion: await conexionActual(),
    p_nombre: nombre,
    p_telefono: telefono,
    p_correo: correo || null,
    p_pin: pin,
    p_codigo: codigo,
  });
  if (error) return { error: "No pudimos crear tu cuenta. Intenta de nuevo.", valores };

  const res = data as
    | { ok: true; qr_token: string }
    | { ok: false; error: "limite" | "codigo_invalido" | "telefono_existe"; segundos?: number };
  if (!res.ok) {
    if (res.error === "limite") {
      const min = Math.max(1, Math.ceil((res.segundos ?? 600) / 60));
      return { error: `Demasiados intentos desde esta conexión. Espera ${min} min o pide en recepción que te registren.`, valores };
    }
    if (res.error === "codigo_invalido") {
      return { error: "El código no es válido o ya venció. Pide uno nuevo en recepción.", valores };
    }
    return { error: "Ya existe una cuenta con ese teléfono. Inicia sesión.", valores };
  }

  await setQrToken(res.qr_token);
  await pushNuevoClienteStaff(nombre);
  redirect("/tarjeta");
}

/** Paso 1 del login: decide si la cuenta pide PIN o necesita configurarlo. */
export async function estadoTelefono(
  telefono: string,
): Promise<"no_existe" | "necesita_pin" | "con_pin" | "error"> {
  if (telefono.replace(/\D/g, "").length < 8) return "no_existe";
  const sb = await createClient();
  const { data, error } = await sb.rpc("cliente_login_estado", { p_telefono: telefono });
  if (error) return "error";
  return (data as "no_existe" | "necesita_pin" | "con_pin") ?? "error";
}

/** Paso 2 del login: teléfono + PIN, con lockout. */
export async function loginCliente(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const telefono = String(formData.get("telefono") ?? "").trim();
  const pin = String(formData.get("pin") ?? "");
  if (!esPinValido(pin)) return { error: "Ingresa tu PIN de 6 dígitos." };

  const sb = await createClient();
  const { data, error } = await sb.rpc("login_cliente", { p_telefono: telefono, p_pin: pin });
  if (error) return { error: "No pudimos verificar tu cuenta." };

  const res = data as
    | { ok: true; qr_token: string }
    | { ok: false; error: string; restantes?: number; segundos?: number };

  if (!res.ok) {
    if (res.error === "bloqueado") {
      const min = Math.max(1, Math.ceil((res.segundos ?? 300) / 60));
      return { error: `Demasiados intentos. Espera ${min} min e intenta de nuevo.` };
    }
    if (res.error === "pin_incorrecto") {
      const r = res.restantes ?? 0;
      return { error: `PIN incorrecto. Te queda${r === 1 ? "" : "n"} ${r} intento${r === 1 ? "" : "s"}.` };
    }
    // La página pasa sola al paso de crear PIN (p.ej. lo reiniciaron mientras
    // el cliente estaba en "Ingresa tu PIN").
    if (res.error === "necesita_pin") return { error: "Tu cuenta necesita un PIN nuevo. Pide tu código en la barbería.", setup: true };
    return { error: "No encontramos una cuenta con ese teléfono." };
  }

  await setQrToken(res.qr_token);
  redirect("/tarjeta");
}

/** Crear PIN (cuenta sin PIN) o restablecerlo (olvidó el PIN), con código de activación. */
export async function crearPin(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const telefono = String(formData.get("telefono") ?? "").trim();
  const pin = String(formData.get("pin") ?? "");
  const pin2 = String(formData.get("pin2") ?? "");
  const codigo = String(formData.get("codigo") ?? "").replace(/\D/g, "");
  // Validar antes de la RPC: un código vacío o incompleto cuenta como fallo en
  // la base (5 fallos invalidan el código y el cliente debe volver a la barbería).
  if (!/^\d{6}$/.test(codigo)) {
    return { error: "Escribe el código de activación de 6 dígitos que te dio la barbería." };
  }
  if (!esPinValido(pin)) return { error: "El PIN debe ser de 6 dígitos." };
  if (pin !== pin2) return { error: "Los PIN no coinciden." };

  const sb = await createClient();
  // Crear/restablecer el PIN exige el código de activación que genera el staff
  // (0038). Sin plan B a la firma vieja: esa no pedía código.
  const { data, error } = await sb.rpc("set_cliente_pin", { p_telefono: telefono, p_pin: pin, p_codigo: codigo });
  const VENCIDO = "Tu código venció o ya no es válido. Pide uno nuevo en la barbería.";
  if (error) {
    // Base sin 0043: los estados llegan como excepción.
    if (/vencido|inexistente/i.test(error.message)) return { error: VENCIDO };
    if (/no encontrada/i.test(error.message)) return { error: "No encontramos una cuenta con ese teléfono." };
    return { error: "No pudimos configurar tu PIN. Intenta de nuevo." };
  }

  // 0043 devuelve json; antes de 0043, text (qr_token) o null (código malo).
  const res = (typeof data === "string" || data == null
    ? data ? { ok: true, qr_token: data } : { ok: false, error: "codigo_incorrecto" }
    : data) as
    | { ok: true; qr_token: string }
    | { ok: false; error: string; restantes?: number };

  if (!res.ok) {
    if (res.error === "codigo_vencido") return { error: VENCIDO };
    if (res.error === "no_encontrado") return { error: "No encontramos una cuenta con ese teléfono." };
    const r = res.restantes;
    return {
      error: r == null
        ? "Código de activación incorrecto."
        : `Código de activación incorrecto. Te queda${r === 1 ? "" : "n"} ${r} intento${r === 1 ? "" : "s"}.`,
    };
  }

  await setQrToken(res.qr_token);
  redirect("/tarjeta");
}

/** Siguiente QR rotativo de la tarjeta (la tarjeta lo pide cada ~30 s). */
export async function refrescarQr(): Promise<QrVigente | null> {
  const token = await getQrToken();
  return token ? qrVigente(token) : null;
}

/** Gasta un giro. El premio lo sortea la base (0044); null si no se pudo. */
export async function girarRuleta(): Promise<ResultadoGiro | null> {
  const token = await getQrToken();
  if (!token) return null;
  const sb = await createClient();
  const { data, error } = await sb.rpc("ruleta_girar", { p_qr_token: token });
  if (error || !data) return null;
  const r = data as { id: string; premio_id: string; canje_desde?: string | null; vence_en: string; giros: number };
  return { id: r.id, premioId: r.premio_id, canjeDesde: r.canje_desde, venceEn: r.vence_en, giros: r.giros };
}

/** endpoint: suscripción push de este teléfono, para que deje de ser de este cliente. */
export async function logout(endpoint?: string | null): Promise<void> {
  const token = await getQrToken();
  if (endpoint && token) {
    const admin = createAdmin();
    const { data } = await admin.from("clientes").select("id").eq("qr_token", token).maybeSingle();
    if (data) {
      await admin
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint)
        .eq("owner_type", "cliente")
        .eq("owner_id", data.id);
    }
  }
  await clearQrToken();
  redirect("/");
}
