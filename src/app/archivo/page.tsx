import type { Metadata } from "next";
import { Suspense } from "react";
import ArchiveCalendar from "../components/ArchiveCalendar";

export const metadata: Metadata = {
  title: "Archivo: juega los días anteriores",
  description:
    "Juega las canciones de días anteriores de Songdle en Clásico, Tres pistas y Cinco pistas. Mira qué días acertó más gente y elige tu reto.",
  alternates: { canonical: "/archivo" },
};

export default function ArchivoPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-papel flex items-center justify-center">
          <p className="font-black uppercase tracking-wide">Cargando…</p>
        </div>
      }
    >
      <ArchiveCalendar />
    </Suspense>
  );
}
