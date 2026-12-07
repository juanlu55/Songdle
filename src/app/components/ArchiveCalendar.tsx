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

const STATUS_MARK: Record<DayStatus, string> = {
  won: "✓",
  lost: "✗",
  playing: "•",
  none: "",
};

interface MonthBlock {
  year: number;
  month: number;
  /** null = hueco antes del día 1 */
  days: (string | null)[];
}

/** Meses desde el inicio del archivo hasta hoy, del más reciente al más antiguo. */
function buildMonths(start: string, today: string): MonthBlock[] {
  const months: MonthBlock[] = [];
  let [year, month] = today.split("-").map(Number);
  const [startYear, startMonth] = start.split("-").map(Number);
  while (year > startYear || (year === startYear && month >= startMonth)) {
    const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // lunes = 0
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const days: (string | null)[] = Array(firstWeekday).fill(null);
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
    }
    months.push({ year, month, days });
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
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
  if (status === "none" || !result) return status === "won" ? "Acertada" : status === "lost" ? "Fallada" : "No la has jugado";
  if (!result.won) return `Fallada · X/${max}`;
  const time = mode === "classic" && result.time ? ` · ${result.time.toFixed(2)}s` : "";
  return `Acertada · ${mode === "classic" ? "intento" : "pista"} ${result.score}/${max}${time}`;
}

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
  const [selected, setSelected] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const viewedRef = useRef<GameMode | null>(null);

  const dates = useMemo(() => (today ? archiveDates(mode, today) : []), [mode, today]);

  useEffect(() => {
    setAnalyticsMode(mode);
    setAnalyticsArchive(null);
    initAmplitude();
    const now = getMadridDateString();
    setToday(now);

    const refresh = () => {
      setStatuses(loadDayStatuses(mode));
      setResults(loadResults(mode));
    };
    refresh();
    setTodayState(todayStatus(mode, now));

    const local = loadDayStatuses(mode);
    const firstUnplayed = archiveDates(mode, now).find(
      (date) => local[date] !== "won" && local[date] !== "lost"
    );
    setSelected(firstUnplayed ?? archiveDates(mode, now)[0] ?? null);

    let cancelled = false;
    setStatsLoaded(false);
    const yesterday = shiftDateString(now, -1);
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

  if (!today) {
    return (
      <div className="min-h-screen bg-papel flex items-center justify-center">
        <p className="font-black uppercase tracking-wide">Cargando…</p>
      </div>
    );
  }

  const months = buildMonths(ARCHIVE_START[mode], today);
  const playedCount = dates.filter((date) => statuses[date] === "won" || statuses[date] === "lost").length;
  const wonCount = dates.filter((date) => statuses[date] === "won").length;
  const unplayed = dates.filter((date) => statuses[date] !== "won" && statuses[date] !== "lost");

  const selectDay = (date: string) => {
    setSelected(date);
    amplitudeEvents.archiveDaySelected(mode, date, statuses[date] ?? "none");
    requestAnimationFrame(() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  };

  const playRandom = () => {
    const pool = unplayed.length > 0 ? unplayed : dates;
    const date = pool[Math.floor(Math.random() * pool.length)];
    if (!date) return;
    amplitudeEvents.archiveCtaClicked("calendar", "random");
    router.push(archivePath(mode, date));
  };

  const selectedStatus: DayStatus = selected ? statuses[selected] ?? "none" : "none";
  const selectedStats = selected ? stats[selected] : undefined;

  return (
    <div className="min-h-screen bg-papel flex items-start justify-center p-4">
      <div className="max-w-2xl w-full">
        <header className="mb-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <Link href="/" className="text-[1.6rem] min-[400px]:text-[2rem] sm:text-5xl text-black leading-none pt-1" aria-label="Songdle, ir a la canción de hoy">
              <Logo />
            </Link>
            <Link
              href={config.path}
              onClick={() => amplitudeEvents.archiveCtaClicked("calendar_header", "today")}
              className="border-3 border-black bg-white px-3 py-2 text-xs font-black uppercase tracking-wide hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all"
            >
              La de hoy
            </Link>
          </div>
          <h1 className="text-3xl font-black uppercase tracking-tight">Archivo</h1>
          <p className="mt-1 text-sm font-medium text-black/70">
            Juega los días que te perdiste. No cuentan para tus estadísticas ni tu racha.
          </p>
        </header>

        <nav className="mb-4 flex flex-wrap gap-2" aria-label="Modo del archivo">
          {MODE_ORDER.map((item) => {
            const active = item === mode;
            return (
              <button
                key={item}
                type="button"
                onClick={() => router.replace(item === "classic" ? "/archivo" : `/archivo?modo=${item}`, { scroll: false })}
                aria-pressed={active}
                className={`font-display inline-flex items-center gap-1.5 border-3 border-black py-1 pl-1.5 pr-3 text-xs font-extrabold uppercase tracking-wide transition-all ${
                  active ? "bg-black text-white" : "bg-white hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard"
                }`}
              >
                <ModeDisc attempts={GAME_MODES[item].maxAttempts} className={`h-4 w-4 flex-none ${active ? "rounded-full ring-2 ring-white" : ""}`} />
                {GAME_MODES[item].title}
              </button>
            );
          })}
        </nav>

        <main className="bg-white border-3 border-black shadow-hard-lg p-4 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-black uppercase">
              {playedCount} de {dates.length} días jugados
              {playedCount > 0 && (
                <span className="text-black/50"> · {wonCount} {wonCount === 1 ? "acertado" : "acertados"}</span>
              )}
            </p>
            {dates.length > 0 && (
              <button
                type="button"
                onClick={playRandom}
                className="border-3 border-black bg-oro px-3 py-2 text-xs font-black uppercase tracking-wide hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all"
              >
                🎲 Uno al azar
              </button>
            )}
          </div>

          {months.map(({ year, month, days }) => (
            <section key={`${year}-${month}`} className="mb-6">
              <h2 className="mb-2 text-xs font-black uppercase tracking-widest text-black/60">
                {formatMonth(year, month)}
              </h2>
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {WEEKDAYS.map((day) => (
                  <div key={day} className="text-center text-[10px] font-black text-black/40">
                    {day}
                  </div>
                ))}
                {days.map((date, index) => {
                  if (!date) return <div key={`gap-${index}`} />;
                  const dayNumber = Number(date.slice(8));
                  if (date === today) {
                    return (
                      <Link
                        key={date}
                        href={config.path}
                        onClick={() => amplitudeEvents.archiveCtaClicked("calendar_today", "today")}
                        className={`aspect-square border-2 border-black flex flex-col items-center justify-center text-white bg-black ${todayState === "won" ? "ring-3 ring-acierto" : ""}`}
                        title="La canción de hoy"
                      >
                        <span className="text-sm font-black leading-none">{dayNumber}</span>
                        <span className="text-[8px] font-black uppercase mt-0.5">Hoy</span>
                      </Link>
                    );
                  }
                  const playable = dates.includes(date);
                  if (!playable) {
                    return (
                      <div key={date} className="aspect-square flex items-center justify-center text-sm font-bold text-black/20">
                        {dayNumber}
                      </div>
                    );
                  }
                  const status = statuses[date] ?? "none";
                  const dayStats = stats[date];
                  const isSelected = selected === date;
                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => selectDay(date)}
                      aria-pressed={isSelected}
                      aria-label={`${formatLongDate(date)}: ${resultLine(mode, results[date], status)}`}
                      className={`aspect-square border-2 border-black flex flex-col items-center justify-center transition-transform ${STATUS_CELL[status]} ${
                        isSelected ? "ring-3 ring-rec ring-offset-1 relative z-10" : "hover:scale-105"
                      }`}
                    >
                      <span className="text-sm font-black leading-none">
                        {dayNumber}
                        {STATUS_MARK[status] && <span className="ml-0.5 text-[10px]">{STATUS_MARK[status]}</span>}
                      </span>
                      <span className="mt-0.5 text-[9px] font-bold leading-none text-black/60 min-h-[9px]">
                        {dayStats && dayStats.played > 0 && dayStats.winRate != null ? `${Math.round(dayStats.winRate)}%` : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <p className="mb-4 text-center text-[10px] font-bold uppercase text-black/50">
            ✓ acertada · ✗ fallada · • a medias · % = acierto de la gente ese día
          </p>

          {selected && (
            <div ref={detailRef} className="border-3 border-black bg-papel p-4 scroll-mt-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-black/50">
                {config.title} #{gameNumberForDate(selected)}
              </p>
              <h3 className="text-xl font-black uppercase tracking-tight mb-3">{formatLongDate(selected)}</h3>

              <div className="grid grid-cols-2 gap-2 mb-4">
                <div className="border-2 border-black bg-white p-2 col-span-2">
                  <p className="text-[10px] font-black uppercase text-black/50">Tu partida</p>
                  <p className="text-sm font-black">{resultLine(mode, results[selected], selectedStatus)}</p>
                </div>
                <div className="border-2 border-black bg-white p-2">
                  <p className="text-[10px] font-black uppercase text-black/50">Acierto</p>
                  <p className="text-lg font-black">
                    {selectedStats && selectedStats.played > 0 && selectedStats.winRate != null
                      ? `${Math.round(selectedStats.winRate)}%`
                      : statsLoaded ? "—" : "…"}
                  </p>
                  {selectedStats && selectedStats.played > 0 && (
                    <p className="text-[10px] font-bold uppercase text-black/50">
                      {selectedStats.won} de {selectedStats.played}
                    </p>
                  )}
                </div>
                <div className="border-2 border-black bg-white p-2">
                  <p className="text-[10px] font-black uppercase text-black/50">
                    {mode === "classic" ? "Tiempo medio" : "Pista media"}
                  </p>
                  <p className="text-lg font-black font-mono">
                    {mode === "classic"
                      ? selectedStats?.avgWinSeconds != null
                        ? `${selectedStats.avgWinSeconds.toFixed(2)}s`
                        : statsLoaded ? "—" : "…"
                      : selectedStats?.avgWinAttempts != null
                        ? selectedStats.avgWinAttempts.toFixed(1)
                        : statsLoaded ? "—" : "…"}
                  </p>
                  <p className="text-[10px] font-bold uppercase text-black/50">al acertar</p>
                </div>
              </div>

              <Link
                href={archivePath(mode, selected)}
                onClick={() => amplitudeEvents.archiveCtaClicked("calendar", "day")}
                className="block w-full py-3 text-center bg-black text-white border-3 border-black font-black uppercase tracking-wide hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard transition-all"
              >
                {selectedStatus === "won" || selectedStatus === "lost"
                  ? results[selected] && results[selected].source !== "archive"
                    ? "Jugar otra vez"
                    : "Ver resultado"
                  : selectedStatus === "playing"
                    ? "Continuar"
                    : "Jugar este día"}
              </Link>
            </div>
          )}

          {dates.length === 0 && (
            <p className="text-center text-sm font-bold text-black/60">
              Todavía no hay días anteriores en este modo.
            </p>
          )}
        </main>

        <GameFooter />
      </div>
    </div>
  );
}
