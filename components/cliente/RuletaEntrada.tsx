"use client";

import { useCallback, useEffect, useState } from "react";
import { useModalA11y } from "@/components/admin/useModalA11y";
import type { RuletaEstado } from "@/lib/ruleta";
import { RuletaCliente, type AccionGirar } from "./RuletaCliente";

const VISTA_KEY = "taper_ruleta_entrada";

/**
 * La ruleta a pantalla completa al abrir la app, para quien aún tiene su giro.
 * Una vez por apertura (sessionStorage): si la cierra sin girar, vuelve la
 * próxima vez. Espera a que se cierre cualquier otra celebración.
 */
export function RuletaEntrada({ estado, accion }: { estado: RuletaEstado; accion?: AccionGirar }) {
  const [abierta, setAbierta] = useState(false);
  const tieneGiro = estado.giros > 0;

  useEffect(() => {
    if (!tieneGiro) return;
    try {
      if (sessionStorage.getItem(VISTA_KEY)) return;
    } catch {
      // Storage bloqueado: se muestra igual.
    }
    // Después de las celebraciones de la tarjeta (abren a los 250 ms).
    const t = setInterval(() => {
      if (document.querySelector('[aria-modal="true"]')) return;
      clearInterval(t);
      try {
        sessionStorage.setItem(VISTA_KEY, "1");
      } catch {}
      setAbierta(true);
    }, 450);
    return () => clearInterval(t);
  }, [tieneGiro]);

  const cerrar = useCallback(() => setAbierta(false), []);

  if (!abierta) return null;
  return <EntradaDialog estado={estado} accion={accion} onClose={cerrar} />;
}

function EntradaDialog({ estado, accion, onClose }: { estado: RuletaEstado; accion?: AccionGirar; onClose: () => void }) {
  // Desde que gira hasta que cierra su premio no se puede salir: perdería la sorpresa.
  const [ocupada, setOcupada] = useState(false);
  const ref = useModalA11y(() => {
    if (!ocupada) onClose();
  });
  // Foco en el diálogo y no en su primer botón: resaltaba la salida al abrir.
  useEffect(() => ref.current?.focus(), [ref]);

  return (
    // Solo opacidad: un transform aquí descuadraría el vale, que es `fixed`.
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Ruleta de premios"
      className="fixed inset-0 z-[var(--z-modal)] overflow-y-auto overflow-x-hidden bg-bg outline-none"
      style={{ animation: "taperFadeIn 260ms ease-out both" }}
    >
      <div className="mx-auto flex min-h-full w-full max-w-[440px] flex-col px-5 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-[calc(env(safe-area-inset-top)+12px)]">
        <button
          type="button"
          onClick={onClose}
          disabled={ocupada}
          className="mb-3 min-h-11 self-end px-2 text-[15px] font-medium text-muted transition-opacity hover:text-ink disabled:opacity-0"
        >
          Ver mi tarjeta
        </button>
        <RuletaCliente
          estado={estado}
          accion={accion}
          onOcupada={setOcupada}
          // En otro paso: así el vale devuelve el foco y el scroll antes de que se cierre esto.
          onPremioCerrado={() => setTimeout(onClose, 0)}
        />
      </div>
    </div>
  );
}
