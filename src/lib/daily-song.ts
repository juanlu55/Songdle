import {
  songs,
  workingPremiumSongs,
  workingRegularSongs,
  type Song,
} from "@/app/data/songs";
import schedule from "@/app/data/daily-schedule.json";
import { isPlayableSong } from "@/lib/audio";
import type { GameMode } from "@/lib/game-modes";
import { GAME_MODES } from "@/lib/game-modes";
import {
  dateStringToDate,
  dateStringToDayNumber,
  getMadridDateString,
  getMadridDayOfYear,
} from "@/lib/madrid-date";
import { enrichSong, songHasCincoContent, songHasLyrics } from "@/lib/song-content";

/**
 * Calendario fijo de canciones (src/app/data/daily-schedule.json), generado con
 * scripts/generate-daily-schedule.ts. Los días pasados no cambian aunque cambie el
 * catálogo, así el archivo sirve siempre la canción que se jugó ese día.
 */
interface DailySchedule {
  cutover: string;
  modes: Record<GameMode, Record<string, string>>;
}

const DAILY_SCHEDULE = schedule as DailySchedule;

export function selectDailySong({
  dayOfYear,
  premium,
  regular,
  catalog,
  requires,
}: {
  dayOfYear: number;
  premium: Song[];
  regular: Song[];
  catalog: Song[];
  requires?: (song: Song) => boolean;
}): Song {
  const matches = (song: Song | undefined | null): song is Song =>
    isPlayableSong(song) && (requires ? requires(song) : true);

  const playablePool = [...premium, ...regular].filter(matches);

  let candidate: Song | undefined;
  if (dayOfYear < premium.length) {
    candidate = premium[dayOfYear];
  } else if (dayOfYear < premium.length + regular.length) {
    candidate = regular[dayOfYear - premium.length];
  }

  if (matches(candidate)) {
    return candidate;
  }

  const pool = playablePool.length > 0 ? playablePool : catalog.filter(matches);
  if (pool.length === 0) {
    throw new Error("Songdle no tiene ninguna canción con audio reproducible");
  }

  const start = ((dayOfYear % pool.length) + pool.length) % pool.length;
  for (let i = 0; i < pool.length; i++) {
    const song = pool[(start + i) % pool.length];
    if (matches(song)) return song;
  }

  return pool[0];
}

export function requirementsForMode(mode: GameMode): ((song: Song) => boolean) | undefined {
  if (mode === "tres") {
    return (song) => songHasLyrics(song);
  }
  if (mode === "cinco") {
    return (song) => songHasCincoContent(song);
  }
  return undefined;
}

export function songMatchesMode(song: Song | undefined | null, mode: GameMode): song is Song {
  const requires = requirementsForMode(mode);
  return isPlayableSong(song) && (requires ? requires(song) : true);
}

/**
 * El selector antiguo: canción según el día del año. Se repetía cada 1 de enero, por eso
 * solo se usa para las fechas anteriores al calendario fijo.
 */
export function getLegacySongForDate(gameDate: string, mode: GameMode): Song {
  return selectDailySong({
    dayOfYear: getMadridDayOfYear(dateStringToDate(gameDate)) + GAME_MODES[mode].dayOffset,
    premium: workingPremiumSongs,
    regular: workingRegularSongs,
    catalog: songs,
    requires: requirementsForMode(mode),
  });
}

const songsById = new Map(songs.map((song) => [song.id, song]));

/** Primer día de Songdle (#1). Sirve de origen para el selector de reserva. */
const GAME_START_DAY = dateStringToDayNumber("2025-11-08");

/**
 * Canción de una fecha AAAA-MM-DD (hora de Madrid):
 * 1. la del calendario fijo, si sigue siendo jugable;
 * 2. antes del calendario, el selector antiguo (así eran esos días);
 * 3. si no, un selector de reserva por días desde el #1, que no se reinicia cada año.
 */
export function getSongForDate(gameDate: string, mode: GameMode = "classic"): Song {
  const scheduledId = DAILY_SCHEDULE.modes[mode]?.[gameDate];
  const scheduled = scheduledId ? songsById.get(scheduledId) : undefined;
  if (songMatchesMode(scheduled, mode)) {
    return enrichSong(scheduled);
  }

  if (!DAILY_SCHEDULE.cutover || gameDate < DAILY_SCHEDULE.cutover) {
    return enrichSong(getLegacySongForDate(gameDate, mode));
  }

  const fallback = selectDailySong({
    dayOfYear: dateStringToDayNumber(gameDate) - GAME_START_DAY + GAME_MODES[mode].dayOffset,
    premium: [],
    regular: workingRegularSongs,
    catalog: songs,
    requires: requirementsForMode(mode),
  });
  return enrichSong(fallback);
}

export const getTodaySong = (
  date: Date = new Date(),
  mode: GameMode = "classic"
): Song => getSongForDate(getMadridDateString(date), mode);
