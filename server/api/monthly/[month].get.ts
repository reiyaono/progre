import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import type { MonthlyAdvice, MonthlyResponse } from '#shared/types/api'
import { buildRuleAdvice, loadMonthlySummary, monthlySummaryHash, toMonthlyResponse } from '~~/server/utils/monthly'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export default defineEventHandler(async (event): Promise<MonthlyResponse> => {
  const month = getRouterParam(event, 'month')
  if (!month || !MONTH_RE.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid month (YYYY-MM)' })
  }

  const [client, user] = await Promise.all([
    serverSupabaseClient(event),
    serverSupabaseUser(event),
  ])
  if (!user) throw createError({ statusCode: 401, statusMessage: 'unauthorized' })

  const summary = await loadMonthlySummary(client, month)
  const hash = monthlySummaryHash(summary)
  const config = useRuntimeConfig(event)
  const aiAvailable = Boolean(config.openaiApiKey)

  const { data: cached, error } = await client
    .from('monthly_advice')
    .select('advice, summary_hash, generated_at')
    .eq('month', `${month}-01`)
    .maybeSingle()
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })

  if (cached?.summary_hash === hash) {
    return toMonthlyResponse(
      summary,
      cached.advice as unknown as MonthlyAdvice,
      'ai',
      aiAvailable,
      cached.generated_at,
    )
  }

  return toMonthlyResponse(summary, buildRuleAdvice(summary), 'rule', aiAvailable)
})
