<script setup lang="ts">
const props = defineProps<{ profile?: any }>();
const emit = defineEmits<{ saved: [] }>();
const { locale, tr } = useSakan();
const api = useApi();
const ui = useUi();
const name = (map: Record<string, [string, string]>, key: string) => map[key]![locale.value === 'ar' ? 0 : 1];
const p = props.profile;
const form = reactive({
  displayName: p?.display_name || '', birthDate: String(p?.birth_date || '').slice(0, 10), gender: p?.gender || 'male',
  country: p?.country || 'JO', city: p?.city || '', maritalStatus: p?.marital_status || 'single', bio: p?.bio || '',
  goals: p?.goals || '', interests: (p?.interests || []).join('، '), visible: p ? Boolean(p.visible) : true,
});
const yearsAgo = (n: number) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString().slice(0, 10); };
const busy = ref(false);
async function save() {
  busy.value = true;
  try {
    await api.put('/profiles/me', { ...form, interests: form.interests.split(/[,،]/).map((s: string) => s.trim()).filter(Boolean).slice(0, 15) });
    ui.notify(tr('تم حفظ ملفك', 'Profile saved'));
    emit('saved');
  } catch (e) { ui.fail(e); } finally { busy.value = false; }
}
</script>
<template>
  <form class="card form" @submit.prevent="save">
    <p class="muted">{{ tr('معلوماتك تُستخدم لترشيح أشخاص مناسبين. لا يتم عرض تاريخ ميلادك الكامل.', 'Your details improve recommendations. Your full date of birth stays private.') }}</p>
    <label class="field"><span>{{ tr('الاسم المعروض', 'Display name') }}</span>
      <input v-model.trim="form.displayName" class="input" required minlength="2" maxlength="60" autocomplete="nickname"></label>
    <div class="two">
      <label class="field"><span>{{ tr('تاريخ الميلاد', 'Date of birth') }}</span>
        <input v-model="form.birthDate" type="date" class="input" required :min="yearsAgo(100)" :max="yearsAgo(18)" :disabled="!!profile"></label>
      <label class="field"><span>{{ tr('الجنس', 'Gender') }}</span>
        <select v-model="form.gender" class="input" :disabled="!!profile">
          <option value="male">{{ tr('ذكر', 'Male') }}</option><option value="female">{{ tr('أنثى', 'Female') }}</option>
        </select></label>
    </div>
    <small v-if="!profile" class="muted">{{ tr('تأكد من تاريخ الميلاد والجنس: لا يمكن تعديلهما لاحقاً إلا عبر الدعم.', 'Check your date of birth and gender: only support can change them later.') }}</small>
    <div class="two">
      <label class="field"><span>{{ tr('الدولة', 'Country') }}</span>
        <select v-model="form.country" class="input"><option v-for="c in countries" :key="c" :value="c">{{ name(countryNames, c) }}</option></select></label>
      <label class="field"><span>{{ tr('المدينة', 'City') }}</span>
        <input v-model.trim="form.city" class="input" required maxlength="80" autocomplete="address-level2"></label>
    </div>
    <label class="field"><span>{{ tr('الحالة الاجتماعية', 'Marital status') }}</span>
      <select v-model="form.maritalStatus" class="input"><option v-for="(_, key) in maritalNames" :key="key" :value="key">{{ name(maritalNames, String(key)) }}</option></select></label>
    <label class="field"><span>{{ tr('نبذة عنك', 'About you') }}</span><textarea v-model="form.bio" class="input" rows="4" maxlength="1000" /></label>
    <label class="field"><span>{{ tr('أهدافك من الزواج', 'Marriage goals') }}</span><textarea v-model="form.goals" class="input" rows="2" maxlength="500" /></label>
    <label class="field"><span>{{ tr('اهتماماتك (افصل بفاصلة)', 'Interests (comma separated)') }}</span><input v-model="form.interests" class="input"></label>
    <label class="check"><input v-model="form.visible" type="checkbox">{{ tr('إظهار حسابي في الترشيحات', 'Show my profile in discovery') }}</label>
    <button type="submit" class="btn" :disabled="busy">{{ busy ? tr('جارٍ الحفظ…', 'Saving…') : tr('حفظ ومتابعة', 'Save and continue') }}</button>
  </form>
</template>
