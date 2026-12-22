import { redirect } from "next/navigation";
import { getQrToken } from "@/lib/session";
import { getRuleta } from "@/lib/queries/ruleta";
import { canalCliente } from "@/lib/realtime";
import { requireDashboard } from "@/lib/queries/cliente";
import { RuletaCliente } from "@/components/cliente/RuletaCliente";
import { VentaLive } from "@/components/cliente/VentaLive";

export default async function RuletaPage() {
  const dash = await requireDashboard();
  const token = await getQrToken();
  const estado = token ? await getRuleta(token) : null;
  if (!estado) redirect("/tarjeta");

  return (
    <div className="overflow-x-hidden px-5 pb-6 pt-12">
      <VentaLive canal={canalCliente(dash.cliente.id)} />
      <RuletaCliente estado={estado} />
    </div>
  );
}
