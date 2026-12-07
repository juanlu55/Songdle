import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ClassicGame from "../../components/ClassicGame";
import { ArchiveGate } from "../../components/ArchiveCards";
import { formatLongDate, gameNumberForDate } from "@/lib/archive";
import { isDateString } from "@/lib/madrid-date";

type Params = { params: Promise<{ fecha: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { fecha } = await params;
  if (!isDateString(fecha)) return {};
  return {
    title: `#${gameNumberForDate(fecha)} · ${formatLongDate(fecha)}`,
    description: `Juega la canción del ${formatLongDate(fecha)} en el archivo de Songdle.`,
    // Páginas casi iguales y con la respuesta al final: fuera del índice
    robots: { index: false, follow: true },
  };
}

export default async function ArchiveClassicPage({ params }: Params) {
  const { fecha } = await params;
  if (!isDateString(fecha)) notFound();
  return (
    <ArchiveGate mode="classic" date={fecha}>
      <ClassicGame archiveDate={fecha} />
    </ArchiveGate>
  );
}
