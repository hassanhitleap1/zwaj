/** Loading / error / data state for a screen, loaded on mount. A reload keeps the old data visible. */
export function useLoad(fn: () => Promise<any>) {
  const data = ref<any>(null);
  const error = ref('');
  const loading = ref(true);
  async function reload() {
    loading.value = true;
    try {
      data.value = await fn();
      error.value = '';
    } catch (e: any) {
      error.value = e?.message || String(e);
    } finally {
      loading.value = false;
    }
  }
  onMounted(reload);
  return { data, error, loading, reload };
}

/** Runs fn every `ms` while the tab is visible (the API has no realtime channel). */
export function usePoll(fn: () => unknown, ms: number) {
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => { if (!document.hidden) fn(); };
  onMounted(() => { timer = setInterval(tick, ms); document.addEventListener('visibilitychange', tick); });
  onBeforeUnmount(() => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); });
}
