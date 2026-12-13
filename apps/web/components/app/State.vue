<script setup lang="ts">
defineProps<{ loading: boolean; error: string; hasData: boolean }>();
defineEmits<{ retry: [] }>();
const { tr } = useSakan();
</script>
<template>
  <div v-if="error" class="notice error" role="alert">
    <span>{{ error }}</span>
    <button type="button" class="btn btn-sm btn-outline" @click="$emit('retry')">{{ tr('إعادة المحاولة', 'Retry') }}</button>
  </div>
  <div v-if="loading && !hasData" class="loading" role="status"><span class="spinner" aria-hidden="true" />{{ tr('جارٍ التحميل…', 'Loading…') }}</div>
  <slot v-else-if="hasData" />
</template>
