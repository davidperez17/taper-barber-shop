"use client";

import { useRef, useState } from "react";
import { fmtCanje, GAJOS, PREMIOS, probEnPalabras, type Premio, type PremioGuardado, type PremioProb, type ResultadoGiro } from "@/lib/ruleta";
import { PremioGanado } from "./PremioGanado";
import { ICONOS_PREMIO, Ruleta } from "./Ruleta";

const SONIDOS = {
  tic: "/sonidos/ruleta/tic.mp3",
  premio: "/sonidos/ruleta/premio.mp3",
  mayor: "/sonidos/ruleta/mayor.mp3",
};

const porId = (id: string) => PREMIOS.find((p) => p.id === id);

interface Props {
  giros: number;
  yaGiro: boolean;
  probabilidades: PremioProb[];
  ganados: PremioGuardado[];
  /** Hace el sorteo (en la app: el servidor). */
  girar: () => Promise<ResultadoGiro>;
  /** La rueda ya se detuvo: se puede refrescar la lista sin arruinar la sorpresa. */
  onResultado: () => void;
  /** Se cerró el vale. Si viene, no se muestra "Mis premios". */
  onPremioCerrado?: () => void;
}

/** Pantalla completa de la ruleta: rueda, premios guardados y probabilidades. */
export function RuletaPantalla({ giros, yaGiro, probabilidades, ganados, girar, onResultado, onPremioCerrado }: Props) {
  const [oculto, setOculto] = useState<string | null>(null);
  // Ref y no estado: Ruleta llama a `mostrar` con el cierre del render en que se tocó el botón.
  const enJuego = useRef<ResultadoGiro | null>(null);
  const [abierto, setAbierto] = useState<{ premio: Premio; vigencia: string } | null>(null);

  async function pedirGiro(): Promise<Premio> {
    const r = await girar();
    const premio = porId(r.premioId);
    if (!premio) throw new Error(`Premio desconocido: ${r.premioId}`);
    enJuego.current = r;
    setOculto(r.id);
    return premio;
  }

  function mostrar(premio: Premio) {
    if (enJuego.current) setAbierto({ premio, vigencia: fmtCanje(enJuego.current.canjeDesde, enJuego.current.venceEn) });
    enJuego.current = null;
    setOculto(null);
    onResultado();
  }

  // Si la página se refresca con la rueda girando, el premio aún no se muestra.
  const visibles = ganados.filter((g) => g.id !== oculto);

  return (
    <>
      <h1 className="text-center font-display text-[34px] font-extrabold leading-none text-ink">Gira y gana en Taper</h1>
      <p className="mx-auto mb-6 mt-2.5 max-w-[300px] text-center text-[15px] leading-snug text-muted">
        Tienes un solo giro. Canjea tu premio en la barbería.
      </p>

      <Ruleta gajos={GAJOS} giros={giros} yaGiro={yaGiro} sonidos={SONIDOS} onGirar={pedirGiro} onResultado={mostrar} />

      {!onPremioCerrado && <section className="mt-7">
        <h2 className="font-display text-[22px] font-bold text-ink">Mis premios</h2>
        {visibles.length === 0 ? (
          <p className="mt-1.5 text-sm text-muted">Aquí guardas lo que ganes hasta que lo canjees.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {visibles.map((g) => (
              <li key={g.id} className="flex items-center gap-3.5 py-3.5">
                <svg viewBox="0 0 24 24" aria-hidden className="size-7 shrink-0 text-accent" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  <path d={ICONOS_PREMIO[porId(g.premio_id)?.icono ?? "descuento"]} />
                </svg>
                <div>
                  <p className="font-semibold text-ink">{g.nombre}</p>
                  <p className="text-[13px] text-muted">
                    {fmtCanje(g.canje_desde, g.vence_en)}
                    {g.sucursal && ` · ${g.sucursal}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>}

      <details className="mt-6 border-t border-line pt-4 text-sm text-muted">
        <summary className="cursor-pointer py-1 font-medium text-ink">Qué tan probable es cada premio</summary>
        <ul className="mt-2 space-y-1.5">
          {[...probabilidades].sort((a, b) => b.prob - a.prob).map((p) => (
            <li key={p.id} className="flex justify-between">
              <span>{p.nombre}</span>
              <span>{probEnPalabras(Number(p.prob))}</span>
            </li>
          ))}
        </ul>
      </details>

      {abierto && <PremioGanado premio={abierto.premio} vigencia={abierto.vigencia} onClose={() => { setAbierto(null); onPremioCerrado?.(); }} />}
    </>
  );
}
