import { notFound } from "next/navigation";
import { VentaPOS } from "@/components/admin/VentaPOS";
import type { Producto, Servicio } from "@/lib/types";

// Caja con datos inventados, para revisar el canje de premios sin tocar la base.
// Los ids no existen: "Confirmar venta" y "Entregar" siempre fallan aquí.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const base = { categoria: null, activo: true, imagen_url: null };
const SERVICIOS: Servicio[] = [
  { ...base, id: id(1), nombre: "Corte", precio: 80, puntos: 1, ruleta_corte: true, duracion_min: 30, orden: 1 },
  { ...base, id: id(2), nombre: "Corte y barba", precio: 120, puntos: 1, duracion_min: 45, orden: 2 },
];
const PRODUCTOS: Producto[] = [
  { ...base, id: id(3), nombre: "Agua", precio: 10, puntos: 0, stock: 0, stock_min: 0, controla_stock: false },
];

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  const vence = new Date("2027-01-06T05:59:59Z").toISOString();
  return (
    <main className="px-5 pb-40 pt-8">
      <VentaPOS
        cliente={{ id: id(9), nombre: "Cliente de prueba", numero: 1 }}
        loyaltyRaw={{ cortes_total: 6, visitas_12m: 6, recompensas_canjeadas: 0, cortes_objetivo: 6, ultima_visita: null }}
        servicios={SERVICIOS}
        productos={PRODUCTOS}
        barberos={[{ id: id(8), nombre: "Barbero", activo: true }]}
        canjeAbiertoInicial
        sucursalId={id(7)}
        premios={[
          { id: id(4), nombre: "Mascarilla gratis", tipo: "regalo", valor: null, vence_en: vence },
          { id: id(5), nombre: "35% de descuento", tipo: "descuento_corte", valor: 35, canje_desde: "2027-01-06T06:00:00Z", vence_en: "2027-02-01T05:59:59Z", disponible: new Date() >= new Date("2027-01-06T06:00:00Z") },
          { id: id(6), nombre: "Corte gratis", tipo: "descuento_corte", valor: 100, canje_desde: "2027-01-06T06:00:00Z", vence_en: "2027-02-01T05:59:59Z", disponible: new Date() >= new Date("2027-01-06T06:00:00Z") },
        ]}
      />
    </main>
  );
}
