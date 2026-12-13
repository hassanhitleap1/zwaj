export const countries = ['JO', 'SA', 'AE'] as const;
export const countryNames: Record<string, [string, string]> = { JO: ['الأردن', 'Jordan'], SA: ['السعودية', 'Saudi Arabia'], AE: ['الإمارات', 'UAE'] };
export const maritalNames: Record<string, [string, string]> = { single: ['أعزب / عزباء', 'Single'], divorced: ['مطلق / مطلقة', 'Divorced'], widowed: ['أرمل / أرملة', 'Widowed'], other: ['أخرى', 'Other'] };
export const costNames: Record<string, [string, string]> = {
  priority_like: ['اهتمام مميز مع رسالة', 'Priority interest with a note'], extra_like: ['اهتمام إضافي بعد الحد اليومي', 'Extra like after the daily limit'],
  boost: ['تعزيز الظهور 30 دقيقة', 'Boost for 30 minutes'], reveal_likes_day: ['معرفة المعجبين ليوم', 'See who liked you for a day'],
};
export const ledgerNames: Record<string, [string, string]> = {
  purchase: ['شراء عملات', 'Coins bought'], plan_grant: ['عملات العضوية', 'Membership coins'], checkin: ['مكافأة الحضور اليومي', 'Daily check-in'],
  gift: ['هدية مرسلة', 'Gift sent'], admin_adjust: ['تعديل من الدعم', 'Support adjustment'], refund: ['استرجاع', 'Refund'],
};
export const payoutNames: Record<string, [string, string]> = { cliq: ['كليك', 'CliQ'], zaincash: ['زين كاش', 'Zain Cash'], orange_money: ['أورنج موني', 'Orange Money'] };
export const statusNames: Record<string, [string, string]> = {
  pending: ['قيد المراجعة', 'Pending'], approved: ['مقبول', 'Approved'], rejected: ['مرفوض', 'Rejected'],
  cancelled: ['ملغى', 'Cancelled'], paid: ['تم الدفع', 'Paid'],
};
export const formatMinor = (minor: unknown, digits: unknown, currency: string) => {
  const d = Number(digits ?? 2);
  return `${(Number(minor ?? 0) / 10 ** d).toFixed(d)} ${currency}`;
};
export const jod = (fils: unknown) => formatMinor(fils, 3, 'JOD');
export const formatDate = (value: string, locale: string, time = true) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-JO-u-nu-latn' : 'en-GB', { dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}) }).format(new Date(value));
