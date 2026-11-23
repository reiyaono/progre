// 自重種目の筋ボリューム推移（日次 Σreps）。詳細画面のグラフ用。
// 自重は重量を持たないため、全セットの合計回数をボリュームとして扱う。RLS継承。
import { serverSupabaseClient } from '#supabase/server'
import type { Series } from '#shared/types/api'

interface ExerciseRepsVolumeResponse {
  series: Series[]
}

export default defineEventHandler(async (event): Promise<ExerciseRepsVolumeResponse> => {
  const id = getRouterParam(event, 'id')
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!id || !UUID_RE.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid exercise id' })
  }

  const from = (getQuery(event).from as string)
    ?? new Date(Date.now() - 84 * 864e5).toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid from (YYYY-MM-DD)' })
  }

  const client = await serverSupabaseClient(event)
  const { data, error } = await client
    .from('v_set_detail')
    .select('date, reps')
    .eq('exercise_id', id)
    .is('weight', null)
    .not('reps', 'is', null)
    .gte('date', from)
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  const byDate = new Map<string, number>()
  for (const row of data ?? []) {
    if (!row.date || row.reps === null) continue
    byDate.set(row.date, (byDate.get(row.date) ?? 0) + Number(row.reps))
  }
  const points = [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([x, y]) => ({ x, y }))

  return {
    series: points.length
      ? [{ label: '筋ボリューム', color: '#1f6feb', points }]
      : [],
  }
})
