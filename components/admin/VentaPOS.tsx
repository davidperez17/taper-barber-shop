"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { entregarPremio, recordVenta, validarCupon, type VentaItemInput, type VentaInput } from "@/app/admin/actions";
import { enqueueVenta } from "@/lib/offline";
import { computeLoyalty, memberId, TIER_LABEL, TIER_SURFACE, type LoyaltyRaw } from "@/lib/loyalty";
import { fmtDiaMes, fmtQ } from "@/lib/format";
import { canjeAbierto, CANJE_HORARIO } from "@/lib/horario";
import type { Servicio, Producto, Barbero } from "@/lib/types";
import { fmtCanje, type PremioPendiente } from "@/lib/ruleta";
import { IconCheck } from "@/components/icons";
import { Thumb } from "@/components/admin/Thumb";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";

interface Props {
  cliente: { id: string; nombre: string; numero: number };
  loyaltyRaw: LoyaltyRaw & { ultima_visita: string | null };
  servicios: Servicio[];
  productos: Producto[];
  barberos: Barbero[];
  defaultBarberoId?: string | null; // barbero del staff logueado (auto-atribución)
  canjeAbiertoInicial: boolean; // ventana de canje calculada en el server (evita mismatch de hidratación)
  sucursalId: string | null; // sucursal activa al abrir el POS (se guarda con la venta offline)
  premios: PremioPendiente[]; // premios de la ruleta por canjear en esta sucursal
}

type MetodoPago = "efectivo" | "tarjeta" | "transferencia";

export function VentaPOS({ cliente, loyaltyRaw, servicios, productos, barberos, defaultBarberoId, canjeAbiertoInicial, sucursalId, premios }: Props) {
  const router = useRouter();
  const loyalty = computeLoyalty(loyaltyRaw);

  // Pre-selecciona al barbero del staff logueado si está en la lista; si no, el primero.
  const barberoInicial = defaultBarberoId && barberos.some((b) => b.id === defaultBarberoId)
    ? defaultBarberoId
    : barberos[0]?.id ?? "";

  const [serv, setServ] = useState<Record<string, number>>({});
  const [prod, setProd] = useState<Record<string, number>>({});
  const [barbero, setBarbero] = useState<string>(barberoInicial);
  const [metodo, setMetodo] = useState<MetodoPago>("efectivo");
  const [canjear, setCanjear] = useState(false);
  const [cuponCodigo, setCuponCodigo] = useState("");
  const [cupon, setCupon] = useState<{ cuponId: string; codigo: string; descuento: number; subtotal: number } | null>(null);
  const [cuponError, setCuponError] = useState<string | null>(null);
  const [cuponPending, setCuponPending] = useState(false);
  const [premioId, setPremioId] = useState<string | null>(null);
  // El premio completo y no solo su id: al entregarlo, el servidor ya no lo manda
  // en `premios` y aquí debe seguir a la vista como "Entregado".
  const [entregados, setEntregados] = useState<PremioPendiente[]>([]);
  const [entregando, setEntregando] = useState<string | null>(null);
  const [premioError, setPremioError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [pendiente, setPendiente] = useState(false);
  // Congelado al confirmar: la pantalla de éxito no debe depender del carrito.
  const [puntosGanados, setPuntosGanados] = useState(0);

  // La ventana de canje (L–V 10:30–19:30 GT) puede cerrarse con el POS abierto,
  // así que se revisa cada minuto además del valor que llegó del server.
  const [canjeAbiertoAhora, setCanjeAbiertoAhora] = useState(canjeAbiertoInicial);
  useEffect(() => {
    const id = setInterval(() => {
      const abierto = canjeAbierto();
      setCanjeAbiertoAhora(abierto);
      if (!abierto) setCanjear(false);
    }, 60_000);
    return () => clearInterval(id);
  }, []);
  const puedeCanjear = loyalty.recompensaDisponible && canjeAbiertoAhora;

  const inc = (m: Record<string, number>, set: (v: Record<string, number>) => void, id: string, d: number) => {
    const next = { ...m, [id]: Math.max(0, (m[id] ?? 0) + d) };
    if (next[id] === 0) delete next[id];
    set(next);
  };

  // Vender sin stock se permite (no perder la venta), pero se avisa una vez por
  // producto. El stock puede quedar negativo = faltante por reponer (ledger real).
  const [okSinStock, setOkSinStock] = useState<Record<string, true>>({});
  const [sinStock, setSinStock] = useState<Producto | null>(null);
  const addProducto = (p: Producto) => {
    const q = prod[p.id] ?? 0;
    if (p.controla_stock && q + 1 > p.stock && !okSinStock[p.id]) {
      setSinStock(p); // confirmación temática antes de vender en negativo
      return;
    }
    inc(prod, setProd, p.id, 1);
  };
  const confirmarSinStock = () => {
    const p = sinStock;
    if (!p) return;
    setOkSinStock((s) => ({ ...s, [p.id]: true }));
    inc(prod, setProd, p.id, 1);
    setSinStock(null);
  };
  const subProducto = (p: Producto) => {
    if ((prod[p.id] ?? 0) - 1 <= 0) {
      setOkSinStock((s) => { const n = { ...s }; delete n[p.id]; return n; });
    }
    inc(prod, setProd, p.id, -1);
  };

  // Candado del CANJE, no de la acumulación: la recompensa es un corte gratis,
  // así que exige un servicio de lealtad en el carrito (no se canjea un corte
  // comprando pomada). Para lo que suma la tarjeta, ver `puntosCarrito`.
  const hayServicioLealtadEnCarrito = useMemo(
    () => servicios.some((s) => s.puntos > 0 && (serv[s.id] ?? 0) > 0),
    [serv, servicios],
  );

  // Espejo en cliente del cálculo del servidor, solo para mostrar: la verdad
  // la fija record_venta leyendo `puntos` del catálogo. Incluye productos.
  const puntosCarrito = useMemo(
    () =>
      servicios.reduce((n, s) => n + s.puntos * (serv[s.id] ?? 0), 0) +
      productos.reduce((n, p) => n + p.puntos * (prod[p.id] ?? 0), 0),
    [serv, prod, servicios, productos],
  );

  // El corte gratis canjeado NO otorga sello: descuenta sus puntos del conteo
  // que se muestra tras la venta (espejo de lo que hace record_venta).
  const puntosRecompensa = useMemo(() => {
    if (!canjear || !hayServicioLealtadEnCarrito) return 0;
    const s = servicios.find((s) => s.puntos > 0 && (serv[s.id] ?? 0) > 0);
    return s ? s.puntos : 0;
  }, [canjear, hayServicioLealtadEnCarrito, serv, servicios]);

  const { items, total } = useMemo(() => {
    const it: VentaItemInput[] = [];
    let usadoGratis = false;
    for (const s of servicios) {
      const q = serv[s.id] ?? 0;
      if (q <= 0) continue;
      const precio = Number(s.precio);
      // El corte gratis cubre UNA sola unidad del primer servicio de lealtad.
      // Si hay más de una, el resto se cobra normal (una recompensa ≠ línea entera).
      if (canjear && hayServicioLealtadEnCarrito && s.puntos > 0 && !usadoGratis) {
        usadoGratis = true;
        // El corte gratis es la recompensa: no vuelve a otorgar sello (record_venta lo fuerza a 0).
        it.push({ tipo: "servicio", servicio_id: s.id, nombre: s.nombre, precio: 0, cantidad: 1, es_recompensa: true });
        if (q > 1) it.push({ tipo: "servicio", servicio_id: s.id, nombre: s.nombre, precio, cantidad: q - 1 });
        continue;
      }
      it.push({ tipo: "servicio", servicio_id: s.id, nombre: s.nombre, precio, cantidad: q });
    }
    for (const p of productos) {
      const q = prod[p.id] ?? 0;
      if (q <= 0) continue;
      it.push({ tipo: "producto", producto_id: p.id, nombre: p.nombre, precio: Number(p.precio), cantidad: q });
    }
    const tot = it.reduce((s, i) => s + i.precio * i.cantidad, 0);
    return { items: it, total: tot };
  }, [serv, prod, canjear, hayServicioLealtadEnCarrito, servicios, productos]);

  // El cupón se validó contra un subtotal concreto: si el carrito cambió, ya no aplica.
  const cuponVigente = cupon && cupon.subtotal === total ? cupon : null;

  // Premio de la ruleta: descuenta UN corte de cabello, el más barato del carrito (espejo
  // de record_venta_premio). No se combina con cupón, con el corte de la tarjeta ni con barba.
  const listaPremios = [...premios, ...entregados.filter((e) => !premios.some((p) => p.id === e.id))];
  const premio = premios.find((p) => p.id === premioId) ?? null;
  const premioConBarba = premio !== null && servicios.some((s) => /barba/i.test(s.nombre) && (serv[s.id] ?? 0) > 0);
  const cortePremio = premio && !premioConBarba
    ? servicios
        .filter((s) => s.ruleta_corte && Number(s.precio) > 0 && (serv[s.id] ?? 0) > 0)
        .sort((a, b) => Number(a.precio) - Number(b.precio))[0]
    : undefined;
  const descuentoPremio =
    premio && cortePremio ? Math.round(Number(cortePremio.precio) * Number(premio.valor ?? 0)) / 100 : 0;
  const descuento = premio ? descuentoPremio : (cuponVigente?.descuento ?? 0);
  const premioGratis = Number(premio?.valor) === 100;
  const premioFueraHorario = premioGratis && !canjeAbiertoAhora;
  const totalFinal = Math.max(0, total - descuento);

  const puntosNetos = Math.max(0, puntosCarrito - puntosRecompensa - (premioGratis ? (cortePremio?.puntos ?? 0) : 0));

  function elegirPremio(id: string | null) {
    setPremioId(id);
    setPremioError(null);
    if (id) {
      setCanjear(false);
      quitarCupon();
    }
  }

  async function entregar(p: PremioPendiente) {
    setEntregando(p.id);
    setPremioError(null);
    try {
      const res = await entregarPremio(p.id, cliente.id, sucursalId);
      if (res.ok) setEntregados((l) => [...l, p]);
      else setPremioError(res.error ?? "No se pudo entregar el premio.");
    } catch {
      setPremioError("Necesitas conexión para entregar el premio.");
    }
    setEntregando(null);
  }

  async function aplicarCupon() {
    const codigo = cuponCodigo.trim();
    if (!codigo) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setCuponError("Necesitas conexión para validar el cupón.");
      return;
    }
    setCuponPending(true);
    setCuponError(null);
    const res = await validarCupon(codigo, total);
    setCuponPending(false);
    if (!res.ok) {
      setCupon(null);
      setCuponError(res.error);
      return;
    }
    setCupon({ cuponId: res.cuponId, codigo: res.codigo, descuento: res.descuento, subtotal: total });
    setCuponCodigo(res.codigo);
  }

  function quitarCupon() {
    setCupon(null);
    setCuponCodigo("");
    setCuponError(null);
  }

  async function confirmar() {
    setSubmitting(true);
    setError(null);
    setPuntosGanados(puntosNetos);
    const payload: VentaInput = {
      clienteId: cliente.id,
      barberoId: barbero || null,
      metodo,
      canjear: canjear && hayServicioLealtadEnCarrito && canjeAbiertoAhora,
      items,
      cuponId: cuponVigente?.cuponId ?? null,
      premioId,
      clientId: crypto.randomUUID(),
      sucursalId,
      creadoEn: new Date().toISOString(),
    };

    // Offline-first: sin red, encolar y sincronizar al reconectar.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueVenta(payload);
      setSubmitting(false);
      setPendiente(true);
      setDone(totalFinal);
      return;
    }

    let res: Awaited<ReturnType<typeof recordVenta>>;
    try {
      res = await recordVenta(payload);
    } catch {
      // La action lanzó (red caída a medio camino). Se encola con el mismo
      // clientId: si el server alcanzó a guardarla, el reintento devuelve la
      // misma venta en vez de duplicarla (record_venta 0034).
      setSubmitting(false);
      enqueueVenta(payload);
      setPendiente(true);
      setDone(totalFinal);
      return;
    }
    setSubmitting(false);
    if (!res.ok) {
      // Falla de red tras el intento: guardar local en vez de perder la venta.
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        enqueueVenta(payload);
        setPendiente(true);
        setDone(totalFinal);
        return;
      }
      setError(res.error);
      return;
    }
    setDone(res.total);
  }

  // ── Pantalla de éxito ─────────────────────────────────────────
  if (done !== null) {
    return (
      <div className="animate-fade-up flex flex-col items-center pt-10 text-center">
        <div className={`mb-5 flex size-20 items-center justify-center rounded-full ${pendiente ? "bg-warning/15 text-warning" : "bg-success-dim text-success"}`}>
          <IconCheck size={44} />
        </div>
        <h1 className="font-display text-[28px] font-bold text-ink">
          {pendiente ? "Venta guardada" : "Venta registrada"}
        </h1>
        <p className={`mt-1 text-lg font-semibold ${pendiente ? "text-warning" : "text-accent"}`}>{fmtQ(done)}</p>
        <p className="mt-2 max-w-[280px] text-sm text-muted">
          {pendiente
            ? "Sin conexión: se sincronizará automáticamente al recuperar la red."
            : puntosGanados > 0
              ? `${cliente.nombre} suma ${puntosGanados} sello${puntosGanados > 1 ? "s" : ""}. El progreso ya se refleja en su app.`
              : `${cliente.nombre} no suma sellos con esta venta.`}
        </p>
        <div className="mt-7 flex w-full max-w-[320px] flex-col gap-3">
          <button
            onClick={() => router.push("/admin")}
            className="min-h-[52px] rounded-full bg-accent font-semibold text-accent-ink"
          >
            Nueva venta
          </button>
          <button
            onClick={() => router.push(`/admin/clientes/${cliente.id}`)}
            className="min-h-11 text-sm text-muted hover:text-ink"
          >
            Ver ficha del cliente
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[720px]">
      {/* Ficha del cliente */}
      <div className={`${TIER_SURFACE[loyalty.tier]} rounded-2xl border border-white/15 p-4`} style={{ boxShadow: "0 8px 30px var(--tier-glow)" }}>
        <div className="flex items-start justify-between" style={{ color: "var(--tier-ink)" }}>
          <div>
            <h1 className="font-display text-[22px] font-extrabold leading-none">{cliente.nombre}</h1>
            <p className="mt-1 text-[13px] opacity-90">
              {memberId(cliente.numero)} · {TIER_LABEL[loyalty.tier]} · Últ. {fmtDiaMes(loyaltyRaw.ultima_visita)}
            </p>
          </div>
          <span className="rounded-full bg-black/25 px-2.5 py-1 text-[13px] font-semibold text-white">
            {loyalty.cortesCiclo}/{loyalty.objetivo}
          </span>
        </div>
        {loyalty.recompensaDisponible && (
          <div className="mt-3 rounded-lg bg-success px-3 py-2 text-sm font-semibold text-[var(--success-ink)]">
            ★ Recompensa disponible — corte gratis
          </div>
        )}
      </div>

      {puedeCanjear && (
        <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-xl border border-success/40 bg-success-dim p-3.5">
          <input type="checkbox" checked={canjear} onChange={(e) => { setCanjear(e.target.checked); if (e.target.checked) elegirPremio(null); }} className="size-5 accent-[var(--success)]" />
          <span className="text-sm text-ink">
            Canjear corte gratis en esta venta
            {canjear && !hayServicioLealtadEnCarrito && <span className="block text-xs text-warning">Agrega un corte para aplicarlo.</span>}
          </span>
        </label>
      )}

      {/* Ganó la recompensa pero está fuera de la ventana de canje: la venta
          se registra normal y suma su sello; el corte gratis queda pendiente. */}
      {loyalty.recompensaDisponible && !canjeAbiertoAhora && (
        <p className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-sm text-warning">
          El canje del corte gratis está disponible {CANJE_HORARIO}. Esta venta se registra normal y suma su sello.
        </p>
      )}

      {listaPremios.length > 0 && (
        <section className="mt-3 rounded-xl border border-accent/40 bg-accent-dim px-3.5 py-1">
          <h2 className="pt-2.5 font-display text-lg font-bold text-ink">Premios de la ruleta</h2>
          <ul className="divide-y divide-line">
            {listaPremios.map((p) => {
              const usando = premioId === p.id;
              const entregado = entregados.some((e) => e.id === p.id);
              const aviso = p.falta_compra && !entregado
                ? "Pide una compra pagada anterior. Registra primero una venta."
                : !usando
                ? null
                : premioFueraHorario
                  ? `Solo se canjea ${CANJE_HORARIO}.`
                  : premioConBarba
                    ? "No aplica si la venta lleva barba. Quítala para usar el premio."
                    : !cortePremio
                      ? "Agrega un corte de cabello para aplicarlo."
                      : null;
              return (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{p.nombre}</p>
                    <p className="text-[13px] text-muted">
                      {p.tipo === "descuento_corte" ? "Solo corte de cabello, sin barba · " : ""}{fmtCanje(p.canje_desde, p.vence_en)}
                    </p>
                    {aviso && <p className="text-[13px] text-warning">{aviso}</p>}
                  </div>
                  {p.tipo === "regalo" ? (
                    <button
                      type="button"
                      onClick={() => entregar(p)}
                      disabled={entregado || entregando !== null || p.falta_compra}
                      className="min-h-11 shrink-0 rounded-full border border-accent px-4 text-sm font-semibold text-accent disabled:border-line disabled:text-muted"
                    >
                      {entregado ? "Entregado" : entregando === p.id ? "…" : "Entregar"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={usando}
                      onClick={() => elegirPremio(usando ? null : p.id)}
                      disabled={p.disponible === false || p.falta_compra}
                      className={`min-h-11 shrink-0 rounded-full border border-accent px-4 text-sm font-semibold disabled:border-line disabled:text-muted ${usando ? "bg-accent text-accent-ink" : "text-accent"}`}
                    >
                      {p.disponible === false ? "Aún no" : usando ? "Quitar" : "Usar"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {premioError && <p role="alert" className="pb-2.5 text-sm text-danger">{premioError}</p>}
        </section>
      )}

      {/* Servicios */}
      <h2 className="mb-2.5 mt-6 font-display text-lg font-bold text-ink">Servicios</h2>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {servicios.map((s) => {
          const q = serv[s.id] ?? 0;
          return (
            <CatItem key={s.id} nombre={s.nombre} precio={Number(s.precio)} imagen={s.imagen_url} qty={q}
              onAdd={() => inc(serv, setServ, s.id, 1)} onSub={() => inc(serv, setServ, s.id, -1)} />
          );
        })}
      </div>

      {/* Productos: solo si hay; sin datos la sección quedaba como un hueco vacío. */}
      {productos.length > 0 && (
        <>
          <h2 className="mb-2.5 mt-6 font-display text-lg font-bold text-ink">Productos</h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {productos.map((p) => {
              const q = prod[p.id] ?? 0;
              return (
                <CatItem key={p.id} nombre={p.nombre} precio={Number(p.precio)} imagen={p.imagen_url} qty={q}
                  stock={p.controla_stock ? p.stock : null} stockMin={p.stock_min}
                  onAdd={() => addProducto(p)} onSub={() => subProducto(p)} />
              );
            })}
          </div>
        </>
      )}

      {/* Barbero + método */}
      <h2 className="mb-2.5 mt-6 font-display text-lg font-bold text-ink">Detalles</h2>
      <div className="flex flex-wrap gap-2">
        {barberos.map((b) => (
          <Chip key={b.id} active={barbero === b.id} onClick={() => setBarbero(b.id)}>{b.nombre}</Chip>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {(["efectivo", "tarjeta", "transferencia"] as MetodoPago[]).map((m) => (
          <Chip key={m} active={metodo === m} onClick={() => setMetodo(m)}>
            {m[0].toUpperCase() + m.slice(1)}
          </Chip>
        ))}
      </div>

      {/* Cupón de descuento */}
      <h2 className="mb-2.5 mt-6 font-display text-lg font-bold text-ink">Cupón</h2>
      {premio ? (
        <p className="text-sm text-muted">No se combina con el premio de la ruleta.</p>
      ) : cuponVigente ? (
        <div className="flex items-center gap-3 rounded-xl border border-success/40 bg-success-dim p-3.5">
          <div className="min-w-0 flex-1">
            <p className="font-mono text-sm font-bold tracking-wide text-ink">{cuponVigente.codigo}</p>
            <p className="text-[13px] font-medium text-success">−{fmtQ(cuponVigente.descuento)} aplicado</p>
          </div>
          <button onClick={quitarCupon} className="min-h-9 rounded-full border border-line px-3 text-[13px] text-muted hover:text-ink">
            Quitar
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            value={cuponCodigo}
            onChange={(e) => { setCuponCodigo(e.target.value.toUpperCase()); setCuponError(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); aplicarCupon(); } }}
            placeholder="Código del cupón"
            aria-label="Código del cupón"
            autoCapitalize="characters"
            className="min-h-[46px] flex-1 rounded-lg border border-line bg-elevated px-3.5 font-mono text-base tracking-wide text-ink outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-muted focus:border-accent"
          />
          <button
            onClick={aplicarCupon}
            disabled={cuponPending || !cuponCodigo.trim() || items.length === 0}
            className="min-h-[46px] shrink-0 rounded-lg border border-accent px-4 text-sm font-semibold text-accent disabled:opacity-40"
          >
            {cuponPending ? "…" : "Aplicar"}
          </button>
        </div>
      )}
      {cuponError && <p role="alert" className="mt-2 text-sm text-danger">{cuponError}</p>}

      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}

      {/* Barra de acción anclada al borde inferior (el bottom-nav se oculta en venta).
          En móvil va fixed edge-to-edge; en desktop fluye sticky dentro del contenido. */}
      <div className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-line bg-elevated/95 px-5 pb-[calc(env(safe-area-inset-bottom)+14px)] pt-3.5 shadow-[0_-8px_24px_rgba(0,0,0,0.35)] backdrop-blur-md lg:sticky lg:inset-x-auto lg:mt-8 lg:bg-elevated lg:shadow-none">
        <div className="mx-auto flex max-w-[640px] items-center gap-4">
          <div>
            {descuento > 0 && (
              <p className="text-[13px] font-medium tabular-nums text-success">
                −{fmtQ(descuento)} <span className="text-muted">({fmtQ(total)})</span>
              </p>
            )}
            <p className="text-[13px] font-medium text-muted">Total</p>
            <p className="font-display text-2xl font-bold tabular-nums text-ink">{fmtQ(totalFinal)}</p>
            {puntosNetos > 0 && (
              <p className="text-[13px] font-semibold tabular-nums text-accent">
                +{puntosNetos} sello{puntosNetos > 1 ? "s" : ""}
              </p>
            )}
          </div>
          <button
            onClick={confirmar}
            disabled={submitting || items.length === 0 || (premio !== null && (!cortePremio || premioFueraHorario))}
            className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-accent text-base font-semibold text-accent-ink shadow-[0_0_28px_var(--accent-glow)] transition-transform active:scale-[0.98] disabled:opacity-40"
          >
            {submitting && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
            Confirmar venta
          </button>
        </div>
      </div>
      {sinStock && (
        <ConfirmDialog
          title="Sin stock suficiente"
          message={`Quedan ${Math.max(0, sinStock.stock)} de ${sinStock.nombre}. Al vender igual, el stock queda en negativo (faltante por reponer).`}
          confirmLabel="Vender igual"
          onConfirm={confirmarSinStock}
          onCancel={() => setSinStock(null)}
        />
      )}
    </div>
  );
}

function CatItem({ nombre, precio, imagen, qty, stock, stockMin = 0, onAdd, onSub }: { nombre: string; precio: number; imagen: string | null; qty: number; stock?: number | null; stockMin?: number; onAdd: () => void; onSub: () => void }) {
  const active = qty > 0;
  // Solo productos con control de stock reciben `stock` (número, puede ser ≤0).
  const stockLabel =
    stock == null ? null
    : stock <= 0 ? { txt: "Agotado", cls: "text-danger" }
    : stock <= stockMin ? { txt: `${stock} en stock`, cls: "text-warning" }
    : { txt: `${stock} en stock`, cls: "text-muted" };
  return (
    <div className={`rounded-xl border p-3 transition-colors ${active ? "border-accent/50 bg-accent-dim" : "border-line bg-elevated"}`}>
      <button type="button" onClick={onAdd} className="flex w-full items-center gap-2.5 text-left">
        <Thumb src={imagen} nombre={nombre} size={36} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{nombre}</span>
          <span className="block text-[13px] text-muted">
            {fmtQ(precio)}
            {stockLabel && <span className={`ml-1.5 ${stockLabel.cls}`}>· {stockLabel.txt}</span>}
          </span>
        </span>
      </button>
      {active && (
        <div className="mt-2 flex items-center justify-between">
          <button onClick={onSub} aria-label={`Quitar ${nombre}`} className="flex size-11 items-center justify-center rounded-md border border-line text-lg text-ink active:bg-surface">−</button>
          <span className="text-sm font-semibold text-ink">{qty}</span>
          <button onClick={onAdd} aria-label={`Agregar ${nombre}`} className="flex size-11 items-center justify-center rounded-md border border-line text-lg text-ink active:bg-surface">+</button>
        </div>
      )}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors ${active ? "border-accent bg-accent text-accent-ink" : "border-line bg-elevated text-muted hover:text-ink"}`}
    >
      {children}
    </button>
  );
}
