"use client";

import { useEffect, useRef } from "react";
import type { NivelPremio } from "@/lib/ruleta";

const COLORES = ["#f5c800", "#f2efe6", "#ffffff", "#e08a0a"];

/** Un disparo de partículas. Posición en fracción de pantalla; ángulos en
 *  grados (0 = derecha, -90 = arriba); velocidad en altos de pantalla por s. */
interface Rafaga {
  /** ms desde que abre. */
  t: number;
  x: number;
  y: number;
  n: number;
  angulo: number;
  abanico: number;
  vel: number;
  /** Fuego artificial: chispas que se apagan en el aire. */
  chispa?: boolean;
}

const centro = (t: number, n: number, vel: number): Rafaga => ({ t, x: 0.5, y: 0.32, n, angulo: -90, abanico: 160, vel });
const lados = (t: number, n: number): Rafaga[] => [
  { t, x: 0, y: 0.85, n, angulo: -62, abanico: 34, vel: 1.45 },
  { t, x: 1, y: 0.85, n, angulo: -118, abanico: 34, vel: 1.45 },
];
const fuego = (t: number, x: number, y: number): Rafaga => ({ t, x, y, n: 34, angulo: 0, abanico: 360, vel: 0.42, chispa: true });

/** El festejo crece con el valor del premio. */
const RAFAGAS: Record<1 | 2 | 3, Rafaga[]> = {
  1: [centro(80, 36, 0.8)],
  2: [centro(80, 50, 0.95), ...lados(380, 32)],
  3: [
    centro(80, 90, 1.1),
    ...lados(350, 44),
    fuego(800, 0.22, 0.2),
    fuego(1150, 0.8, 0.16),
    fuego(1600, 0.5, 0.1),
    ...lados(1900, 38),
    fuego(2400, 0.18, 0.3),
    fuego(2750, 0.84, 0.28),
    centro(3200, 60, 1.05),
  ],
};

interface Particula {
  x: number;
  y: number;
  vx: number;
  vy: number;
  giro: number;
  vgiro: number;
  tam: number;
  color: string;
  tipo: "papel" | "icono" | "chispa";
  vida: number;
  dura: number;
}

/**
 * Confeti en canvas según el nivel del premio; una de cada cinco piezas es el
 * ícono de lo que se ganó. Decorativo y con final: al caer la última pieza deja
 * de dibujar. Con `prefers-reduced-motion` no aparece.
 */
export function Festejo({ nivel, icono }: { nivel: Exclude<NivelPremio, 0>; icono: string }) {
  const lienzo = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = lienzo.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const escala = Math.min(window.devicePixelRatio || 1, 2);
    const ancho = canvas.clientWidth;
    const alto = canvas.clientHeight;
    canvas.width = ancho * escala;
    canvas.height = alto * escala;
    g.scale(escala, escala);
    g.lineCap = "round";
    g.lineJoin = "round";

    const trazo = new Path2D(icono);
    const pendientes = [...RAFAGAS[nivel]].sort((a, b) => a.t - b.t);
    let vivas: Particula[] = [];

    const disparar = (r: Rafaga) => {
      for (let i = 0; i < r.n; i++) {
        const a = ((r.angulo + (Math.random() - 0.5) * r.abanico) * Math.PI) / 180;
        const v = r.vel * alto * (r.chispa ? 0.75 + Math.random() * 0.25 : 0.45 + Math.random() * 0.55);
        const esIcono = !r.chispa && i % 5 === 0;
        vivas.push({
          x: r.x * ancho,
          y: r.y * alto,
          vx: Math.cos(a) * v * (r.chispa ? 1 : 0.6),
          vy: Math.sin(a) * v,
          giro: Math.random() * 6.3,
          vgiro: (Math.random() - 0.5) * 11,
          tam: esIcono ? 20 + Math.random() * 10 : 6 + Math.random() * 6,
          color: COLORES[i % COLORES.length],
          tipo: r.chispa ? "chispa" : esIcono ? "icono" : "papel",
          vida: 0,
          dura: r.chispa ? 0.8 + Math.random() * 0.4 : 5,
        });
      }
    };

    const inicio = performance.now();
    let previo = inicio;
    let cuadro = 0;

    const dibujar = (ahora: number) => {
      const dt = Math.min((ahora - previo) / 1000, 0.034);
      previo = ahora;
      while (pendientes.length > 0 && ahora - inicio >= pendientes[0].t) disparar(pendientes.shift()!);

      g.clearRect(0, 0, ancho, alto);
      vivas = vivas.filter((p) => p.vida < p.dura && p.y < alto + 40);
      for (const p of vivas) {
        const chispa = p.tipo === "chispa";
        const freno = Math.exp(-(chispa ? 2.2 : 1.1) * dt);
        p.vida += dt;
        p.vx *= freno;
        p.vy = p.vy * freno + (chispa ? 0.25 : 0.95) * alto * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.giro += p.vgiro * dt;

        if (chispa) {
          g.globalAlpha = Math.max(0, 1 - p.vida / p.dura);
          g.strokeStyle = p.color;
          g.lineWidth = 2.5;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - p.vx * 0.05, p.y - p.vy * 0.05);
          g.stroke();
          g.globalAlpha = 1;
          continue;
        }
        g.save();
        g.translate(p.x, p.y);
        g.rotate(p.giro);
        if (p.tipo === "icono") {
          g.scale(p.tam / 24, p.tam / 24);
          g.translate(-12, -12);
          g.strokeStyle = p.color;
          g.lineWidth = 2;
          g.stroke(trazo);
        } else {
          // El papel gira también sobre su eje: se ve más angosto por momentos.
          g.scale(1, Math.cos(p.giro * 1.7));
          g.fillStyle = p.color;
          g.fillRect(-p.tam / 2, -p.tam * 0.8, p.tam, p.tam * 1.6);
        }
        g.restore();
      }
      if (vivas.length > 0 || pendientes.length > 0) cuadro = requestAnimationFrame(dibujar);
    };
    cuadro = requestAnimationFrame(dibujar);
    return () => cancelAnimationFrame(cuadro);
  }, [nivel, icono]);

  return <canvas ref={lienzo} aria-hidden className="pointer-events-none absolute inset-0 size-full" />;
}
