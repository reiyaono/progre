import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { MonthlyAdvice, MonthlyResponse, MonthlySummary } from '#shared/types/api'

export async function loadMonthlySummary(client: SupabaseClient, month: string): Promise<MonthlySummary> {
  const { data, error } = await client.rpc('fn_monthly_summary', { p_month: `${month}-01` })
  if (error) throw createError({ statusCode: 500, statusMessage: error.message })
  return data as unknown as MonthlySummary
}

export function monthlySummaryHash(summary: MonthlySummary) {
  return createHash('sha256').update(JSON.stringify(summary)).digest('hex')
}

function percentDiff(current: number, previous: number) {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

export function buildRuleAdvice(summary: MonthlySummary): MonthlyAdvice {
  const m = summary.metrics
  if (m.workoutDays === 0) {
    return {
      overview: 'この月はトレーニング記録がありませんでした。まずは無理のない1回を予定に入れるところから再開しましょう。',
      achievements: '記録がない月も振り返りの起点になります。次に動き出す準備期間として捉えて大丈夫です。',
      improvements: '実施日が0日のため、強度より先にトレーニングする日を決めることが改善ポイントです。',
      nextActions: '来月は週1回を最初の目安にして、実施後すぐに記録を残しましょう。',
    }
  }

  const dayDiff = percentDiff(m.workoutDays, m.previousWorkoutDays)
  const volumeDiff = percentDiff(m.totalVolume, m.previousTotalVolume)
  const bests = summary.personalBests.length
    ? `${summary.personalBests.map((b) => `${b.exerciseName}（${b.metric} ${b.value}）`).join('、')}で自己ベストを更新しました。`
    : '自己ベスト更新はありませんでしたが、継続した記録が次の比較基準になります。'
  const balance = summary.inactiveBodyParts.length
    ? `${summary.inactiveBodyParts.join('・')}の記録がないため、目的に合う範囲で配分を見直せます。`
    : '主要部位を一通り記録できており、偏りの少ない月でした。'
  const top = summary.topExercises[0]?.name

  return {
    overview: `${m.workoutDays}日、${m.setCount}セットを記録しました。${dayDiff == null ? '前月との頻度比較はまだできません。' : `実施日数は前月比${dayDiff >= 0 ? '+' : ''}${dayDiff}%です。`}`,
    achievements: `${bests}${top ? ` 最も多く取り組んだ種目は${top}です。` : ''}`,
    improvements: `${balance}${volumeDiff != null && volumeDiff < 0 ? ` 総ボリュームは前月比${volumeDiff}%なので、疲労を確認しながら頻度かセット構成を調整しましょう。` : ''}`,
    nextActions: summary.inactiveBodyParts.length
      ? `来月は${summary.inactiveBodyParts[0]}を含む日を先に1日決め、現在の継続種目は小さな重量・回数更新を狙いましょう。`
      : '来月も現在の頻度を保ち、主力種目のどれか1つで重量または回数を小さく伸ばしましょう。',
  }
}

export function toMonthlyResponse(
  summary: MonthlySummary,
  advice: MonthlyAdvice,
  source: MonthlyResponse['adviceSource'],
  aiAvailable: boolean,
  generatedAt: string | null = null,
  warning?: string,
): MonthlyResponse {
  return { summary, advice, adviceSource: source, generatedAt, aiAvailable, ...(warning ? { warning } : {}) }
}
