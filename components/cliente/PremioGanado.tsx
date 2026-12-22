"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useModalA11y } from "@/components/admin/useModalA11y";
import { CANJE_HORARIO } from "@/lib/horario";
import type { Premio } from "@/lib/ruleta";
import { Confetti, type ConfettiPiece } from "./Confetti";
import { ICONOS_PREMIO } from "./Ruleta";

const CONFETTI: ConfettiPiece[] = Array.from({ length: 24 }, (_, i) => ({
  l: (i * 37 + 5) % 100,
  col: ["#f5c800", "#ffffff", "#e08a0a"][i % 3],
  d: (i * 70) % 600,
  dur: 1500 + ((i * 130) % 600),
  w: 6 + (i % 4),
}));

/** Resultado cuando la ruleta se detiene: el vale, o la broma si no ganó. */
export function PremioGanado({ premio, vigencia, onClose }: { premio: Premio; vigencia: string; onClose: () => void }) {
  const ref = useModalA11y(onClose);
  const [lluvia, setLluvia] = useState(!!premio.mayor);

  useEffect(() => {
    const t = setTimeout(() => setLluvia(false), 2100);
    return () => clearTimeout(t);
  }, []);

  if (premio.sinPremio) {
    return (
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="premio-titulo"
        className="animate-fade-up fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-center overflow-y-auto px-7 py-8 text-center"
        style={{ background: "rgba(8,7,5,0.92)" }}
      >
        <svg viewBox="0 0 24 24" aria-hidden className="size-16 text-accent" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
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
      {lluvia && <Confetti pieces={CONFETTI} />}

      <div
        className="w-full max-w-[320px] text-accent-ink"
        style={{ animation: "taperPop 420ms var(--ease-spring) both" }}
      >
        <div className="rounded-t-2xl bg-accent px-6 pb-7 pt-8 text-center">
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
          {premio.soloCabello && <p className="mt-1 text-[13px]">Válido solo en corte de cabello.</p>}
          {premio.mayor && <p className="mt-1 text-[13px]">Horario: {CANJE_HORARIO}.</p>}
        </div>
      </div>

      <Button onClick={onClose} className="mt-7 max-w-[320px] shrink-0">
        Guardar en mis premios
      </Button>
    </div>
  );
}
