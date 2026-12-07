-- Archivo de días pasados: stats por día para el calendario e historial del propio jugador.
-- Requiere game_results_modes.sql. Se puede volver a ejecutar.
-- Las partidas jugadas desde el archivo NO se guardan en game_results: las stats de cada
-- día son las de la gente que lo jugó ese día.

create index if not exists game_results_mode_date_finished_idx
  on public.game_results (mode, game_date)
  where status = 'finished';

-- Stats de cada día de un rango (máximo 62 días por llamada), solo partidas terminadas.
-- avg_win_seconds tiene sentido en el clásico; avg_win_attempts es el intento/pista media al ganar.
create or replace function public.daily_stats_range(p_mode text, p_from date, p_to date)
returns table (
  game_date date,
  played bigint,
  won bigint,
  win_rate numeric,
  avg_win_seconds numeric,
  avg_win_attempts numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select
    g.game_date,
    count(*)::bigint,
    count(*) filter (where g.won)::bigint,
    round(100.0 * count(*) filter (where g.won) / count(*), 0),
    round(avg(g.elapsed_seconds) filter (where g.won), 2),
    round(avg(g.attempts) filter (where g.won), 2)
  from public.game_results g
  where g.mode = p_mode
    and g.status = 'finished'
    and g.game_date between p_from and least(p_to, p_from + 62)
  group by g.game_date
  order by g.game_date;
$$;

revoke all on function public.daily_stats_range(text, date, date) from public;
grant execute on function public.daily_stats_range(text, date, date) to anon, authenticated;

-- Partidas terminadas de un jugador (su player_id aleatorio del navegador) en un modo.
-- Sirve para marcar en el calendario los días que ya jugó antes de que existiera el archivo.
create or replace function public.player_results(p_player_id uuid, p_mode text)
returns table (game_date date, won boolean, attempts smallint, elapsed_seconds numeric)
language sql
stable
security definer
set search_path = public
as $$
  select g.game_date, g.won, g.attempts::smallint, g.elapsed_seconds
  from public.game_results g
  where g.player_id = p_player_id
    and g.mode = p_mode
    and g.status = 'finished'
  order by g.game_date desc
  limit 400;
$$;

revoke all on function public.player_results(uuid, text) from public;
grant execute on function public.player_results(uuid, text) to anon, authenticated;
