<script setup lang="ts">
const { tr } = useSakan();
const api = useApi();
const ui = useUi();
const { data, error, loading, reload } = useLoad(() => api.get('/photos/me'));
const busy = ref(false);
async function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  busy.value = true;
  try {
    let encoded: string;
    try { encoded = await preparePhoto(file); }
    catch { throw new Error(tr('الملف ليس صورة مدعومة أو حجمه كبير جداً', 'This file is not a supported image or is too large')); }
    const r = await api.put('/photos/me', { data: encoded });
    data.value.photo = r.photo;
    ui.notify(tr('تم حفظ الصورة', 'Photo saved'));
  } catch (e) { ui.fail(e); }
  busy.value = false;
}
async function remove() {
  if (!await ui.ask({ title: tr('حذف الصورة؟', 'Delete photo?'), confirmLabel: tr('حذف', 'Delete'), danger: true })) return;
  try { await api.del('/photos/me'); data.value.photo = null; } catch (e) { ui.fail(e); }
}
async function share(event: Event) {
  const box = event.target as HTMLInputElement;
  const visibility = box.checked ? 'matches' : 'private';
  try { await api.post('/profiles/photo-visibility', { visibility }); data.value.visibility = visibility; }
  catch (e) { box.checked = !box.checked; ui.fail(e); }
}
</script>
<template>
  <div class="stack">
    <h1>{{ tr('خصوصية الصورة', 'Photo privacy') }}</h1>
    <AppState :loading="loading" :error="error" :has-data="!!data" @retry="reload">
      <div class="card form center">
        <img v-if="data.photo" :src="data.photo" class="portrait" :alt="tr('صورتك الشخصية', 'Your profile photo')">
        <span v-else class="portrait placeholder" aria-hidden="true">👤</span>
        <p class="muted">{{ tr('الصورة خاصة افتراضياً. يمكنك اختيار مشاركتها مع الأشخاص الذين حصل معهم توافق متبادل فقط. تذكّر أنه لا يمكن منع حفظ الصورة خارج التطبيق.', 'Your photo is private by default. You may choose to share it only with mutual matches. Remember that saving an image outside the app cannot be prevented.') }}</p>
        <label class="btn file" :class="{ disabled: busy }">{{ busy ? tr('جارٍ الرفع…', 'Uploading…') : tr('اختيار صورة', 'Choose photo') }}
          <input type="file" accept="image/*" class="sr-only" :disabled="busy" @change="upload"></label>
        <button v-if="data.photo" type="button" class="btn btn-sm btn-outline" @click="remove">{{ tr('حذف الصورة', 'Delete photo') }}</button>
        <label class="check"><input type="checkbox" :checked="data.visibility === 'matches'" @change="share">{{ tr('مشاركة الصورة مع التوافقات المتبادلة', 'Share with mutual matches') }}</label>
      </div>
    </AppState>
  </div>
</template>
