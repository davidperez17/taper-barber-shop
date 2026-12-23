"use client";

import { useState, useTransition } from "react";
import { generarCodigoRegistro } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";

/** Recepción: código para que el cliente cree su cuenta en su propio teléfono. */
export function CodigoRegistro() {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, start] = useTransition();

  const generar = () => {
    setError(null);
    start(async () => {
      try {
        const r = await generarCodigoRegistro();
        setCodigo(r.ok ? r.codigo : null);
        if (!r.ok) setError(r.error);
      } catch {
        setCodigo(null);
        setError("Necesitas conexión para generar el código.");
      }
    });
  };

  return (
    <section className="mb-8 rounded-xl border border-line bg-elevated p-4">
      <h2 className="font-display text-lg font-bold text-ink">Que se registre en su teléfono</h2>
      <p className="mb-4 mt-1 text-sm text-muted">Un código por persona. Antes de darlo, llama a su número para confirmar que es suyo.</p>
      {codigo && (
        <div role="status" className="mb-4">
          <p className="font-display text-4xl font-extrabold tracking-[0.2em] tabular-nums text-accent">{codigo}</p>
          <p className="mt-1 text-[13px] text-muted">Sirve para una sola cuenta. Vence en 30 min.</p>
        </div>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-danger">{error}</p>}
      <Button type="button" variant="secondary" onClick={generar} loading={pendiente}>
        {codigo ? "Generar otro código" : "Generar código"}
      </Button>
    </section>
  );
}
