import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import type { MonthlyAdvice, MonthlyResponse } from '#shared/types/api'
import { buildRuleAdvice, loadMonthlySummary, monthlySummaryHash, toMonthlyResponse } from '~~/server/utils/monthly'
import { generateMonthlyAdvice } from '~~/server/utils/openai'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export default defineEventHandler(async (event): Promise<MonthlyResponse> => {
  const month = getRouterParam(event, 'month')
  if (!month || !MONTH_RE.test(month)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid month (YYYY-MM)' })
  }

  const body: { force?: boolean } = await readBody<{ force?: boolean }>(event).catch(() => ({}))
  const [client, user] = await Promise.all([
    serverSupabaseClient(event),
    serverSupabaseUser(event),
  ])
  if (!user) throw createError({ statusCode: 401, statusMessage: 'unauthorized' })

  const summary = await loadMonthlySummary(client, month)
  const hash = monthlySummaryHash(summary)
  const config = useRuntimeConfig(event)
  const apiKey = config.openaiApiKey as string | undefined
  const model = config.openaiModel as string

  if (!body.force) {
    const { data: cached, error } = await client
      .from('monthly_advice')
      .select('advice, summary_hash, generated_at')
      .eq('month', `${month}-01`)
      .maybeSingle()
    if (error) throw createError({ statusCode: 500, statusMessage: error.message })
    if (cached?.summary_hash === hash) {
      return toMonthlyResponse(summary, cached.advice as unknown as MonthlyAdvice, 'ai', Boolean(apiKey), cached.generated_at)
    }
  }

  if (!apiKey) {
    return toMonthlyResponse(
      summary,
      buildRuleAdvice(summary),
      'rule',
      false,
      null,
      'OPENAI_API_KEYが未設定のため、標準アドバイスを表示しています。',
    )
  }

  try {
    const advice = await generateMonthlyAdvice(apiKey, model, summary)
    const generatedAt = new Date().toISOString()
    const { error } = await client.from('monthly_advice').upsert({
      user_id: user.sub,
      month: `${month}-01`,
      summary_hash: hash,
      advice: advice as any,
      model,
      generated_at: generatedAt,
    }, { onConflict: 'user_id,month' })
    if (error) throw error
    return toMonthlyResponse(summary, advice, 'ai', true, generatedAt)
  } catch (error) {
    console.error('Monthly advice generation failed:', error instanceof Error ? error.message : error)
    return toMonthlyResponse(
      summary,
      buildRuleAdvice(summary),
      'rule',
      true,
      null,
      'AIアドバイスを生成できなかったため、標準アドバイスを表示しています。',
    )
  }
})
