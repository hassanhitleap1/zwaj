<script setup lang="ts">
const { dialog, toast, close } = useUi();
const { tr } = useSakan();
const el = ref<HTMLDialogElement>();
const values = reactive<Record<string, string>>({});
watch(dialog, async spec => {
  for (const key of Object.keys(values)) delete values[key];
  for (const f of spec?.fields || []) values[f.name] = f.value ?? f.options?.[0]?.value ?? '';
  await nextTick();
  if (spec && !el.value?.open) el.value?.showModal();
  if (!spec) el.value?.close();
});
</script>
<template>
  <dialog ref="el" class="modal" aria-labelledby="dialog-title" @cancel.prevent="close(null)">
    <form v-if="dialog" @submit.prevent="close({ ...values })">
      <h2 id="dialog-title">{{ dialog.title }}</h2>
      <p v-if="dialog.message" class="muted">{{ dialog.message }}</p>
      <img v-if="dialog.image" :src="dialog.image" :alt="dialog.title" class="modal-image">
      <label v-for="f in dialog.fields" :key="f.name" class="field">
        <span>{{ f.label }}</span>
        <textarea v-if="f.type === 'textarea'" v-model="values[f.name]" class="input" rows="3" :maxlength="f.maxlength" />
        <select v-else-if="f.type === 'select'" v-model="values[f.name]" class="input">
          <option v-for="o in f.options" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
        <input v-else v-model="values[f.name]" class="input" :inputmode="f.type === 'decimal' ? 'decimal' : 'text'" :maxlength="f.maxlength">
        <small v-if="f.help" class="muted">{{ f.help }}</small>
      </label>
      <div v-if="dialog.options" class="options">
        <button v-for="o in dialog.options" :key="o.key" type="button" class="option" :class="{ danger: o.danger }" @click="close(o.key)">
          <span v-if="o.icon" aria-hidden="true">{{ o.icon }}</span>
          <span>{{ o.label }}<small v-if="o.hint" class="muted">{{ o.hint }}</small></span>
        </button>
      </div>
      <div class="actions">
        <button v-if="!dialog.options && !dialog.hideConfirm" type="submit" class="btn btn-sm" :class="{ 'btn-danger': dialog.danger }">{{ dialog.confirmLabel || tr('تم', 'OK') }}</button>
        <button type="button" class="btn btn-sm btn-outline" @click="close(null)">{{ dialog.cancelLabel || tr('إلغاء', 'Cancel') }}</button>
      </div>
    </form>
  </dialog>
  <div class="toast-wrap" role="status" aria-live="polite">
    <div v-if="toast" class="toast" :class="{ error: toast.error }">{{ toast.text }}</div>
  </div>
</template>
