import { GAME_MODES, MODE_ORDER, type GameMode } from "@/lib/game-modes";
import { loadJson, saveJson } from "@/lib/game-storage";
import {
  dateStringToDayNumber,
  getMadridDateString,
  isDateString,
  shiftDateString,
} from "@/lib/madrid-date";

/** Primer día con partidas guardadas en Supabase de cada modo: el archivo empieza aquí. */
export const ARCHIVE_START: Record<GameMode, string> = {
  classic: "2026-11-09",
  tres: "2026-11-18",
  cinco: "2026-11-18",
};

/** Un día jugable en el archivo: desde el inicio del modo hasta ayer. */
export function isArchiveDate(
  mode: GameMode,
  date: string | undefined | null,
  today = getMadridDateString()
): date is string {
  return isDateString(date) && date >= ARCHIVE_START[mode] && date < today;
}

/** Fechas del archivo de un modo, de la más reciente a la más antigua. */
export function archiveDates(mode: GameMode, today = getMadridDateString()): string[] {
  const dates: string[] = [];
  for (let date = shiftDateString(today, -1); date >= ARCHIVE_START[mode]; date = shiftDateString(date, -1)) {
    dates.push(date);
  }
  return dates;
}

/** /archivo/2026-11-20, /archivo/2026-11-20/tres-pistas… */
export function archivePath(mode: GameMode, date: string) {
  return mode === "classic" ? `/archivo/${date}` : `/archivo/${date}${GAME_MODES[mode].path}`;
}

export function calendarPath(mode: GameMode = "classic") {
  return mode === "classic" ? "/archivo" : `/archivo?modo=${mode}`;
}

export function parseModeParam(value: string | null | undefined): GameMode {
  return MODE_ORDER.find((mode) => mode === value) ?? "classic";
}

/** Número de partida (#1 = 8 nov 2025) de una fecha AAAA-MM-DD. */
export function gameNumberForDate(date: string) {
  return Math.max(1, dateStringToDayNumber(date) - dateStringToDayNumber("2025-11-08") + 1);
}

function utcNoon(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 12));
}

/** "jueves, 20 de noviembre" */
export function formatLongDate(date: string) {
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(utcNoon(date));
}

/** "20 nov" */
export function formatShortDate(date: string) {
  return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" })
    .format(utcNoon(date))
    .replace(".", "");
}

/** "noviembre 2026" */
export function formatMonth(year: number, month: number) {
  return new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 15))
  );
}

// ---------- Resultados por día (diario y archivo) ----------

/**
 * Resultado de un día. score = intentos en el clásico, pista del acierto en Tres/Cinco
 * (si perdiste, los intentos usados). source: dónde se jugó.
 */
export interface DayResult {
  won: boolean;
  score: number;
  time?: number;
  source: "daily" | "archive" | "server";
}

const resultsKey = (mode: GameMode) => `songdle-results-${mode}`;
const archiveGamesKey = (mode: GameMode) => `songdle-archive-${mode}`;

export function loadResults(mode: GameMode): Record<string, DayResult> {
  return loadJson<Record<string, DayResult>>(resultsKey(mode)) ?? {};
}

/** Guarda el resultado de un día. No sobrescribe una partida ya registrada. */
export function recordResult(mode: GameMode, date: string, result: DayResult) {
  if (typeof window === "undefined") return;
  try {
    const results = loadResults(mode);
    if (results[date]) return;
    results[date] = result;
    saveJson(resultsKey(mode), results);
  } catch {
    // Sin localStorage: no bloquear el juego
  }
}

/** Partidas del archivo a medias o terminadas, por fecha. */
export function loadArchiveGames<T>(mode: GameMode): Record<string, T> {
  return loadJson<Record<string, T>>(archiveGamesKey(mode)) ?? {};
}

export function loadArchiveGame<T>(mode: GameMode, date: string): T | null {
  return loadArchiveGames<T>(mode)[date] ?? null;
}

export function saveArchiveGame(mode: GameMode, date: string, state: unknown) {
  if (typeof window === "undefined") return;
  try {
    const games = loadArchiveGames<unknown>(mode);
    games[date] = state;
    saveJson(archiveGamesKey(mode), games);
  } catch {
    // Sin localStorage: no bloquear el juego
  }
}

export type DayStatus = "won" | "lost" | "playing" | "none";

interface GameLike {
  attempts?: unknown[];
  gameWon?: boolean;
  gameLost?: boolean;
}

/** Estado de cada día del archivo para este jugador (resultados + partidas a medias). */
export function loadDayStatuses(mode: GameMode): Record<string, DayStatus> {
  const statuses: Record<string, DayStatus> = {};
  for (const [date, game] of Object.entries(loadArchiveGames<GameLike>(mode))) {
    if (game?.gameWon) statuses[date] = "won";
    else if (game?.gameLost) statuses[date] = "lost";
    // Solo se guarda una partida del archivo al empezarla (play o intento): ya cuenta como a medias
    else if (game) statuses[date] = "playing";
  }
  for (const [date, result] of Object.entries(loadResults(mode))) {
    statuses[date] = result.won ? "won" : "lost";
  }
  return statuses;
}

/** El día más reciente del archivo que no has terminado, sin contar `except`. */
export function nextUnplayedDate(mode: GameMode, except?: string, today = getMadridDateString()) {
  const statuses = loadDayStatuses(mode);
  return archiveDates(mode, today).find(
    (date) => date !== except && statuses[date] !== "won" && statuses[date] !== "lost"
  );
}
