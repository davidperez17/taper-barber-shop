"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { girarRuleta } from "@/app/(cliente)/actions";
import type { RuletaEstado, ResultadoGiro } from "@/lib/ruleta";
import { RuletaPantalla } from "./RuletaPantalla";

/** La ruleta conectada al servidor. */
export function RuletaCliente({ estado }: { estado: RuletaEstado }) {
  const router = useRouter();
  const [giros, setGiros] = useState(estado.giros);
  // Un refresh (p. ej. otra visita cobrada) trae un estado nuevo: manda ese.
  const [previo, setPrevio] = useState(estado);
  if (previo !== estado) {
    setPrevio(estado);
    setGiros(estado.giros);
  }

  async function girar(): Promise<ResultadoGiro> {
    const r = await girarRuleta();
    if (!r) throw new Error("Sin resultado");
    setGiros(r.giros);
    return r;
  }

  return (
    <RuletaPantalla
      giros={giros}
      yaGiro={giros < 1 && (estado.ya_giro === true || estado.giros > 0)}
      probabilidades={estado.premios}
      ganados={estado.ganados}
      girar={girar}
      onResultado={() => router.refresh()}
    />
  );
}
