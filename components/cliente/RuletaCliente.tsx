"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { girarRuleta } from "@/app/(cliente)/actions";
import { PREMIOS, type RuletaEstado, type ResultadoGiro } from "@/lib/ruleta";
import { RuletaPantalla } from "./RuletaPantalla";

export type AccionGirar = () => Promise<ResultadoGiro | null>;

interface Props {
  estado: RuletaEstado;
  /** Solo el prototipo la cambia, para simular el sorteo. */
  accion?: AccionGirar;
  /** true al empezar a girar; false si falló. */
  onOcupada?: (ocupada: boolean) => void;
  /** Si viene, la ruleta está de entrada: sin la lista de premios guardados. */
  onPremioCerrado?: () => void;
}

/** La ruleta conectada al servidor. */
export function RuletaCliente({ estado, accion = girarRuleta, onOcupada, onPremioCerrado }: Props) {
  const router = useRouter();
  const [giros, setGiros] = useState(estado.giros);
  // Un refresh (p. ej. otra visita cobrada) trae un estado nuevo: manda ese.
  const [previo, setPrevio] = useState(estado);
  if (previo !== estado) {
    setPrevio(estado);
    setGiros(estado.giros);
  }

  async function girar(): Promise<ResultadoGiro> {
    onOcupada?.(true);
    try {
      const r = await accion();
      if (!r || !PREMIOS.some((p) => p.id === r.premioId)) throw new Error("Sin resultado");
      setGiros(r.giros);
      return r;
    } catch (e) {
      onOcupada?.(false);
      throw e;
    }
  }

  return (
    <RuletaPantalla
      giros={giros}
      yaGiro={giros < 1 && (estado.ya_giro === true || estado.giros > 0)}
      probabilidades={estado.premios}
      ganados={estado.ganados}
      girar={girar}
      onResultado={() => router.refresh()}
      onPremioCerrado={onPremioCerrado}
    />
  );
}
