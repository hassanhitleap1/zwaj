export class ApiError extends Error {
  /** `code` is the API's own English message, for screens that react to a specific refusal. */
  constructor(public status: number, message: string, public code = '') { super(message); }
}

/** Arabic for the API's English messages; unknown ones fall back to a status message. */
const arabic: Record<string, string> = {
  'Invalid input': 'تأكد من البيانات المدخلة',
  'Profile unavailable': 'هذا الملف غير متاح',
  'Daily interest limit reached': 'انتهت اهتماماتك المجانية لليوم',
  'Priority interest already sent': 'سبق أن أرسلت اهتماماً مميزاً',
  'Boost already active': 'التعزيز مفعّل حالياً',
  'No boosts available': 'لا توجد تعزيزات متبقية',
  'Complete or reactivate your profile first': 'أكمل ملفك أو أعد تفعيله أولاً',
  'Suspended account or identity field change requires support': 'الحساب موقوف، أو تعديل بيانات الهوية يحتاج الدعم',
  'Phone numbers are not allowed': 'ممنوع إرسال أرقام الهاتف، لا بالأرقام ولا بالكلمات',
  'Social media accounts are not allowed': 'ممنوع تبادل حسابات السوشيال ميديا (سناب، انستغرام، فيسبوك، واتساب…)',
  'Links are not allowed': 'ممنوع إرسال الروابط',
  'New member message limit reached': 'حسابك جديد: يمكنك إرسال 5 رسائل فقط في كل محادثة خلال أول 7 أيام',
  'Daily message limit reached': 'وصلت حد رسائلك اليومي. بتقدر ترسل أكثر بعضوية أعلى أو غداً.',
  'Conversation unavailable': 'المحادثة غير متاحة',
  'Not enough coins': 'رصيد العملات غير كافٍ. يمكنك شراء عملات من المحفظة.',
  'Gifts need purchased coins': 'تحتاج عملات مشتراة لإرسال الهدية',
  'Gifts are not available': 'الهدايا غير متاحة حالياً',
  'This option is not available right now': 'هذا الخيار غير متاح حالياً',
  'Your current membership is still active': 'عضويتك الحالية ما زالت فعّالة',
  'An existing request is pending': 'لديك طلب قيد المراجعة',
  'Plan unavailable in your country': 'الخطة غير متاحة في بلدك',
  'Already verified': 'حسابك موثق مسبقاً',
  'Payments are not configured yet': 'الدفع غير مفعّل بعد',
  'This payment method is not available': 'طريقة الدفع غير متاحة',
  'Withdrawal not allowed': 'السحب غير مسموح حالياً',
  'Below the minimum withdrawal': 'المبلغ أقل من الحد الأدنى للسحب',
  'Add this payout method in settings first': 'أضف طريقة الاستلام أولاً',
  'You already have a withdrawal waiting': 'لديك طلب سحب قيد الانتظار',
  'Not enough available balance': 'الرصيد المتاح غير كافٍ',
  'Enter your CliQ alias or Jordanian mobile number': 'أدخل اسم كليك أو رقم جوال أردني',
  'Enter the Jordanian mobile number of your wallet': 'أدخل رقم الجوال الأردني للمحفظة',
  'Upload a JPEG image under 90KB': 'تعذر حفظ الصورة، جرّب صورة أخرى',
};

export function useApi() {
  const config = useRuntimeConfig();
  const auth = useAuth();
  const { tr, local } = useSakan();

  function describe(status: number, message: string) {
    const generic = status === 429 ? tr('طلبات كثيرة، انتظر دقيقة ثم حاول', 'Too many requests, try again in a minute')
      : status === 401 ? tr('انتهت الجلسة، سجّل الدخول من جديد', 'Your session ended, sign in again')
      : tr('تعذر تنفيذ الطلب', 'The request could not be completed');
    return tr(arabic[message] || generic, message || generic);
  }

  async function request<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const session = await auth.session();
    if (!session) {
      await navigateTo(local('login'));
      throw new ApiError(401, describe(401, ''));
    }
    let response: Response;
    try {
      response = await fetch(new URL('/api/v1' + path, String(config.public.apiUrl)), {
        method,
        headers: { authorization: 'Bearer ' + session.access_token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ApiError(0, tr('تعذر الاتصال بالخادم', 'Cannot reach the server'));
    }
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401) { await auth.signOut(); await navigateTo(local('login')); }
      const code = String(result?.message || '');
      throw new ApiError(response.status, describe(response.status, code), code);
    }
    return result as T;
  }
  return {
    get: <T = any>(path: string) => request<T>(path),
    post: <T = any>(path: string, body: unknown = {}) => request<T>(path, 'POST', body),
    put: <T = any>(path: string, body: unknown) => request<T>(path, 'PUT', body),
    del: <T = any>(path: string) => request<T>(path, 'DELETE'),
  };
}
