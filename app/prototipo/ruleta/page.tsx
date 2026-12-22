import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RuletaPrototipo } from "./RuletaPrototipo";

export const metadata: Metadata = { title: "Prototipo: ruleta", robots: { index: false } };

/** Prototipo visual: solo existe en desarrollo. No toca base de datos. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <RuletaPrototipo />;
}
