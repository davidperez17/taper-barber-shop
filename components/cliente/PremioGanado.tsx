"use client";

import { Button } from "@/components/ui/Button";
import { useModalA11y } from "@/components/admin/useModalA11y";
import { CANJE_HORARIO } from "@/lib/horario";
import type { Premio } from "@/lib/ruleta";
import { Festejo } from "./Festejo";
import { ICONOS_PREMIO } from "./Ruleta";

/** Resultado cuando la ruleta se detiene: el vale, o la broma si no ganó. */
export function PremioGanado({ premio, vigencia, onClose }: { premio: Premio; vigencia: string; onClose: () => void }) {
  const ref = useModalA11y(onClose);

  if (premio.nivel === 0) {
    return (
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="premio-titulo"
        className="animate-fade-up fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-center overflow-y-auto px-7 py-8 text-center"
        style={{ background: "rgba(8,7,5,0.92)" }}
      >
        <svg viewBox="0 0 24 24" aria-hidden className="size-16 text-accent" style={{ animation: "taperNiModo 900ms ease-out both" }} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d={ICONOS_PREMIO[premio.icono]} />
        </svg>
        <h2 id="premio-titulo" className="mt-4 max-w-[300px] font-display text-[42px] font-extrabold leading-[0.95] text-ink">
          {premio.nombre}
        </h2>
        <p className="mt-3 max-w-[280px] text-[15px] leading-snug text-muted">
          Esta vez no salió premio. Te esperamos en la barbería.
        </p>
        <Button onClick={onClose} className="mt-7 max-w-[320px] shrink-0">
          Ni modo
        </Button>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="premio-titulo"
      className="animate-fade-up fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-center overflow-y-auto px-7 py-8"
      style={{ background: "rgba(8,7,5,0.92)" }}
    >
      {/* Más premio, más fiesta: rayos y destello desde el 35%; el corte gratis, con todo. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {premio.nivel >= 2 && <div className={`premio-rayos ${premio.nivel === 3 ? "premio-rayos-mayor" : ""}`} />}
        {premio.nivel >= 2 && <div className="premio-destello" />}
      </div>

      <div
        className="relative w-full max-w-[320px] text-accent-ink"
        style={{ animation: premio.nivel === 3 ? "taperPremioMayor 760ms var(--ease-spring) both" : "taperPop 420ms var(--ease-spring) both" }}
      >
        <div className={`${premio.nivel === 3 ? "premio-brillo " : ""}relative overflow-hidden rounded-t-2xl bg-accent px-6 pb-7 pt-8 text-center`}>
          <svg viewBox="0 0 24 24" aria-hidden className="mx-auto size-16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONOS_PREMIO[premio.icono]} />
          </svg>
          <p className="mt-4 text-[15px] font-semibold">Ganaste</p>
          <h2 id="premio-titulo" className="mt-1 font-display text-[42px] font-extrabold leading-[0.95]">
            {premio.nombre}
          </h2>
        </div>
        {/* Corte del vale: muescas laterales + línea perforada */}
        <div
          className="rounded-b-2xl px-6 pb-6 pt-7 text-center"
          style={{
            background:
              "radial-gradient(circle at 0 0, transparent 11px, #f2efe6 11.5px) left / 51% 100% no-repeat, radial-gradient(circle at 100% 0, transparent 11px, #f2efe6 11.5px) right / 51% 100% no-repeat",
          }}
        >
          <p className="text-[15px] font-medium leading-snug">Muestra tu QR de siempre en caja y pide tu premio.</p>
          <p className="mt-2 text-[14px] font-semibold">{vigencia}</p>
          {premio.soloCabello && <p className="mt-1 text-[13px]">Válido solo en corte de cabello, sin barba.</p>}
          {premio.nivel === 3 && <p className="mt-1 text-[13px]">Horario: {CANJE_HORARIO}.</p>}
        </div>
      </div>

      <Button onClick={onClose} className="relative mt-7 max-w-[320px] shrink-0">
        Guardar en mis premios
      </Button>

      {/* Al frente: en un celular el vale ocupa casi todo el ancho y lo taparía. */}
      <Festejo nivel={premio.nivel} icono={ICONOS_PREMIO[premio.icono]} />
    </div>
  );
}
