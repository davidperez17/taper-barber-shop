import { redirect } from "next/navigation";
import { getClienteParaVenta, getCatalogo } from "@/lib/queries/admin";
import { getPremiosParaVenta } from "@/lib/queries/ruleta";
import { getStaff } from "@/lib/queries/staff";
import { getSucursalActiva } from "@/lib/sucursal";
import { VentaPOS } from "@/components/admin/VentaPOS";
import { canjeAbierto } from "@/lib/horario";

export default async function VentaPage({
  params,
}: {
  params: Promise<{ clienteId: string }>;
}) {
  const { clienteId } = await params;
  const staff = await getStaff();
  if (!staff) redirect("/admin/login");
  const sucursalId = await getSucursalActiva(staff);
  const [dash, catalogo, premios] = await Promise.all([
    getClienteParaVenta(clienteId, sucursalId),
    getCatalogo(sucursalId),
    getPremiosParaVenta(clienteId, sucursalId),
  ]);
  if (!dash) redirect("/admin");

  return (
    <VentaPOS
      cliente={{ id: dash.cliente.id, nombre: dash.cliente.nombre, numero: dash.cliente.numero }}
      loyaltyRaw={dash.loyalty}
      servicios={catalogo.servicios}
      productos={catalogo.productos}
      barberos={catalogo.barberos}
      defaultBarberoId={staff.barbero_id}
      canjeAbiertoInicial={canjeAbierto()}
      sucursalId={sucursalId}
      premios={premios}
    />
  );
}
