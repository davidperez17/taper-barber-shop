"use client";

import { useState } from "react";
import { RuletaEntrada } from "@/components/cliente/RuletaEntrada";
import { RuletaPantalla } from "@/components/cliente/RuletaPantalla";
import { PREMIOS, VIGENCIA_DIAS, type PremioGuardado, type ResultadoGiro } from "@/lib/ruleta";

function sortear() {
  let n = Math.random() * PREMIOS.reduce((s, p) => s + p.prob, 0);
  return PREMIOS.find((p) => (n -= p.prob) < 0) ?? PREMIOS[0];
}

/** La misma pantalla de la app con un sorteo simulado, para revisar el diseño. */
export function RuletaPrototipo() {
  const [giros, setGiros] = useState(1);
  const [forzado, setForzado] = useState("");
  const [entrada, setEntrada] = useState(0);
  const [ganados, setGanados] = useState<PremioGuardado[]>([]);

  async function girar(): Promise<ResultadoGiro> {
    const premio = PREMIOS.find((p) => p.id === forzado) ?? sortear();
    const id = crypto.randomUUID();
    const enEnero = premio.nivel >= 2; // 0050: corte gratis y 35%, del 6 al 31 de enero de 2027
    const canjeDesde = enEnero ? "2027-01-06T06:00:00Z" : null;
    const venceEn = enEnero ? "2027-02-01T05:59:59Z" : new Date(Date.now() + VIGENCIA_DIAS * 86_400_000).toISOString();
    setGiros((g) => g - 1);
    if (premio.nivel > 0) {
      setGanados((l) => [{ id, premio_id: premio.id, nombre: premio.nombre, canje_desde: canjeDesde, vence_en: venceEn, sucursal: null }, ...l]);
    }
    return { id, premioId: premio.id, canjeDesde, venceEn, giros: giros - 1 };
  }

  return (
    <main className="mx-auto w-full max-w-[440px] overflow-hidden px-5 pb-10 pt-10">
      <RuletaPantalla giros={giros} yaGiro={giros < 1} probabilidades={PREMIOS} ganados={ganados} girar={girar} onResultado={() => {}} />

      {/* Controles para revisar el prototipo: no van en la app */}
      <div className="mt-10 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line-strong p-4 text-sm text-muted">
        <label className="flex items-center gap-2">
          Solo prueba: cae en
          <select value={forzado} onChange={(e) => setForzado(e.target.value)} className="rounded-md bg-surface px-2 py-1.5 text-ink">
            <option value="">al azar</option>
            {PREMIOS.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
        </label>
        <button onClick={() => setGiros(1)} className="rounded-md bg-surface px-3 py-1.5 font-medium text-ink">
          Reiniciar giro
        </button>
        <button
          onClick={() => {
            sessionStorage.removeItem("taper_ruleta_entrada");
            setGiros(1);
            setEntrada((n) => n + 1);
          }}
          className="rounded-md bg-surface px-3 py-1.5 font-medium text-ink"
        >
          Simular entrada a la app
        </button>
      </div>
      {entrada > 0 && (
        <RuletaEntrada key={entrada} estado={{ giros, ya_giro: giros < 1, vigencia_dias: VIGENCIA_DIAS, premios: PREMIOS, ganados }} accion={girar} />
      )}
    </main>
  );
}
