"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Logo, ModeDisc } from "./Brand";
import GameFooter from "./GameFooter";
import { amplitudeEvents, initAmplitude, setAnalyticsArchive, setAnalyticsMode } from "@/lib/amplitude";
import {
  ARCHIVE_START,
  archiveDates,
  archivePath,
  formatLongDate,
  formatMonth,
  gameNumberForDate,
  loadDayStatuses,
  loadResults,
  parseModeParam,
  recordResult,
  type DayResult,
  type DayStatus,
} from "@/lib/archive";
import { fetchDailyStatsRange, fetchPlayerResults, type DayStats } from "@/lib/classic-daily-stats";
import { GAME_MODES, MODE_ORDER, type GameMode } from "@/lib/game-modes";
import { loadJson } from "@/lib/game-storage";
import { getMadridDateString, shiftDateString } from "@/lib/madrid-date";

const WEEKDAYS = ["L", "M", "X", "J", "V", "S", "D"];

const STATUS_CELL: Record<DayStatus, string> = {
  won: "bg-acierto",
  lost: "bg-polvo",
  playing: "bg-oro",
  none: "bg-white",
};

const LEGEND: { status: DayStatus; label: string }[] = [
  { status: "none", label: "Sin jugar" },
  { status: "won", label: "Acertada" },
  { status: "lost", label: "Fallada" },
  { status: "playing", label: "A medias" },
];

interface MonthKey {
  year: number;
  month: number;
}

const monthOf = (date: string): MonthKey => ({
  year: Number(date.slice(0, 4)),
  month: Number(date.slice(5, 7)),
});
const monthIndex = ({ year, month }: MonthKey) => year * 12 + (month - 1);
const monthFromIndex = (index: number): MonthKey => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });

/** Días del mes en una rejilla que empieza en lunes (null = hueco). */
function monthDays({ year, month }: MonthKey): (string | null)[] {
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: (string | null)[] = Array(firstWeekday).fill(null);
  for (let day = 1; day <= daysInMonth; day++) {
    days.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  return days;
}

/** Stats de todos los días del archivo, en tramos de 60 días (el máximo del RPC). */
async function fetchAllStats(mode: GameMode, from: string, to: string) {
  const all: Record<string, DayStats> = {};
  for (let start = from; start <= to; start = shiftDateString(start, 60)) {
    const end = shiftDateString(start, 59) < to ? shiftDateString(start, 59) : to;
    Object.assign(all, await fetchDailyStatsRange(mode, start, end));
  }
  return all;
}

function todayStatus(mode: GameMode, today: string): DayStatus {
  const state = loadJson<{ gameDate?: string; gameWon?: boolean; gameLost?: boolean; attempts?: unknown[] }>(
    GAME_MODES[mode].storageKey
  );
  if (!state || state.gameDate !== today) return "none";
  if (state.gameWon) return "won";
  if (state.gameLost) return "lost";
  return (state.attempts?.length ?? 0) > 0 ? "playing" : "none";
}

function resultLine(mode: GameMode, result: DayResult | undefined, status: DayStatus) {
  const max = GAME_MODES[mode].maxAttempts;
  if (status === "playing") return "La dejaste a medias";
  if (status === "none") return "Aún no la has jugado";
  if (!result) return status === "won" ? "Acertada" : "Fallada";
  if (!result.won) return `Fallada · X/${max}`;
  const time = mode === "classic" && result.time ? ` · ${result.time.toFixed(2)}s` : "";
  return `Acertada · ${mode === "classic" ? "intento" : "pista"} ${result.score}/${max}${time}`;
}

const pressable = "hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all";

export default function ArchiveCalendar() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const mode = parseModeParam(searchParams.get("modo"));
  const config = GAME_MODES[mode];

  const [today, setToday] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, DayStatus>>({});
  const [results, setResults] = useState<Record<string, DayResult>>({});
  const [stats, setStats] = useState<Record<string, DayStats>>({});
  const [statsLoaded, setStatsLoaded] = useState(false);
  const [todayState, setTodayState] = useState<DayStatus>("none");
  const [visibleMonth, setVisibleMonth] = useState<number | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const viewedRef = useRef<GameMode | null>(null);
  const touchStartX = useRef<number | null>(null);

  const dates = useMemo(() => (today ? archiveDates(mode, today) : []), [mode, today]);

  useEffect(() => {
    setAnalyticsMode(mode);
    setAnalyticsArchive(null);
    initAmplitude();
    const now = getMadridDateString();
    setToday(now);
    setOpenDay(null);
    // Se abre en el mes del último día jugable (ayer); el día 1 sería el mes anterior
    const yesterday = shiftDateString(now, -1);
    setVisibleMonth(monthIndex(monthOf(yesterday >= ARCHIVE_START[mode] ? yesterday : now)));

    const refresh = () => {
      setStatuses(loadDayStatuses(mode));
      setResults(loadResults(mode));
    };
    refresh();
    setTodayState(todayStatus(mode, now));

    let cancelled = false;
    setStatsLoaded(false);
    if (yesterday >= ARCHIVE_START[mode]) {
      void fetchAllStats(mode, ARCHIVE_START[mode], yesterday).then((data) => {
        if (cancelled) return;
        setStats(data);
        setStatsLoaded(true);
      });
    } else {
      setStatsLoaded(true);
    }

    // Partidas de días anteriores guardadas en Supabase (de antes de que existiera el archivo)
    void fetchPlayerResults(mode).then((server) => {
      if (cancelled) return;
      for (const [date, result] of Object.entries(server)) {
        if (date >= now) continue;
        recordResult(mode, date, {
          won: result.won,
          score: result.attempts,
          time: mode === "classic" && result.won ? result.elapsedSeconds : undefined,
          source: "server",
        });
      }
      refresh();
    });

    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (!today || viewedRef.current === mode) return;
    viewedRef.current = mode;
    const played = dates.filter((date) => statuses[date] === "won" || statuses[date] === "lost").length;
    amplitudeEvents.archiveCalendarViewed(mode, played, dates.length);
  }, [today, mode, dates, statuses]);

  // Escape cierra la ficha del día
  useEffect(() => {
    if (!openDay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenDay(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openDay]);

  if (!today || visibleMonth == null) {
    return (
      <div className="min-h-screen bg-papel flex items-center justify-center">
        <p className="font-black uppercase tracking-wide">Cargando…</p>
      </div>
    );
  }

  const firstMonth = monthIndex(monthOf(ARCHIVE_START[mode]));
  const lastMonth = monthIndex(monthOf(today));
  const canGoBack = visibleMonth > firstMonth;
  const canGoForward = visibleMonth < lastMonth;
  const goToMonth = (delta: number) => {
    setVisibleMonth((current) =>
      current == null ? current : Math.min(lastMonth, Math.max(firstMonth, current + delta))
    );
  };
  const shownMonth = monthFromIndex(visibleMonth);

  const playedCount = dates.filter((date) => statuses[date] === "won" || statuses[date] === "lost").length;
  const wonCount = dates.filter((date) => statuses[date] === "won").length;
  const unplayed = dates.filter((date) => statuses[date] !== "won" && statuses[date] !== "lost");

  const openDetail = (date: string) => {
    setOpenDay(date);
    amplitudeEvents.archiveDaySelected(mode, date, statuses[date] ?? "none");
  };

  const playRandom = () => {
    const pool = unplayed.length > 0 ? unplayed : dates;
    const date = pool[Math.floor(Math.random() * pool.length)];
    if (!date) return;
    amplitudeEvents.archiveCtaClicked("calendar", "random");
    router.push(archivePath(mode, date));
  };

  const openStatus: DayStatus = openDay ? statuses[openDay] ?? "none" : "none";
  const openStats = openDay ? stats[openDay] : undefined;
  const openResult = openDay ? results[openDay] : undefined;

  return (
    <div className="min-h-screen bg-papel flex items-start justify-center p-4">
      <div className="max-w-md w-full">
        <header className="mb-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <Link
              href="/"
              className="text-[1.6rem] min-[400px]:text-[2rem] text-black leading-none pt-1"
              aria-label="Songdle, ir a la canción de hoy"
            >
              <Logo />
            </Link>
            <Link
              href={config.path}
              onClick={() => amplitudeEvents.archiveCtaClicked("calendar_header", "today")}
              className={`border-3 border-black bg-white px-3 py-2 text-xs font-black uppercase tracking-wide ${pressable}`}
            >
              La de hoy
            </Link>
          </div>
          <h1 className="text-3xl font-black uppercase tracking-tight">Días anteriores</h1>
          <p className="mt-1 text-sm font-medium text-black/70">
            Elige un día y juega su canción. No cuenta para tu racha.
          </p>
        </header>

        <nav className="mb-4 flex flex-wrap gap-2" aria-label="Modo del archivo">
          {MODE_ORDER.map((item) => {
            const active = item === mode;
            return (
              <button
                key={item}
                type="button"
                onClick={() =>
                  router.replace(item === "classic" ? "/archivo" : `/archivo?modo=${item}`, { scroll: false })
                }
                aria-pressed={active}
                className={`font-display inline-flex items-center gap-1.5 border-3 border-black py-1 pl-1.5 pr-3 text-xs font-extrabold uppercase tracking-wide transition-all ${
                  active ? "bg-black text-white" : `bg-white ${pressable}`
                }`}
              >
                <ModeDisc
                  attempts={GAME_MODES[item].maxAttempts}
                  className={`h-4 w-4 flex-none ${active ? "rounded-full ring-2 ring-white" : ""}`}
                />
                {GAME_MODES[item].title}
              </button>
            );
          })}
        </nav>

        <main
          className="bg-white border-3 border-black shadow-hard-lg p-4"
          onTouchStart={(event) => {
            touchStartX.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const start = touchStartX.current;
            touchStartX.current = null;
            const end = event.changedTouches[0]?.clientX;
            if (start == null || end == null || Math.abs(end - start) < 60) return;
            goToMonth(end < start ? 1 : -1);
          }}
        >
          {/* Mes visible y flechas */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => goToMonth(-1)}
              disabled={!canGoBack}
              aria-label="Mes anterior"
              className={`h-10 w-10 flex items-center justify-center border-3 border-black text-xl font-black ${
                canGoBack ? `bg-white ${pressable}` : "border-black/20 text-black/20 cursor-not-allowed"
              }`}
            >
              ‹
            </button>
            <h2 className="text-lg font-black uppercase tracking-tight" aria-live="polite">
              {formatMonth(shownMonth.year, shownMonth.month)}
            </h2>
            <button
              type="button"
              onClick={() => goToMonth(1)}
              disabled={!canGoForward}
              aria-label="Mes siguiente"
              className={`h-10 w-10 flex items-center justify-center border-3 border-black text-xl font-black ${
                canGoForward ? `bg-white ${pressable}` : "border-black/20 text-black/20 cursor-not-allowed"
              }`}
            >
              ›
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {WEEKDAYS.map((day) => (
              <div key={day} className="pb-1 text-center text-[10px] font-black text-black/40">
                {day}
              </div>
            ))}
            {monthDays(shownMonth).map((date, index) => {
              if (!date) return <div key={`gap-${index}`} />;
              const dayNumber = Number(date.slice(8));

              if (date === today) {
                return (
                  <Link
                    key={date}
                    href={config.path}
                    onClick={() => amplitudeEvents.archiveCtaClicked("calendar_today", "today")}
                    className="aspect-square border-2 border-black bg-black text-white flex flex-col items-center justify-center"
                    title={todayState === "won" || todayState === "lost" ? "Ya la has jugado" : "La canción de hoy"}
                  >
                    <span className="text-base font-black leading-none">{dayNumber}</span>
                    <span className="mt-0.5 text-[8px] font-black uppercase">Hoy</span>
                  </Link>
                );
              }

              if (!dates.includes(date)) {
                return (
                  <div
                    key={date}
                    className="aspect-square flex items-center justify-center text-sm font-bold text-black/20"
                  >
                    {dayNumber}
                  </div>
                );
              }

              const status = statuses[date] ?? "none";
              const dayStats = stats[date];
              const rate = dayStats && dayStats.played > 0 ? dayStats.winRate : null;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => openDetail(date)}
                  aria-label={`${formatLongDate(date)}: ${resultLine(mode, results[date], status)}`}
                  className={`aspect-square border-2 border-black flex flex-col items-center justify-center active:translate-x-[1px] active:translate-y-[1px] hover:bg-opacity-80 transition-transform ${STATUS_CELL[status]}`}
                >
                  <span className="text-base font-black leading-none">{dayNumber}</span>
                  <span className="mt-1 text-[9px] font-bold leading-none text-black/60 min-h-[9px]">
                    {rate != null ? `${Math.round(rate)}%` : ""}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Leyenda */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            {LEGEND.map(({ status, label }) => (
              <span key={status} className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-black/60">
                <span className={`inline-block h-3 w-3 border-2 border-black ${STATUS_CELL[status]}`} />
                {label}
              </span>
            ))}
          </div>
          <p className="mt-1 text-center text-[10px] font-bold uppercase text-black/50">
            El % es la gente que la acertó ese día
          </p>

          {/* Resumen y azar */}
          <div className="mt-4 flex items-center justify-between gap-3 border-t-3 border-black pt-4">
            <p className="text-xs font-black uppercase">
              {playedCount} de {dates.length} jugados
              {playedCount > 0 && (
                <span className="block text-black/50">
                  {wonCount} {wonCount === 1 ? "acertado" : "acertados"}
                </span>
              )}
            </p>
            {dates.length > 0 && (
              <button
                type="button"
                onClick={playRandom}
                className={`border-3 border-black bg-oro px-3 py-2 text-xs font-black uppercase tracking-wide ${pressable}`}
              >
                🎲 Uno al azar
              </button>
            )}
          </div>

          {dates.length === 0 && (
            <p className="mt-4 text-center text-sm font-bold text-black/60">
              Todavía no hay días anteriores en este modo.
            </p>
          )}
        </main>

        <GameFooter />
      </div>

      {/* Ficha del día: hoja inferior en móvil, ventana centrada en escritorio */}
      {openDay && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-4"
          onClick={() => setOpenDay(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={formatLongDate(openDay)}
            className="w-full max-w-md bg-white border-3 border-black shadow-hard-lg p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-black/50">
                  {config.title} #{gameNumberForDate(openDay)}
                </p>
                <h3 className="text-xl font-black uppercase tracking-tight">{formatLongDate(openDay)}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpenDay(null)}
                aria-label="Cerrar"
                className="text-2xl font-black leading-none"
              >
                ✕
              </button>
            </div>

            <div className={`mb-3 border-2 border-black p-3 ${STATUS_CELL[openStatus]}`}>
              <p className="text-[10px] font-black uppercase text-black/60">Tu partida</p>
              <p className="text-sm font-black">{resultLine(mode, openResult, openStatus)}</p>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-2">
              <div className="border-2 border-black bg-papel p-3">
                <p className="text-[10px] font-black uppercase text-black/50">La acertó</p>
                <p className="text-2xl font-black">
                  {openStats && openStats.played > 0 && openStats.winRate != null
                    ? `${Math.round(openStats.winRate)}%`
                    : statsLoaded
                      ? "—"
                      : "…"}
                </p>
                <p className="text-[10px] font-bold uppercase text-black/50">
                  {openStats && openStats.played > 0 ? `${openStats.won} de ${openStats.played}` : "de la gente"}
                </p>
              </div>
              <div className="border-2 border-black bg-papel p-3">
                <p className="text-[10px] font-black uppercase text-black/50">
                  {mode === "classic" ? "Tiempo medio" : "Pista media"}
                </p>
                <p className="text-2xl font-black font-mono">
                  {mode === "classic"
                    ? openStats?.avgWinSeconds != null
                      ? `${openStats.avgWinSeconds.toFixed(1)}s`
                      : statsLoaded
                        ? "—"
                        : "…"
                    : openStats?.avgWinAttempts != null
                      ? openStats.avgWinAttempts.toFixed(1)
                      : statsLoaded
                        ? "—"
                        : "…"}
                </p>
                <p className="text-[10px] font-bold uppercase text-black/50">al acertar</p>
              </div>
            </div>

            <Link
              href={archivePath(mode, openDay)}
              onClick={() => amplitudeEvents.archiveCtaClicked("calendar", "day")}
              className={`block w-full py-4 text-center bg-black text-white border-3 border-black font-black uppercase tracking-wide ${pressable}`}
            >
              {openStatus === "won" || openStatus === "lost"
                ? openResult && openResult.source !== "archive"
                  ? "Jugar otra vez"
                  : "Ver resultado"
                : openStatus === "playing"
                  ? "Continuar"
                  : "Jugar este día"}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
