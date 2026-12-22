"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Isotipo } from "@/components/Isotipo";
import { Button } from "@/components/ui/Button";
import { ULTIMO_DIA, type NivelPremio, type Premio, type PremioIcono } from "@/lib/ruleta";
import {
  prepararSonidos,
  setSilenciado,
  silenciado,
  sonarPremio,
  sonarTic,
  suscribirSilencio,
  type SonidosRuleta,
} from "./sonidoRuleta";

const C = 200; // centro del viewBox 400×400
const R = 178; // radio de los gajos
const R_ARO = 197; // borde externo del aro de barbería
const FRANJAS = 40;
/** El giro va por fases: muy rápido, medio y un final lento para el suspenso.
 *  Con movimiento reducido gira igual, porque es la función de la pantalla,
 *  pero lento y sin rebote. */
const GIRO = { vueltas: 11, duracion: 7300 };
const GIRO_SUAVE = { vueltas: 2, duracion: 5000, frenado: "cubic-bezier(0.333, 0.667, 0.667, 1)" };
const RAPIDO = 3.6; // vueltas por segundo
const MEDIO = 1.5;
const SEGUNDOS = 7;

/** Vueltas por segundo en el segundo `t`. */
function velocidad(t: number): number {
  if (t < 1.5) return RAPIDO;
  if (t < 2.4) return RAPIDO + ((MEDIO - RAPIDO) * (t - 1.5)) / 0.9;
  if (t < 3.6) return MEDIO;
  return MEDIO * (1 - (t - 3.6) / (SEGUNDOS - 3.6)) ** 1.5;
}

/** Avance del giro (0 a 1) en puntos parejos de tiempo: la suma de `velocidad`. */
const AVANCE = (() => {
  const pasos = 100;
  const suma = [0];
  for (let i = 0; i < pasos; i++) suma.push(suma[i] + velocidad(((i + 0.5) / pasos) * SEGUNDOS));
  return suma.map((v) => v / suma[pasos]);
})();
const REBOTE = 0.04; // parte del tiempo en que toma impulso hacia atrás

/** Al detenerse: cuánto se ve la rueda antes del vale, y cómo reacciona. */
const PARADA: Record<NivelPremio, { pausa: number; vibra: number[]; brillo: number; crece: number; veces: number }> = {
  0: { pausa: 900, vibra: [], brillo: 0, crece: 1, veces: 1 },
  1: { pausa: 900, vibra: [40], brillo: 40, crece: 1.02, veces: 1 },
  2: { pausa: 1100, vibra: [50, 40, 90], brillo: 70, crece: 1.035, veces: 2 },
  3: { pausa: 1500, vibra: [60, 40, 60, 40, 220], brillo: 110, crece: 1.05, veces: 3 },
};

const HUESO = "#f2efe6";
const NEGRO = "#1c1c1c";

/** Punto en el círculo; 0° = arriba, sentido horario. Redondeado para que el
 *  SVG del servidor y el del navegador sean idénticos (hidratación). */
function punto(r: number, grados: number): string {
  const a = ((grados - 90) * Math.PI) / 180;
  return `${(C + r * Math.cos(a)).toFixed(2)},${(C + r * Math.sin(a)).toFixed(2)}`;
}

function gajo(r: number, desde: number, hasta: number): string {
  return `M${C},${C} L${punto(r, desde)} A${r},${r} 0 0 1 ${punto(r, hasta)} Z`;
}

/** Franja inclinada del aro, como poste de barbería. */
function franja(i: number): string {
  const paso = 360 / FRANJAS;
  const a = i * paso;
  const sesgo = paso * 0.9;
  return `M${punto(R, a)} L${punto(R_ARO, a + sesgo)} L${punto(R_ARO, a + sesgo + paso / 2)} L${punto(R, a + paso / 2)} Z`;
}

/** Trazos en una caja de 24×24. */
export const ICONOS_PREMIO: Record<PremioIcono, string> = {
  mascarilla: "M5 4.500c4.500-1.300 9.500-1.300 14 0V12c0 5-3.200 8.500-7 8.500S5 17 5 12z M8 10h2.500 M13.500 10H16 M9.500 15.500c1.600 1.200 3.400 1.200 5 0",
  peine: "M3 6h18v5H3z M5 11v7 M8 11v7 M11 11v7 M14 11v7 M17 11v7 M20 11v7",
  corte: "M8.300 8.100 20 18.500 M8.300 15.900 20 5.500 M6 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z M6 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  descuento: "M18.500 5.500l-13 13 M7.500 10a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z M16.500 19a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z",
  otra: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8.500 9.500h.01 M15.500 9.500h.01 M8.500 16c2-2 5-2 7 0",
};

const reducido = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Props {
  /** Gajos en orden horario; un premio puede ocupar varios. */
  gajos: Premio[];
  giros: number;
  /** Ya usó su único giro. */
  yaGiro: boolean;
  sonidos: SonidosRuleta;
  /** Pide el resultado (en la versión real: al servidor). La ruleta solo lo
   *  muestra; nunca elige el premio. */
  onGirar: () => Promise<Premio>;
  /** La rueda ya se detuvo en el premio. */
  onResultado: (premio: Premio) => void;
}

export function Ruleta({ gajos, giros, yaGiro, sonidos, onGirar, onResultado }: Props) {
  const rueda = useRef<HTMLDivElement>(null);
  const puntero = useRef<HTMLDivElement>(null);
  const disco = useRef<HTMLDivElement>(null);
  const angulo = useRef(0);
  const montada = useRef(true);
  // Candado síncrono: el estado `girando` llega tarde a un doble toque rápido.
  const ocupada = useRef(false);
  const [girando, setGirando] = useState(false);
  const [error, setError] = useState(false);
  const [ganador, setGanador] = useState<number | null>(null);

  const mudo = useSyncExternalStore(suscribirSilencio, silenciado, () => false);

  const paso = 360 / gajos.length;

  useEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
    };
  }, []);

  async function animar(indice: number) {
    const el = rueda.current;
    if (!el) return;
    const inicio = angulo.current;
    // Cae dentro del gajo, no siempre al centro, y nunca pegado a la línea.
    const desvio = (Math.random() - 0.5) * paso * 0.6;
    const destino = (((-indice * paso + desvio) % 360) + 360) % 360;
    const actual = ((inicio % 360) + 360) % 360;
    const suave = reducido();
    const { vueltas, duracion } = suave ? GIRO_SUAVE : GIRO;
    const final = inicio + vueltas * 360 + ((destino - actual + 360) % 360);
    angulo.current = final;

    const anim = el.animate(
      suave
        ? [{ transform: `rotate(${inicio}deg)`, easing: GIRO_SUAVE.frenado }, { transform: `rotate(${final}deg)` }]
        : [
            { transform: `rotate(${inicio}deg)`, easing: "ease-out" },
            ...AVANCE.map((a, i) => ({
              transform: `rotate(${inicio - 12 + (final - inicio + 12) * a}deg)`,
              offset: REBOTE + ((1 - REBOTE) * i) / (AVANCE.length - 1),
            })),
          ],
      { duration: duracion },
    );
    el.style.transform = `rotate(${final}deg)`;

    // El puntero da un golpecito cada vez que una línea pasa por debajo.
    let previo: number | null = null;
    const tic = () => {
      if (anim.playState !== "running") return;
      const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      const g = (Math.atan2(m.b, m.a) * 180) / Math.PI;
      const linea = Math.floor((g + 360 + paso / 2) / paso) % gajos.length;
      if (previo !== null && linea !== previo) {
        if (!suave) {
          puntero.current?.animate(
            [{ transform: "rotate(-13deg)" }, { transform: "rotate(0deg)" }],
            { duration: 170, easing: "ease-out" },
          );
          navigator.vibrate?.(6);
        }
        sonarTic(sonidos);
      }
      previo = linea;
      requestAnimationFrame(tic);
    };
    requestAnimationFrame(tic);

    await anim.finished.catch(() => {});
  }

  /** La rueda late (o niega con la cabeza, si no salió nada). */
  function reaccionar(nivel: NivelPremio) {
    if (reducido()) return;
    const { vibra, brillo, crece, veces } = PARADA[nivel];
    if (nivel === 0) {
      disco.current?.animate(
        [0, -7, 6, -4, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
        { duration: 520, easing: "ease-out" },
      );
      return;
    }
    navigator.vibrate?.(vibra);
    disco.current?.animate(
      [
        { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(245,200,0,0)" },
        { transform: `scale(${crece})`, boxShadow: `0 0 ${brillo}px ${brillo / 7}px rgba(245,200,0,0.6)`, offset: 0.35 },
        { transform: "scale(1)", boxShadow: "0 0 0 0 rgba(245,200,0,0)" },
      ],
      { duration: 480, iterations: veces, easing: "ease-in-out" },
    );
  }

  async function girar() {
    if (ocupada.current || giros < 1) return;
    ocupada.current = true;
    prepararSonidos(sonidos);
    setGirando(true);
    setGanador(null);
    setError(false);
    try {
      const premio = await onGirar();
      const posibles = gajos.flatMap((p, i) => (p.id === premio.id ? [i] : []));
      if (posibles.length === 0) throw new Error(`Premio sin gajo: ${premio.id}`);
      const indice = posibles[Math.floor(Math.random() * posibles.length)];
      await animar(indice);
      if (!montada.current) return;
      setGanador(indice);
      if (premio.nivel > 0) sonarPremio(sonidos, premio.nivel === 3);
      reaccionar(premio.nivel);
      // Un momento para ver dónde cayó antes de abrir el vale.
      await new Promise((r) => setTimeout(r, PARADA[premio.nivel].pausa));
      if (montada.current) onResultado(premio);
    } catch {
      if (montada.current) setError(true);
    } finally {
      ocupada.current = false;
      if (montada.current) setGirando(false);
    }
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-full max-w-[380px] pt-[52px]">
        <button
          type="button"
          aria-pressed={mudo}
          aria-label="Silenciar ruleta"
          onClick={() => setSilenciado(!mudo)}
          className="absolute right-0 top-0 z-10 flex size-11 items-center justify-center rounded-full text-muted hover:text-ink"
        >
          <svg viewBox="0 0 24 24" aria-hidden className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M4 9.5v5h3.5L12 18.500v-13L7.500 9.500z ${mudo ? "M16 9.500l5 5 M21 9.500l-5 5" : "M15.500 9a4.200 4.200 0 0 1 0 6 M18 6.500a7.800 7.800 0 0 1 0 11"}`} />
          </svg>
        </button>
        {/* Puntero: el rastrillo de la marca */}
        <div
          ref={puntero}
          aria-hidden
          className="absolute left-1/2 top-0 z-10 -ml-[21px] w-[42px] origin-top text-accent drop-shadow-[0_3px_5px_rgba(0,0,0,0.75)]"
        >
          <Isotipo className="block w-full" />
        </div>

        <div ref={disco} className="relative aspect-square w-full rounded-full shadow-[0_18px_50px_rgba(0,0,0,0.6)]">
          <div ref={rueda} className="size-full will-change-transform">
            <svg
              viewBox="0 0 400 400"
              className="block size-full"
              role="img"
              aria-label={`Ruleta de premios: ${[...new Set(gajos.map((p) => p.nombre))].join(", ")}`}
            >
              <circle cx={C} cy={C} r={R_ARO} fill={NEGRO} />
              {Array.from({ length: FRANJAS }, (_, i) => (
                <path key={i} d={franja(i)} fill={HUESO} />
              ))}
              <circle cx={C} cy={C} r={R_ARO} fill="none" stroke="var(--accent)" strokeWidth="3" />

              {gajos.map((p, i) => {
                const claro = i % 2 === 1;
                const mayor = p.nivel === 3;
                const fondo = mayor ? "var(--accent)" : claro ? HUESO : NEGRO;
                const tinta = mayor || claro ? "var(--accent-ink)" : "var(--ink)";
                const icono = mayor || claro ? "var(--accent-ink)" : "var(--accent)";
                return (
                  <g
                    key={i}
                    className="transition-opacity duration-300"
                    opacity={ganador !== null && ganador !== i ? 0.28 : 1}
                  >
                    <path d={gajo(R, (i - 0.5) * paso, (i + 0.5) * paso)} fill={fondo} />
                    <g transform={`rotate(${i * paso} ${C} ${C})`} textAnchor="middle" fill={tinta}>
                      <text x={C} y={67} className="font-display" fontSize={p.titulo.length > 7 ? 21 : 31} fontWeight="800">
                        {p.titulo}
                      </text>
                      <text x={C} y={85} fontSize="15" fontWeight="600">
                        {p.detalle}
                      </text>
                      <path
                        d={ICONOS_PREMIO[p.icono]}
                        transform="translate(186 95) scale(1.17)"
                        fill="none"
                        stroke={icono}
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  </g>
                );
              })}
              <circle cx={C} cy={C} r={R} fill="none" stroke="var(--accent)" strokeWidth="3" />
            </svg>
          </div>

          {/* Tapa central: no gira */}
          <div
            aria-hidden
            className="absolute left-1/2 top-1/2 flex size-[21%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[3px] border-accent bg-void text-accent shadow-[0_4px_16px_rgba(0,0,0,0.6)]"
          >
            <span className="font-display text-[34px] font-extrabold leading-none">{giros}</span>
          </div>
        </div>
      </div>

      <div className="mt-7 w-full max-w-[340px]">
        <Button onClick={girar} disabled={girando || giros < 1}>
          {girando ? "Girando…" : giros > 0 ? "Girar la ruleta" : yaGiro ? "Ya usaste tu giro" : "Aún no tienes giro"}
        </Button>
        <p role="status" className="mt-3 min-h-5 text-center text-[13px] text-muted">
          {error
            ? "No se pudo girar. Tu giro sigue disponible, intenta de nuevo."
            : girando
              ? "Suerte."
              : giros > 0
                ? `Tienes ${giros} ${giros === 1 ? "giro. Úsalo" : "giros. Úsalos"} hasta el ${ULTIMO_DIA}.`
                : yaGiro ? "Gracias por jugar." : `Tu giro llega con tu próxima visita pagada, hasta el ${ULTIMO_DIA}.`}
        </p>
      </div>
    </div>
  );
}
