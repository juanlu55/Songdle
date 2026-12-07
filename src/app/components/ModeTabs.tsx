"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { MODE_ORDER, GAME_MODES, type GameMode } from "@/lib/game-modes";
import { amplitudeEvents } from "@/lib/amplitude";
import { archivePath, isArchiveDate } from "@/lib/archive";
import { ModeDisc } from "./Brand";

export default function ModeTabs({
  current,
  archiveDate,
}: {
  current: GameMode;
  /** En el archivo, las pestañas llevan al mismo día en los otros modos. */
  archiveDate?: string;
}) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const partner = searchParams.get("partner");

  if (partner) {
    return (
      <div className="mb-3 flex items-center gap-2">
        <div className="inline-block border-3 border-black bg-black px-3 py-1 text-white">
          <p className="text-xs font-black uppercase tracking-wider">
            {GAME_MODES[current].title}
          </p>
        </div>
        {partner === "demo" && (
          <span className="border-2 border-black bg-oro px-2 py-0.5 text-[10px] font-black uppercase">
            Demo
          </span>
        )}
      </div>
    );
  }

  return (
    <nav className="mb-3 flex flex-wrap gap-2" aria-label="Modos de juego">
      {MODE_ORDER.map((mode) => {
        const config = GAME_MODES[mode];
        const active = mode === current;
        // El archivo de Tres/Cinco empieza más tarde que el del clásico
        if (archiveDate && !active && !isArchiveDate(mode, archiveDate)) {
          return (
            <span
              key={mode}
              title="Este modo no tiene partida guardada ese día"
              className="font-display inline-flex items-center gap-1.5 border-3 border-black/30 py-1 pl-1.5 pr-3 text-xs font-extrabold uppercase tracking-wide text-black/30"
            >
              <ModeDisc attempts={config.maxAttempts} className="h-4 w-4 flex-none opacity-30" />
              {config.title}
            </span>
          );
        }
        return (
          <Link
            key={mode}
            href={archiveDate ? archivePath(mode, archiveDate) : config.path}
            onClick={() => {
              if (mode !== current) {
                amplitudeEvents.modeSelected(mode, current);
              }
            }}
            aria-current={active ? "page" : undefined}
            className={`font-display inline-flex items-center gap-1.5 border-3 border-black py-1 pl-1.5 pr-3 text-xs font-extrabold uppercase tracking-wide transition-all ${
              active
                ? "bg-black text-white shadow-none"
                : "bg-white hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-none shadow-hard"
            }`}
          >
            <ModeDisc
              attempts={config.maxAttempts}
              className={`h-4 w-4 flex-none ${active ? "rounded-full ring-2 ring-white" : ""}`}
            />
            {config.title}
          </Link>
        );
      })}
      <span className="sr-only">Estás en {pathname}</span>
    </nav>
  );
}
