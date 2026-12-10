<script setup lang="ts">
import LoadingSpinner from '~/components/ui/LoadingSpinner.vue'
import { todayJst } from '~/utils/date'

const month = ref(todayJst().slice(0, 7))
const { data, pending, error, generating, generate } = useMonthlySummary(month)
const toast = useToast()
const attempted = new Set<string>()

function moveMonth(delta: number) {
  const [year, mon] = month.value.split('-').map(Number) as [number, number]
  const date = new Date(Date.UTC(year, mon - 1 + delta, 1))
  month.value = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function formatMonth(value: string) {
  const [year, mon] = value.split('-').map(Number)
  return `${year}年${mon}月`
}

function signedDiff(current: number, previous: number, unit = '') {
  const diff = current - previous
  return `${diff >= 0 ? '+' : ''}${diff.toLocaleString()}${unit}`
}

function volume(value: number) {
  return Math.round(value).toLocaleString()
}

async function regenerate() {
  try {
    await generate(true)
    if (data.value?.adviceSource === 'ai') toast.success('AIアドバイスを更新しました')
    else toast.error(data.value?.warning ?? 'AIアドバイスを生成できませんでした')
  } catch {
    toast.error('AIアドバイスを生成できませんでした')
  }
}

watch(data, async (value) => {
  if (!value?.aiAvailable || value.adviceSource === 'ai' || attempted.has(month.value)) return
  attempted.add(month.value)
  try {
    await generate(false)
  } catch {
    // 初回自動生成の失敗時も、取得済みの標準アドバイスをそのまま表示する。
  }
}, { immediate: true })
</script>

<template>
  <section class="page">
    <header class="page-head">
      <h1>月まとめ</h1>
      <p>トレーニング記録から、今月の成果と次の一歩を振り返ります。</p>
    </header>

    <div class="month-nav">
      <button type="button" class="btn" aria-label="前月" @click="moveMonth(-1)">‹</button>
      <strong>{{ formatMonth(month) }}</strong>
      <button type="button" class="btn" aria-label="翌月" @click="moveMonth(1)">›</button>
    </div>

    <LoadingSpinner v-if="pending && !data" label="月の記録を集計中…" />
    <p v-else-if="error" class="error-text">月まとめを取得できませんでした。</p>

    <template v-else-if="data">
      <div class="metric-grid">
        <article class="metric">
          <span>実施日数</span>
          <strong>{{ data.summary.metrics.workoutDays }}日</strong>
          <small>前月比 {{ signedDiff(data.summary.metrics.workoutDays, data.summary.metrics.previousWorkoutDays, '日') }}</small>
        </article>
        <article class="metric">
          <span>セット数</span>
          <strong>{{ data.summary.metrics.setCount }}</strong>
          <small>前月比 {{ signedDiff(data.summary.metrics.setCount, data.summary.metrics.previousSetCount) }}</small>
        </article>
        <article class="metric wide">
          <span>総ボリューム</span>
          <strong>{{ volume(data.summary.metrics.totalVolume) }}</strong>
          <small>前月比 {{ signedDiff(Math.round(data.summary.metrics.totalVolume), Math.round(data.summary.metrics.previousTotalVolume)) }}</small>
        </article>
      </div>

      <article class="advice-card">
        <div class="advice-head">
          <div>
            <h2>{{ data.adviceSource === 'ai' ? 'AIコーチの振り返り' : '今月の振り返り' }}</h2>
            <small v-if="data.generatedAt">生成済みの内容を表示中</small>
          </div>
          <button
            type="button"
            class="btn"
            :disabled="generating || !data.aiAvailable"
            @click="regenerate"
          >
            {{ generating ? '生成中…' : data.adviceSource === 'ai' ? '再生成' : 'AIで生成' }}
          </button>
        </div>
        <p v-if="data.warning" class="warn">{{ data.warning }}</p>
        <p class="overview">{{ data.advice.overview }}</p>
        <section>
          <h3>達成できたこと</h3>
          <p>{{ data.advice.achievements }}</p>
        </section>
        <section>
          <h3>改善できそうなこと</h3>
          <p>{{ data.advice.improvements }}</p>
        </section>
        <section>
          <h3>来月のアクション</h3>
          <p>{{ data.advice.nextActions }}</p>
        </section>
        <p class="disclaimer">記録に基づく一般的な振り返りです。医療上の助言ではありません。</p>
      </article>

      <article class="block">
        <h2>自己ベスト</h2>
        <ul v-if="data.summary.personalBests.length" class="plain-list">
          <li v-for="best in data.summary.personalBests" :key="`${best.exerciseName}-${best.metric}`">
            <strong>{{ best.exerciseName }}</strong>
            <span>{{ best.metric }} {{ best.value }}{{ best.metric === '最大重量' ? 'kg' : '回' }}</span>
          </li>
        </ul>
        <p v-else class="muted">この月に新しい自己ベストはありません。</p>
      </article>

      <article class="block">
        <h2>部位別</h2>
        <ul v-if="data.summary.bodyParts.length" class="plain-list">
          <li v-for="part in data.summary.bodyParts" :key="part.name">
            <span class="part-name"><i :style="{ background: part.color }" />{{ part.name }}</span>
            <span>{{ part.days }}日・{{ part.sets }}セット</span>
          </li>
        </ul>
        <p v-else class="muted">部位別の記録はありません。</p>
      </article>

      <article class="block">
        <h2>よく行った種目</h2>
        <ol v-if="data.summary.topExercises.length" class="ranking">
          <li v-for="exercise in data.summary.topExercises" :key="exercise.name">
            <strong>{{ exercise.name }}</strong><span>{{ exercise.days }}日・{{ exercise.sets }}セット</span>
          </li>
        </ol>
        <p v-else class="muted">種目の記録はありません。</p>
      </article>
    </template>
  </section>
</template>

<style scoped>
.page { display: flex; flex-direction: column; gap: 1rem; max-width: 760px; margin: 0 auto; }
.page-head h1 { margin: 0; font-size: 1.3rem; }
.page-head p { margin: 0.35rem 0 0; color: var(--muted); font-size: 0.85rem; }
.month-nav { display: grid; grid-template-columns: 3rem 1fr 3rem; align-items: center; gap: 0.6rem; text-align: center; }
.month-nav .btn { font-size: 1.25rem; padding: 0.35rem; }
.metric-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.7rem; }
.metric, .block, .advice-card { border: 1px solid var(--border); border-radius: 14px; background: var(--surface); padding: 1rem; }
.metric { display: flex; flex-direction: column; gap: 0.25rem; }
.metric.wide { grid-column: 1 / -1; }
.metric span, .metric small { color: var(--muted); font-size: 0.75rem; }
.metric strong { font-size: 1.35rem; }
.advice-card { display: flex; flex-direction: column; gap: 0.9rem; border-color: color-mix(in srgb, var(--accent) 40%, var(--border)); }
.advice-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.8rem; }
.advice-head h2, .block h2 { margin: 0; font-size: 1rem; }
.advice-head small { color: var(--muted); }
.advice-card section { padding-top: 0.8rem; border-top: 1px solid var(--border); }
.advice-card h3 { margin: 0 0 0.35rem; font-size: 0.9rem; color: var(--accent); }
.advice-card p { margin: 0; line-height: 1.7; font-size: 0.9rem; }
.advice-card .overview { font-weight: 600; }
.advice-card .disclaimer { color: var(--muted); font-size: 0.7rem; }
.plain-list, .ranking { margin: 0.8rem 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0.7rem; }
.ranking { counter-reset: rank; }
.ranking li { counter-increment: rank; }
.ranking li::before { content: counter(rank); color: var(--muted); width: 1.4rem; }
.plain-list li, .ranking li { display: flex; align-items: center; justify-content: space-between; gap: 0.7rem; font-size: 0.85rem; }
.plain-list li span:last-child, .ranking li span { color: var(--muted); text-align: right; }
.part-name { display: flex; align-items: center; gap: 0.45rem; color: var(--text) !important; }
.part-name i { width: 0.7rem; height: 0.7rem; border-radius: 50%; flex: none; }
.muted { color: var(--muted); margin: 0.8rem 0 0; font-size: 0.85rem; }
</style>
