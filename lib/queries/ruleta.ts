import { createClient } from "@/lib/supabase/server";
import type { PremioPendiente, RuletaEstado } from "@/lib/ruleta";

/** Ruleta del cliente con sesión. null = apagada, o base sin 0044. */
export async function getRuleta(qrToken: string): Promise<RuletaEstado | null> {
  const sb = await createClient();
  const { data, error } = await sb.rpc("ruleta_estado", { p_qr_token: qrToken });
  return error ? null : (data as RuletaEstado | null);
}

/** Premios que el cliente puede usar en esta sucursal (POS). Nunca bloquea el cobro. */
export async function getPremiosParaVenta(clienteId: string, sucursalId: string | null): Promise<PremioPendiente[]> {
  if (!sucursalId) return [];
  const sb = await createClient();
  const { data, error } = await sb.rpc("ruleta_premios_cliente", { p_cliente_id: clienteId, p_sucursal_id: sucursalId });
  return error ? [] : ((data as PremioPendiente[] | null) ?? []);
}
