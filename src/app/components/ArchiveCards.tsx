"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { amplitudeEvents } from "@/lib/amplitude";
import {
  archiveDates,
  archivePath,
  calendarPath,
  formatShortDate,
  isArchiveDate,
  loadDayStatuses,
} from "@/lib/archive";
import { GAME_MODES, type GameMode } from "@/lib/game-modes";
import { getMadridDateString, shiftDateString } from "@/lib/madrid-date";

const primaryButton =
  "block w-full py-3 text-center bg-black text-white border-3 border-black font-black uppercase tracking-wide hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all text-sm";
const secondaryButton =
  "block w-full py-3 text-center bg-white border-3 border-black font-black uppercase tracking-wide hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all text-sm";

/** Días del archivo sin terminar, del más reciente al más antiguo (sin `except`). */
function useUnplayedDates(mode: GameMode, except?: string) {
  const [dates, setDates] = useState<string[] | null>(null);
  useEffect(() => {
    const statuses = loadDayStatuses(mode);
    setDates(
      archiveDates(mode).filter(
        (date) => date !== except && statuses[date] !== "won" && statuses[date] !== "lost"
      )
    );
  }, [mode, except]);
  return dates;
}

/** Al terminar la partida de hoy: invita a jugar días anteriores. */
export function ArchivePromo({ mode }: { mode: GameMode }) {
  const unplayed = useUnplayedDates(mode);
  if (!unplayed || unplayed.length === 0) return null;

  const yesterday = shiftDateString(getMadridDateString(), -1);
  const next = unplayed[0];
  const label = next === yesterday ? "Jugar la de ayer" : `Jugar la del ${formatShortDate(next)}`;

  return (
    <div className="border-3 border-black bg-oro p-4 mb-6">
      <p className="text-sm font-black uppercase tracking-wide">¿Te quedas con ganas?</p>
      <p className="text-xs font-bold text-black/70 mb-3">
        {unplayed.length === 1
          ? "Te queda 1 día anterior por jugar."
          : `Te quedan ${unplayed.length} días anteriores por jugar.`}{" "}
        No cuentan para tu racha.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Link
          href={archivePath(mode, next)}
          onClick={() => amplitudeEvents.archiveCtaClicked("daily_end", "day")}
          className={primaryButton}
        >
          {label}
        </Link>
        <Link
          href={calendarPath(mode)}
          onClick={() => amplitudeEvents.archiveCtaClicked("daily_end", "calendar")}
          className={secondaryButton}
        >
          Ver calendario
        </Link>
      </div>
    </div>
  );
}

/** Al terminar una partida del archivo: siguiente día, calendario y la de hoy. */
export function ArchiveEndCard({ mode, date }: { mode: GameMode; date: string }) {
  const unplayed = useUnplayedDates(mode, date);
  const next = unplayed?.[0];

  return (
    <div className="border-3 border-black bg-papel p-4 mb-6">
      <p className="text-sm font-black uppercase tracking-wide mb-1">¿Otra?</p>
      <p className="text-xs font-bold text-black/60 mb-3">
        {unplayed == null
          ? " "
          : unplayed.length === 0
            ? "Has terminado todos los días del archivo de este modo."
            : unplayed.length === 1
              ? "Te queda 1 día por jugar en el archivo."
              : `Te quedan ${unplayed.length} días por jugar en el archivo.`}
      </p>
      <div className="space-y-2">
        {next && (
          <Link
            href={archivePath(mode, next)}
            onClick={() => amplitudeEvents.archiveCtaClicked("archive_end", "day")}
            className={primaryButton}
          >
            Siguiente: {formatShortDate(next)}
          </Link>
        )}
        <div className="grid gap-2 grid-cols-2">
          <Link
            href={calendarPath(mode)}
            onClick={() => amplitudeEvents.archiveCtaClicked("archive_end", "calendar")}
            className={secondaryButton}
          >
            Calendario
          </Link>
          <Link
            href={GAME_MODES[mode].path}
            onClick={() => amplitudeEvents.archiveCtaClicked("archive_end", "today")}
            className={secondaryButton}
          >
            La de hoy
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Fecha fuera del archivo (futura, de hoy o anterior a que hubiera datos). */
export function ArchiveUnavailable({ mode }: { mode: GameMode }) {
  return (
    <div className="min-h-screen bg-papel flex items-center justify-center p-4">
      <div className="max-w-md w-full border-3 border-black bg-white shadow-hard-lg p-6 text-center">
        <h1 className="text-2xl font-black uppercase tracking-tight mb-2">Ese día no está en el archivo</h1>
        <p className="text-sm font-medium text-black/70 mb-6">
          Puedes jugar cualquier día anterior a hoy desde que guardamos partidas. Los días que aún no
          han llegado, ni hablar 😉
        </p>
        <div className="space-y-2">
          <Link href={calendarPath(mode)} className={primaryButton}>
            Ver calendario
          </Link>
          <Link href={GAME_MODES[mode].path} className={secondaryButton}>
            Jugar la de hoy
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Comprueba en el cliente (con la fecha de Madrid del navegador) que el día está en el
 * archivo. Si es hoy, manda a la partida del día.
 */
export function ArchiveGate({
  mode,
  date,
  children,
}: {
  mode: GameMode;
  date: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<"pending" | "ok" | "invalid">("pending");

  useEffect(() => {
    const today = getMadridDateString();
    if (date === today) {
      router.replace(GAME_MODES[mode].path);
      return;
    }
    setState(isArchiveDate(mode, date, today) ? "ok" : "invalid");
  }, [mode, date, router]);

  if (state === "invalid") return <ArchiveUnavailable mode={mode} />;
  if (state === "pending") {
    return (
      <div className="min-h-screen bg-papel flex items-center justify-center">
        <p className="font-black uppercase tracking-wide">Cargando…</p>
      </div>
    );
  }
  return <>{children}</>;
}
