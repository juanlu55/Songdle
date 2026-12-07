/**
 * Genera src/app/data/daily-schedule.json: qué canción toca cada día en cada modo.
 *
 *   npx tsx scripts/generate-daily-schedule.ts [CUTOVER] [DIAS]
 *
 * - Los días anteriores a CUTOVER no se tocan nunca: se conservan los del fichero y, si
 *   faltan, se rellenan con el selector antiguo (así se jugaron).
 * - Desde CUTOVER se generan DIAS días nuevos (400 por defecto). CUTOVER debe ser un día
 *   que todavía no haya empezado en producción (mañana o después), o cambiaría la canción
 *   de un día que la gente ya está jugando.
 *
 * Reglas para los días nuevos:
 * - Cada modo elige la canción que hace más tiempo que no sale en ese modo
 *   (primero las que nunca han salido, las premium antes que el resto).
 * - Una canción no sale en otro modo si ha salido en los últimos CROSS_MODE_GAP días.
 * - Nunca la misma canción en dos modos el mismo día.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { workingPremiumSongs, workingRegularSongs, type Song } from "../src/app/data/songs";
import { getLegacySongForDate, songMatchesMode } from "../src/lib/daily-song";
import { MODE_ORDER, type GameMode } from "../src/lib/game-modes";
import {
  dateStringToDayNumber,
  getMadridDateString,
  isDateString,
  shiftDateString,
} from "../src/lib/madrid-date";

const OUTPUT = path.join(__dirname, "../src/app/data/daily-schedule.json");
/** Primer día con partidas guardadas en Supabase: el archivo empieza aquí. */
const FROZEN_FROM = "2026-11-09";
/** Primer día de Songdle: el historial para no repetir canciones empieza aquí. */
const GAME_START = "2025-11-08";
const CROSS_MODE_GAP = 14;
/** Primero los modos con menos canciones, que tienen menos margen. */
const GENERATION_ORDER: GameMode[] = ["tres", "cinco", "classic"];

interface DailySchedule {
  cutover: string;
  modes: Record<GameMode, Record<string, string>>;
}

const cutover = process.argv[2] ?? shiftDateString(getMadridDateString(), 1);
const horizonDays = Number(process.argv[3] ?? 400);
if (!isDateString(cutover)) throw new Error(`CUTOVER no válido: ${cutover}`);
if (!Number.isInteger(horizonDays) || horizonDays < 1) throw new Error(`DIAS no válido: ${process.argv[3]}`);

const previous: DailySchedule = existsSync(OUTPUT)
  ? JSON.parse(readFileSync(OUTPUT, "utf8"))
  : { cutover: "", modes: { classic: {}, tres: {}, cinco: {} } };

if (previous.cutover && cutover < previous.cutover) {
  console.warn(`⚠️  El CUTOVER anterior era ${previous.cutover}; ${cutover} reescribe días ya generados.`);
}

// --- Generador pseudoaleatorio con semilla: el resultado es siempre el mismo ---
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], seed: number): T[] {
  const random = mulberry32(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const SEEDS: Record<GameMode, number> = { classic: 2026_12_01, tres: 2026_12_02, cinco: 2026_12_03 };

/** Bolsa de cada modo en orden de preferencia: premium barajadas y luego el resto barajadas. */
const pools = Object.fromEntries(
  MODE_ORDER.map((mode) => {
    const seen = new Set<string>();
    const unique = (list: Song[]) =>
      list.filter((song) => songMatchesMode(song, mode) && !seen.has(song.id) && seen.add(song.id));
    const premium = unique(workingPremiumSongs);
    const regular = unique(workingRegularSongs);
    return [mode, [...shuffled(premium, SEEDS[mode]), ...shuffled(regular, SEEDS[mode] + 1)]];
  })
) as Record<GameMode, Song[]>;

const next: DailySchedule = { cutover, modes: { classic: {}, tres: {}, cinco: {} } };
const lastUse: Record<GameMode, Map<string, number>> = {
  classic: new Map(),
  tres: new Map(),
  cinco: new Map(),
};

function remember(mode: GameMode, date: string, songId: string) {
  lastUse[mode].set(songId, dateStringToDayNumber(date));
}

// --- Pasado: historial para no repetir, y días congelados del archivo ---
for (let date = GAME_START; date < cutover; date = shiftDateString(date, 1)) {
  for (const mode of MODE_ORDER) {
    const kept = previous.modes[mode]?.[date];
    const songId = kept ?? getLegacySongForDate(date, mode).id;
    if (date >= FROZEN_FROM) next.modes[mode][date] = songId;
    remember(mode, date, songId);
  }
}

// --- Futuro: días nuevos ---
for (let i = 0; i < horizonDays; i++) {
  const date = shiftDateString(cutover, i);
  const day = dateStringToDayNumber(date);
  const pickedToday = new Set<string>();

  for (const mode of GENERATION_ORDER) {
    const pool = pools[mode];
    const free = pool.filter((song) => !pickedToday.has(song.id));
    const spaced = free.filter((song) =>
      MODE_ORDER.every((other) => {
        if (other === mode) return true;
        const used = lastUse[other].get(song.id);
        return used === undefined || day - used >= CROSS_MODE_GAP;
      })
    );
    const candidates = spaced.length > 0 ? spaced : free;
    if (candidates.length === 0) throw new Error(`Sin canciones para ${mode} el ${date}`);

    // La que hace más tiempo que no sale en este modo; empate → orden de la bolsa
    let best = candidates[0];
    let bestUsed = lastUse[mode].get(best.id) ?? -Infinity;
    for (const song of candidates) {
      const used = lastUse[mode].get(song.id) ?? -Infinity;
      if (used < bestUsed) {
        best = song;
        bestUsed = used;
      }
    }

    next.modes[mode][date] = best.id;
    pickedToday.add(best.id);
    remember(mode, date, best.id);
  }
}

// Orden estable por fecha para que los diffs sean legibles
for (const mode of MODE_ORDER) {
  next.modes[mode] = Object.fromEntries(
    Object.entries(next.modes[mode]).sort(([a], [b]) => a.localeCompare(b))
  );
}

writeFileSync(OUTPUT, `${JSON.stringify(next, null, 1)}\n`);

const last = shiftDateString(cutover, horizonDays - 1);
console.log(`✅ Calendario: congelado ${FROZEN_FROM} → ${shiftDateString(cutover, -1)}, nuevo ${cutover} → ${last}`);
for (const mode of MODE_ORDER) {
  console.log(`   ${mode}: ${pools[mode].length} canciones en la bolsa`);
}
