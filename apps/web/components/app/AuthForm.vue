<script setup lang="ts">
const props = defineProps<{ mode: 'login' | 'signup' }>();
const { locale, local, tr } = useSakan();
const route = useRoute();
const auth = useAuth();
const signup = props.mode === 'signup';
const form = reactive({ id: '', password: '', repeat: '' });
const show = ref(false), busy = ref(false), error = ref(''), sent = ref(false), unconfirmed = ref(false), info = ref('');
/** Phone accounts (like the seeded admin) are stored as <digits>@phone.sakan.app. */
const email = () => /^\+?\d{9,15}$/.test(form.id.trim()) ? form.id.trim().replace('+', '') + '@phone.sakan.app' : form.id.trim();
const redirect = () => window.location.origin + local('login');
function message(e: any) {
  const m = String(e?.message || '');
  if (e?.code === 'invalid_credentials' || /invalid login/i.test(m)) return tr('البريد أو كلمة المرور غير صحيحة', 'Wrong email or password');
  if (e?.code === 'weak_password') return tr('كلمة المرور ضعيفة، اختر كلمة أقوى', 'Choose a stronger password');
  // Supabase's built-in mailer allows only a few messages per hour for the whole project.
  if (e?.code === 'over_email_send_rate_limit') return tr('تعذر إرسال رسالة التأكيد: خدمة البريد وصلت حدها المؤقت. ليست مشكلة في بياناتك، حاول بعد ساعة أو تواصل مع الإدارة.', 'We could not send the confirmation email: the mail service reached its temporary limit. Your details are fine; try again in an hour or contact support.');
  if (e?.status === 429) return tr('محاولات كثيرة، انتظر قليلاً ثم حاول', 'Too many attempts, wait a moment');
  if (e?.code === 'email_address_invalid') return tr('البريد الإلكتروني غير مقبول', 'This email address is not accepted');
  return m || tr('تعذر الاتصال بخدمة الدخول', 'Could not reach the sign-in service');
}
async function submit() {
  error.value = ''; info.value = ''; unconfirmed.value = false;
  if (signup && form.password !== form.repeat) { error.value = tr('كلمتا المرور غير متطابقتين', 'Passwords do not match'); return; }
  busy.value = true;
  try {
    const client = await auth.client();
    const { data, error: failed } = signup
      ? await client.auth.signUp({ email: email(), password: form.password, options: { emailRedirectTo: redirect() } })
      : await client.auth.signInWithPassword({ email: email(), password: form.password });
    if (failed) {
      if ((failed as any).code === 'email_not_confirmed') { unconfirmed.value = true; error.value = tr('أكّد بريدك الإلكتروني أولاً من الرسالة التي وصلتك', 'Confirm your email first using the message we sent'); return; }
      throw failed;
    }
    if (signup && !data.session) { sent.value = true; return; }
    const next = String(route.query.next || '');
    await navigateTo(next.startsWith(`/${locale.value}/app`) ? next : local('app'));
  } catch (e) { error.value = message(e); } finally { busy.value = false; }
}
async function resend() {
  try {
    const { error: failed } = await (await auth.client()).auth.resend({ type: 'signup', email: email(), options: { emailRedirectTo: redirect() } });
    if (failed) throw failed;
    info.value = tr('أرسلنا رسالة التأكيد مرة أخرى', 'Confirmation email sent again');
  } catch (e) { error.value = message(e); }
}
</script>
<template>
  <SiteShell>
    <section class="section container auth">
      <div v-if="sent" class="card form" role="status">
        <h1>{{ tr('تفقّد بريدك', 'Check your email') }}</h1>
        <p>{{ tr(`إذا كان ${form.id} غير مسجل من قبل فقد أرسلنا إليه رابط التأكيد. افتح الرابط ثم سجّل الدخول.`, `If ${form.id} was not already registered, we sent it a confirmation link. Open it, then sign in.`) }}</p>
        <NuxtLink class="btn" :to="local('login')">{{ tr('تسجيل الدخول', 'Sign in') }}</NuxtLink>
      </div>
      <form v-else class="card form" @submit.prevent="submit">
        <h1>{{ signup ? tr('ابدأ رحلتك', 'Start your journey') : tr('أهلاً بعودتك', 'Welcome back') }}</h1>
        <p v-if="!auth.configured" class="notice error" role="alert">{{ tr('إعدادات الدخول غير مكتملة على الموقع.', 'Sign-in is not configured on this site.') }}</p>
        <label class="field"><span>{{ signup ? tr('البريد الإلكتروني', 'Email') : tr('البريد الإلكتروني أو رقم الجوال', 'Email or mobile number') }}</span>
          <input v-model="form.id" class="input" dir="ltr" :type="signup ? 'email' : 'text'" required autocomplete="username"></label>
        <label class="field"><span>{{ tr('كلمة المرور', 'Password') }}</span>
          <input v-model="form.password" class="input" dir="ltr" :type="show ? 'text' : 'password'" required :minlength="signup ? 6 : undefined" :autocomplete="signup ? 'new-password' : 'current-password'"></label>
        <label v-if="signup" class="field"><span>{{ tr('تأكيد كلمة المرور', 'Repeat password') }}</span>
          <input v-model="form.repeat" class="input" dir="ltr" :type="show ? 'text' : 'password'" required autocomplete="new-password"></label>
        <label class="check"><input v-model="show" type="checkbox">{{ tr('إظهار كلمة المرور', 'Show password') }}</label>
        <p v-if="error" class="notice error" role="alert">{{ error }}</p>
        <p v-if="info" class="notice" role="status">{{ info }}</p>
        <button v-if="unconfirmed" type="button" class="btn btn-sm btn-outline" @click="resend">{{ tr('أعد إرسال رسالة التأكيد', 'Resend confirmation email') }}</button>
        <button type="submit" class="btn" :disabled="busy || !auth.configured">{{ busy ? '…' : signup ? tr('إنشاء حساب', 'Create account') : tr('تسجيل الدخول', 'Sign in') }}</button>
        <NuxtLink class="alt" :to="local(signup ? 'login' : 'signup')">{{ signup ? tr('لديك حساب؟ تسجيل الدخول', 'Already registered? Sign in') : tr('ليس لديك حساب؟ سجل الآن', 'New here? Register') }}</NuxtLink>
        <p class="muted small">{{ tr('للبالغين 18+ فقط. لا تشارك معلوماتك الخاصة أو ترسل المال لأي شخص.', 'Adults 18+ only. Keep personal information private and never send money to another user.') }}</p>
      </form>
    </section>
  </SiteShell>
</template>
