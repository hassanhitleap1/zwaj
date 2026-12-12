<script setup lang="ts">
// Daily rewards, daily picks and reminders: settings and today's numbers.
const props = defineProps<{ ar: boolean; call: (path: string, body?: Record<string, unknown>, method?: 'GET' | 'POST' | 'PUT') => Promise<any> }>();
const t = (a: string, e: string) => props.ar ? a : e;
const data = ref<any>(null), busy = ref(false), error = ref(''), success = ref('');
const form = reactive({ checkinCoins: 2, streakBonusEvery: 7, streakBonusCoins: 5, dailyPicks: 5, remindersEnabled: true, reminderAfterHours: 24, maxRemindersPerDay: 2 });
const err = (e: any) => String(e?.data?.issues?.map?.((i: any) => `${i.path}: ${i.message}`).join(' · ') || e?.data?.message || e?.message || e);
async function load() {
  error.value = '';
  try {
    data.value = await props.call('/engagement');
    const s = data.value.settings;
    Object.assign(form, { checkinCoins: s.checkin_coins, streakBonusEvery: s.streak_bonus_every, streakBonusCoins: s.streak_bonus_coins, dailyPicks: s.daily_picks,
      remindersEnabled: s.reminders_enabled, reminderAfterHours: s.reminder_after_hours, maxRemindersPerDay: s.max_reminders_per_day });
  } catch (e) { error.value = err(e); }
}
onMounted(load);
async function save() {
  busy.value = true; error.value = ''; success.value = '';
  try { await props.call('/engagement', { ...form }, 'PUT'); success.value = t('تم الحفظ', 'Saved'); await load(); }
  catch (e) { error.value = err(e); } finally { busy.value = false; }
}
const stats = [
  ['checkins_today', 'تسجيلات الحضور اليوم', 'Check-ins today'],
  ['checkins_yesterday', 'تسجيلات الحضور أمس', 'Check-ins yesterday'],
  ['streaks_7_plus', 'سلاسل 7 أيام فأكثر', 'Streaks of 7+ days'],
  ['picks_today', 'اختيارات اليوم المعروضة', 'Daily picks served today'],
  ['reminders_24h', 'تذكيرات آخر 24 ساعة', 'Reminders in 24h'],
];
</script>
<template>
  <div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="success" class="success" role="status">{{ success }}</p>
    <section v-if="data" class="metrics">
      <div v-for="s in stats" :key="s[0]" class="card"><small>{{ t(s[1]!, s[2]!) }}</small><strong>{{ data.stats[s[0]!] ?? '—' }}</strong></div>
    </section>
    <section class="card">
      <h2>{{ t('مكافأة الحضور اليومي', 'Daily check-in reward') }}</h2>
      <p class="subtle">{{ t('يحصل العضو على عملات مرة واحدة يومياً حسب توقيته، مع مكافأة إضافية عند إكمال سلسلة أيام متتالية.', 'Members earn coins once per day in their own time zone, plus a bonus for consecutive days.') }}</p>
      <div class="grid">
        <label>{{ t('عملات يومية', 'Coins per day') }}<input v-model.number="form.checkinCoins" type="number" min="0" max="100" /></label>
        <label>{{ t('مكافأة كل (أيام متتالية)', 'Bonus every (days in a row)') }}<input v-model.number="form.streakBonusEvery" type="number" min="2" max="60" /></label>
        <label>{{ t('عملات المكافأة', 'Bonus coins') }}<input v-model.number="form.streakBonusCoins" type="number" min="0" max="1000" /></label>
        <label>{{ t('عدد اختيارات اليوم', 'Daily picks per member') }}<input v-model.number="form.dailyPicks" type="number" min="1" max="20" /></label>
      </div>
    </section>
    <section class="card">
      <h2>{{ t('التذكيرات', 'Reminders') }}</h2>
      <p class="subtle">{{ t('تذكير فقط عند وجود توافق بلا رسائل أو رسالة بانتظار الرد. يحترم إعدادات العضو وساعات الهدوء.', 'Only for a match with no messages or a message waiting for a reply. Respects member settings and quiet hours.') }}</p>
      <div class="grid">
        <label class="check"><input v-model="form.remindersEnabled" type="checkbox" />{{ t('تفعيل التذكيرات', 'Reminders on') }}</label>
        <label>{{ t('بعد (ساعات)', 'After (hours)') }}<input v-model.number="form.reminderAfterHours" type="number" min="2" max="168" /></label>
        <label>{{ t('حد أقصى يومياً لكل عضو', 'Max per member per day') }}<input v-model.number="form.maxRemindersPerDay" type="number" min="0" max="5" /></label>
      </div>
      <div class="actions"><button :disabled="busy" @click="save">{{ t('حفظ', 'Save') }}</button></div>
    </section>
  </div>
</template>
<style scoped>
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; align-items: end; }
</style>
