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
  heightCm: p?.height_cm ?? null, weightKg: p?.weight_kg ?? null,
  profession: p?.profession ?? '', nationality: p?.nationality ?? '',
  educationLevel: p?.education_level ?? '', marriageType: p?.marriage_type ?? '',
  acceptsPolygamy: p?.accepts_polygamy ?? '', hijabPreference: p?.hijab_preference ?? '',
  religion: p?.religion ?? '',

});
const yearsAgo = (n: number) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString().slice(0, 10); };
const busy = ref(false);
async function save() {
  busy.value = true;
  try {
    await api.put('/profiles/me', {
      ...form,
      heightCm: form.heightCm === null || form.heightCm === '' ? null : Number(form.heightCm),
      weightKg: form.weightKg === null || form.weightKg === '' ? null : Number(form.weightKg),
      nationality: form.nationality || null, profession: form.profession || null,
      educationLevel: form.educationLevel || null, marriageType: form.marriageType || null,
      acceptsPolygamy: form.acceptsPolygamy || null,
      hijabPreference: form.gender === 'female' ? (form.hijabPreference || null) : null,
      religion: form.religion || null,
      interests: form.interests.split(/[,،]/).map((s: string) => s.trim()).filter(Boolean).slice(0, 15)
    });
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

    <section class="profile-extra">
      <h2>{{ tr('تفاصيل إضافية (اختيارية)', 'Additional profile details (optional)') }}</h2>
      <p class="muted">{{ tr('تساعدك هذه الإجابات في التعبير عن نفسك. لا تُعرض للآخرين تلقائياً، ويمكن تركها فارغة.', 'These details are optional and are not automatically displayed to others.') }}</p>
      <div class="two">
        <label class="field"><span>{{ tr('الطول (سم)', 'Height (cm)') }}</span><input v-model="form.heightCm" type="number" min="100" max="230" class="input"></label>
        <label class="field"><span>{{ tr('الوزن (كغ)', 'Weight (kg)') }}</span><input v-model="form.weightKg" type="number" min="30" max="300" class="input"></label>
      </div>
      <div class="two">
        <label class="field"><span>{{ tr('المهنة', 'Profession') }}</span><input v-model.trim="form.profession" class="input" maxlength="100"></label>
        <label class="field"><span>{{ tr('الجنسية', 'Nationality') }}</span><select v-model="form.nationality" class="input"><option value="">{{ tr('لا أرغب بالتحديد', 'Prefer not to say') }}</option><option v-for="c in countries" :key="c" :value="c">{{ name(countryNames, c) }}</option></select></label>
      </div>
      <div class="two">
        <label class="field"><span>{{ tr('المستوى التعليمي', 'Education') }}</span><select v-model="form.educationLevel" class="input">
          <option value="">{{ tr('غير محدد', 'Not specified') }}</option>
          <option value="secondary">{{ tr('ثانوي', 'Secondary') }}</option><option value="diploma">{{ tr('دبلوم', 'Diploma') }}</option><option value="bachelor">{{ tr('بكالوريوس', 'Bachelor') }}</option><option value="master">{{ tr('ماجستير', 'Master') }}</option><option value="doctorate">{{ tr('دكتوراه', 'Doctorate') }}</option><option value="other">{{ tr('أخرى', 'Other') }}</option>
        </select></label>
        <label class="field"><span>{{ tr('نوع الزواج المفضل', 'Preferred marriage arrangement') }}</span><select v-model="form.marriageType" class="input"><option value="">{{ tr('غير محدد', 'Not specified') }}</option><option value="traditional">{{ tr('تقليدي', 'Traditional') }}</option><option value="special_conditions">{{ tr('بشروط متفق عليها', 'Mutually agreed conditions') }}</option><option value="discuss">{{ tr('أفضل النقاش', 'Open to discussion') }}</option></select></label>
      </div>
      <div class="two">
        <label class="field"><span>{{ tr('الموقف من التعدد', 'Polygamy preference') }}</span><select v-model="form.acceptsPolygamy" class="input"><option value="">{{ tr('غير محدد', 'Not specified') }}</option><option value="yes">{{ tr('موافق', 'Accept') }}</option><option value="no">{{ tr('غير موافق', 'Do not accept') }}</option><option value="discuss">{{ tr('أفضّل النقاش', 'Prefer to discuss') }}</option></select></label>
        <label v-if="form.gender==='female'" class="field"><span>{{ tr('الحجاب (اختياري)', 'Hijab (optional)') }}</span><select v-model="form.hijabPreference" class="input"><option value="">{{ tr('غير محدد', 'Not specified') }}</option><option value="wears">{{ tr('محجبة', 'Wears hijab') }}</option><option value="does_not_wear">{{ tr('غير محجبة', 'Does not wear hijab') }}</option><option value="prefer_not_to_say">{{ tr('أفضل عدم الإجابة', 'Prefer not to say') }}</option></select></label>
      </div>
      <label class="field"><span>{{ tr('الديانة (اختياري وحساس)', 'Religion (optional, sensitive)') }}</span><input v-model.trim="form.religion" class="input" maxlength="40"></label>
    </section>
    <label class="field"><span>{{ tr('نبذة عنك', 'About you') }}</span><textarea v-model="form.bio" class="input" rows="4" maxlength="1000" /></label>
    <label class="field"><span>{{ tr('أهدافك من الزواج', 'Marriage goals') }}</span><textarea v-model="form.goals" class="input" rows="2" maxlength="500" /></label>
    <label class="field"><span>{{ tr('اهتماماتك (افصل بفاصلة)', 'Interests (comma separated)') }}</span><input v-model="form.interests" class="input"></label>
    <label class="check"><input v-model="form.visible" type="checkbox">{{ tr('إظهار حسابي في الترشيحات', 'Show my profile in discovery') }}</label>
    <button type="submit" class="btn" :disabled="busy">{{ busy ? tr('جارٍ الحفظ…', 'Saving…') : tr('حفظ ومتابعة', 'Save and continue') }}</button>
  </form>
</template>

<style scoped>.profile-extra{border:1px solid #e4d7e7;background:#fffafd;border-radius:20px;padding:20px;display:grid;gap:16px;margin:12px 0}.profile-extra h2{margin:0;color:#592352}.profile-extra .two{gap:14px}@media(max-width:640px){.profile-extra{padding:14px}}</style>
