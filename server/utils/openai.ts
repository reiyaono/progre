import type { MonthlyAdvice, MonthlySummary } from '#shared/types/api'

interface OpenAIResponse {
  output?: Array<{ content?: Array<{ type?: string; text?: string }> }>
  error?: { message?: string }
}

export async function generateMonthlyAdvice(
  apiKey: string,
  model: string,
  summary: MonthlySummary,
): Promise<MonthlyAdvice> {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      max_output_tokens: 700,
      input: [
        {
          role: 'developer',
          content: 'あなたは筋力トレーニング記録の振り返り役です。与えられた集計値だけを根拠に、簡潔で前向きかつ具体的な日本語を書いてください。数値を捏造せず、診断・治療・サプリメント・食事の医学的助言はしないでください。記録が少ない場合は断定を避けてください。',
        },
        {
          role: 'user',
          content: `対象月の集計JSONです。前月比較、自己ベスト、部位の偏り、メモを踏まえて振り返ってください。\n${JSON.stringify(summary)}`,
        },
      ],
      text: {
        format: {
          type: 'json_schema',
          name: 'monthly_training_advice',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              overview: { type: 'string' },
              achievements: { type: 'string' },
              improvements: { type: 'string' },
              nextActions: { type: 'string' },
            },
            required: ['overview', 'achievements', 'improvements', 'nextActions'],
          },
        },
      },
    }),
    signal: AbortSignal.timeout(30_000),
  })

  const body = await response.json() as OpenAIResponse
  if (!response.ok) throw new Error(body.error?.message ?? `OpenAI API error (${response.status})`)
  const text = body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text
  if (!text) throw new Error('OpenAI API returned no text output')
  return JSON.parse(text) as MonthlyAdvice
}
