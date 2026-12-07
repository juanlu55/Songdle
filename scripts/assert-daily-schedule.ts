import schedule from "../src/app/data/daily-schedule.json";
import { getLegacySongForDate, getSongForDate, songMatchesMode } from "../src/lib/daily-song";
import { songs } from "../src/app/data/songs";
import { MODE_ORDER, type GameMode } from "../src/lib/game-modes";
import { dateStringToDayNumber, getMadridDateString, shiftDateString } from "../src/lib/madrid-date";
import { ARCHIVE_START } from "../src/lib/archive";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const typed = schedule as { cutover: string; modes: Record<GameMode, Record<string, string>> };
const byId = new Map(songs.map((song) => [song.id, song]));
const cutover = typed.cutover;
assert(cutover, "el calendario no tiene cutover");

// 1. Los días del archivo son los que se jugaron (selector antiguo)
for (const mode of MODE_ORDER) {
  for (let date = ARCHIVE_START[mode]; date < cutover; date = shiftDateString(date, 1)) {
    const scheduled = typed.modes[mode][date];
    assert(scheduled, `falta ${mode} ${date} en el calendario`);
    assert(
      scheduled === getLegacySongForDate(date, mode).id,
      `${mode} ${date} no coincide con la canción que se jugó`
    );
  }
}

// 2. Todas las canciones existen, se pueden jugar y cumplen los requisitos del modo
for (const mode of MODE_ORDER) {
  for (const [date, id] of Object.entries(typed.modes[mode])) {
    assert(songMatchesMode(byId.get(id), mode), `${mode} ${date}: canción no válida ${id}`);
    assert(getSongForDate(date, mode).id === id, `${mode} ${date}: getSongForDate no usa el calendario`);
  }
}

// 3. Días nuevos: nunca la misma canción en dos modos el mismo día
const futureDates = Object.keys(typed.modes.classic).filter((date) => date >= cutover);
for (const date of futureDates) {
  const ids = MODE_ORDER.map((mode) => typed.modes[mode][date]);
  assert(new Set(ids).size === ids.length, `${date}: canción repetida entre modos`);
}

// 4. Separación mínima entre repeticiones en el mismo modo (contando el historial desde el #1)
const MIN_GAP: Record<GameMode, number> = { classic: 365, tres: 110, cinco: 110 };
for (const mode of MODE_ORDER) {
  const last = new Map<string, number>();
  for (let date = "2025-11-08"; date < cutover; date = shiftDateString(date, 1)) {
    last.set(typed.modes[mode][date] ?? getLegacySongForDate(date, mode).id, dateStringToDayNumber(date));
  }
  let minGap = Infinity;
  for (const date of futureDates) {
    const id = typed.modes[mode][date];
    const day = dateStringToDayNumber(date);
    const previous = last.get(id);
    if (previous !== undefined) minGap = Math.min(minGap, day - previous);
    last.set(id, day);
  }
  assert(minGap >= MIN_GAP[mode], `${mode}: una canción se repite a los ${minGap} días`);
  console.log(`   ${mode}: repetición más cercana a ${minGap === Infinity ? "nunca" : `${minGap} días`}`);
}

// 5. El calendario cubre al menos los próximos 60 días
const today = getMadridDateString();
const lastDay = futureDates[futureDates.length - 1];
assert(
  lastDay >= shiftDateString(today, 60),
  `el calendario acaba el ${lastDay}: regenera con scripts/generate-daily-schedule.ts`
);

console.log(`✅ calendario fijo correcto (${futureDates.length} días nuevos desde ${cutover}, hasta ${lastDay})`);
