<script setup lang="ts">
const { locale, tr } = useSakan();
const api = useApi();
const ui = useUi();
const me = useState<any>('me');
const saved = me.value.preferences || {};
const form = reactive({ minAge: saved.min_age ?? 18, maxAge: saved.max_age ?? 65, countries: [...(saved.countries || [])] as string[] });
const busy = ref(false);
async function save() {
  if (form.minAge > form.maxAge) { ui.notify(tr('أقل عمر يجب ألا يزيد عن أكبر عمر', 'Minimum age cannot exceed maximum age'), true); return; }
  busy.value = true;
  try {
    const r = await api.put('/profiles/preferences', form);
    me.value = { ...me.value, preferences: r.preferences };
    ui.notify(tr('تم حفظ التفضيلات', 'Preferences saved'));
  } catch (e) { ui.fail(e); }
  busy.value = false;
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('التفضيلات', 'Preferences') }}</h1>
    <form class="card form" @submit.prevent="save">
      <div class="two">
        <label class="field"><span>{{ tr('العمر من', 'Age from') }}</span><input v-model.number="form.minAge" type="number" class="input" min="18" max="100" required></label>
        <label class="field"><span>{{ tr('إلى', 'to') }}</span><input v-model.number="form.maxAge" type="number" class="input" min="18" max="100" required></label>
      </div>
      <fieldset>
        <legend>{{ tr('الدول', 'Countries') }}</legend>
        <p class="muted small">{{ tr('اتركها فارغة لتشمل جميع الدول.', 'Leave empty to include all countries.') }}</p>
        <label v-for="c in countries" :key="c" class="check"><input v-model="form.countries" type="checkbox" :value="c">{{ countryNames[c]![locale === 'ar' ? 0 : 1] }}</label>
      </fieldset>
      <button type="submit" class="btn" :disabled="busy">{{ tr('حفظ التفضيلات', 'Save preferences') }}</button>
    </form>
  </div>
</template>
