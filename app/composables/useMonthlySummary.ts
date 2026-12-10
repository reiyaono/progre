import type { MonthlyResponse } from '#shared/types/api'

export function useMonthlySummary(month: Ref<string>) {
  const url = computed(() => `/api/monthly/${month.value}`)
  const { data, pending, error, refresh } = useFetch<MonthlyResponse>(url, {
    lazy: true,
  })
  const generating = ref(false)

  async function generate(force = false) {
    generating.value = true
    try {
      data.value = await $fetch<MonthlyResponse>(`/api/monthly/${month.value}/advice`, {
        method: 'POST',
        body: { force },
      })
    } finally {
      generating.value = false
    }
  }

  return { data, pending, error, generating, generate, refresh }
}
