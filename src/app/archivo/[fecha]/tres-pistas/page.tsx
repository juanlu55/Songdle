import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import CluesGame from "../../../components/CluesGame";
import { ArchiveGate } from "../../../components/ArchiveCards";
import { formatLongDate, gameNumberForDate } from "@/lib/archive";
import { isDateString } from "@/lib/madrid-date";

type Params = { params: Promise<{ fecha: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { fecha } = await params;
  if (!isDateString(fecha)) return {};
  return {
    title: `Tres pistas #${gameNumberForDate(fecha)} · ${formatLongDate(fecha)}`,
    description: `Juega Tres pistas del ${formatLongDate(fecha)} en el archivo de Songdle.`,
    robots: { index: false, follow: true },
  };
}

export default async function ArchiveTresPage({ params }: Params) {
  const { fecha } = await params;
  if (!isDateString(fecha)) notFound();
  return (
    <ArchiveGate mode="tres" date={fecha}>
      <Suspense fallback={null}>
        <CluesGame mode="tres" archiveDate={fecha} />
      </Suspense>
    </ArchiveGate>
  );
}
