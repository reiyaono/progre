-- 月次振り返り集計と OpenAI 生成文のキャッシュ。
-- 集計は SECURITY INVOKER の RPC に閉じ込め、呼び出しユーザーの RLS を継承する。

create table public.monthly_advice (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users (id) on delete cascade,
  month        date        not null check (month = date_trunc('month', month)::date),
  summary_hash text        not null,
  advice       jsonb       not null,
  model        text        not null,
  generated_at timestamptz not null default now(),
  unique (user_id, month)
);

create index idx_monthly_advice_user_month on public.monthly_advice (user_id, month);

alter table public.monthly_advice enable row level security;

create policy monthly_advice_select on public.monthly_advice
  for select using (user_id = auth.uid());
create policy monthly_advice_insert on public.monthly_advice
  for insert with check (user_id = auth.uid());
create policy monthly_advice_update on public.monthly_advice
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy monthly_advice_delete on public.monthly_advice
  for delete using (user_id = auth.uid());

create or replace function public.fn_monthly_summary(p_month date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
with bounds as (
  select date_trunc('month', p_month)::date as month_start,
         (date_trunc('month', p_month) + interval '1 month')::date as month_end,
         (date_trunc('month', p_month) - interval '1 month')::date as prev_start
),
current_workouts as (
  select w.id, w.date
  from workout w, bounds b
  where w.user_id = auth.uid() and w.date >= b.month_start and w.date < b.month_end
),
previous_workouts as (
  select w.id, w.date
  from workout w, bounds b
  where w.user_id = auth.uid() and w.date >= b.prev_start and w.date < b.month_start
),
current_sets as (
  select d.* from v_set_detail d, bounds b
  where d.user_id = auth.uid() and d.date >= b.month_start and d.date < b.month_end
),
previous_sets as (
  select d.* from v_set_detail d, bounds b
  where d.user_id = auth.uid() and d.date >= b.prev_start and d.date < b.month_start
),
metrics as (
  select
    (select count(*) from current_workouts)::int as workout_days,
    (select count(*) from previous_workouts)::int as previous_workout_days,
    (select count(*) from current_sets)::int as set_count,
    (select count(*) from previous_sets)::int as previous_set_count,
    coalesce((select sum(volume) from current_sets), 0) as total_volume,
    coalesce((select sum(volume) from previous_sets), 0) as previous_total_volume,
    coalesce((select sum(duration_sec) from current_sets), 0)::int as cardio_seconds,
    coalesce((select sum(reps) from current_sets where weight is null and reps is not null and duration_sec is null), 0)::int as bodyweight_reps
),
body_parts as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', x.body_part_name,
    'color', x.body_part_color,
    'days', x.days,
    'sets', x.sets,
    'volume', x.volume
  ) order by x.days desc, x.body_part_name), '[]'::jsonb) as value
  from (
    select body_part_name, max(body_part_color) as body_part_color,
           count(distinct date)::int as days, count(*)::int as sets,
           coalesce(sum(volume), 0) as volume
    from current_sets
    group by body_part_id, body_part_name
  ) x
),
top_exercises as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', x.exercise_name,
    'days', x.days,
    'sets', x.sets,
    'volume', x.volume
  ) order by x.days desc, x.sets desc, x.exercise_name), '[]'::jsonb) as value
  from (
    select exercise_name, count(distinct date)::int as days, count(*)::int as sets,
           coalesce(sum(volume), 0) as volume
    from current_sets
    group by exercise_id, exercise_name
    order by days desc, sets desc
    limit 5
  ) x
),
personal_bests as (
  select coalesce(jsonb_agg(jsonb_build_object(
    'exerciseName', x.exercise_name,
    'metric', x.metric,
    'value', x.value
  ) order by x.exercise_name), '[]'::jsonb) as value
  from (
    select c.exercise_id, max(c.exercise_name) as exercise_name, '最大重量'::text as metric,
           max(c.weight)::numeric as value
    from current_sets c
    where c.weight is not null
    group by c.exercise_id
    having max(c.weight) > coalesce((
      select max(d.weight) from v_set_detail d
      where d.user_id = auth.uid() and d.exercise_id = c.exercise_id
        and d.date < (select month_start from bounds)
    ), -1)
    union all
    select c.exercise_id, max(c.exercise_name), '最大回数'::text, max(c.reps)::numeric
    from current_sets c
    where c.weight is null and c.reps is not null and c.duration_sec is null
    group by c.exercise_id
    having max(c.reps) > coalesce((
      select max(d.reps) from v_set_detail d
      where d.user_id = auth.uid() and d.exercise_id = c.exercise_id
        and d.date < (select month_start from bounds)
        and d.weight is null and d.duration_sec is null
    ), -1)
  ) x
),
inactive_parts as (
  select coalesce(jsonb_agg(bp.name order by bp.sort_order, bp.name), '[]'::jsonb) as value
  from body_part bp
  where bp.user_id = auth.uid() and not bp.is_archived and bp.name <> '有酸素'
    and not exists (
      select 1 from current_sets c where c.body_part_id = bp.id
    )
),
notes as (
  select coalesce(jsonb_agg(x.memo order by x.date desc), '[]'::jsonb) as value
  from (
    select w.date, left(trim(we.memo), 300) as memo
    from workout_exercise we
    join workout w on w.id = we.workout_id
    cross join bounds b
    where w.user_id = auth.uid() and w.date >= b.month_start and w.date < b.month_end
      and nullif(trim(we.memo), '') is not null
    order by w.date desc
    limit 20
  ) x
)
select jsonb_build_object(
  'month', to_char(b.month_start, 'YYYY-MM'),
  'metrics', jsonb_build_object(
    'workoutDays', m.workout_days,
    'previousWorkoutDays', m.previous_workout_days,
    'setCount', m.set_count,
    'previousSetCount', m.previous_set_count,
    'totalVolume', m.total_volume,
    'previousTotalVolume', m.previous_total_volume,
    'cardioSeconds', m.cardio_seconds,
    'bodyweightReps', m.bodyweight_reps
  ),
  'bodyParts', bp.value,
  'topExercises', te.value,
  'personalBests', pb.value,
  'inactiveBodyParts', ip.value,
  'notes', n.value
)
from bounds b cross join metrics m cross join body_parts bp cross join top_exercises te
cross join personal_bests pb cross join inactive_parts ip cross join notes n;
$$;

revoke all on function public.fn_monthly_summary(date) from public;
grant execute on function public.fn_monthly_summary(date) to authenticated;
