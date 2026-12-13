/** Likes, coin spending, safety and checkout, shared by several screens. */
export function useActions() {
  const api = useApi();
  const ui = useUi();
  const { tr, local } = useSakan();

  /** Shows the current coin price, then runs the purchase. Returns null when nothing happened. */
  async function spend<T>(action: string, title: string, run: () => Promise<T>): Promise<T | null> {
    try {
      const wallet = await api.get('/coins/wallet');
      const cost = wallet.costs.find((c: any) => c.action === action)?.cost;
      if (cost == null) { ui.notify(tr('هذا الخيار غير متاح حالياً', 'Not available right now'), true); return null; }
      const ok = await ui.ask({
        title, confirmLabel: tr('تأكيد', 'Confirm'),
        message: tr(`سيتم خصم ${cost} عملة من رصيدك (رصيدك الآن ${wallet.balance}).`, `${cost} coins will be taken from your balance (you have ${wallet.balance}).`),
      });
      return ok ? await run() : null;
    } catch (e) { ui.fail(e); return null; }
  }

  async function afterLike(result: any) {
    if (!result) return;
    if (!result.matched) { ui.notify(tr('تم إرسال اهتمامك', 'Interest sent')); return; }
    const open = await ui.ask({
      title: tr('🎉 صار بينكم توافق!', '🎉 It’s a match!'),
      message: tr('يمكنكما الآن المحادثة.', 'You can chat now.'),
      confirmLabel: tr('افتح المحادثة', 'Open the chat'), cancelLabel: tr('لاحقاً', 'Later'),
    });
    if (open) await navigateTo(local('app/chats/' + result.conversationId));
  }

  /** Free like; when today's likes are used up, offers to pay with coins. */
  async function like(targetId: string) {
    let result: any = null;
    try {
      result = await api.post('/discovery/likes', { targetId });
    } catch (e: any) {
      if (e?.status !== 403) { ui.fail(e); return false; }
      result = await spend('extra_like', tr('انتهت اهتماماتك المجانية لليوم. إرسال اهتمام إضافي؟', 'Free likes used up today. Send an extra like?'),
        () => api.post('/discovery/likes', { targetId, useCoins: true, requestId: crypto.randomUUID() }));
    }
    await afterLike(result);
    return Boolean(result);
  }

  async function priorityLike(targetId: string) {
    const values = await ui.ask({
      title: tr('اهتمام مميز', 'Priority interest'),
      message: tr('يظهر اهتمامك أولاً مع رسالة قصيرة محترمة.', 'Your interest is shown first, with a short respectful note.'),
      fields: [{ name: 'note', type: 'textarea', maxlength: 280, label: tr('رسالة اختيارية', 'Optional note') }],
      confirmLabel: tr('متابعة', 'Continue'),
    });
    if (!values) return false;
    const note = values.note?.trim();
    const result = await spend('priority_like', tr('إرسال اهتمام مميز؟', 'Send priority interest?'),
      () => api.post('/coins/priority-like', { targetId, requestId: crypto.randomUUID(), ...(note ? { note } : {}) }));
    await afterLike(result);
    return Boolean(result);
  }

  /** Block or report. Returns true when something was recorded. */
  async function safety(targetId: string, name: string) {
    const reasons: [string, string, string][] = [
      ['harassment', 'إبلاغ: مضايقة', 'Report: harassment'], ['fake_profile', 'إبلاغ: حساب مزيف', 'Report: fake profile'],
      ['spam', 'إبلاغ: رسائل مزعجة', 'Report: spam'], ['underage', 'إبلاغ: قاصر', 'Report: underage'], ['other', 'إبلاغ: سبب آخر', 'Report: other'],
    ];
    const action = await ui.choose({
      title: tr(`الأمان — ${name}`, `Safety — ${name}`),
      options: [{ key: 'block', label: tr('حظر المستخدم', 'Block user'), icon: '⛔', danger: true },
        ...reasons.map(([key, ar, en]) => ({ key, label: tr(ar, en), icon: '🚩' }))],
    });
    if (!action) return false;
    if (action === 'block' && !await ui.ask({ title: tr(`حظر ${name}؟`, `Block ${name}?`), message: tr('لن يظهر أحدكما للآخر ولن تتمكنا من المحادثة.', 'You will no longer see each other or chat.'), confirmLabel: tr('حظر', 'Block'), danger: true })) return false;
    try {
      if (action === 'block') await api.post('/trust/block', { targetId });
      else await api.post('/trust/report', { targetId, reason: action });
      ui.notify(tr('تم تسجيل طلبك', 'Request recorded'));
      return true;
    } catch (e) { ui.fail(e); return false; }
  }

  /** Card checkout at the provider. The provider returns to the wallet with ?payment=ID. */
  async function checkout(body: Record<string, unknown>, providers: any[]) {
    const options = providers.flatMap(p => [
      { key: p.id + ':card', label: tr('بطاقة', 'Card') + (p.id === 'stripe' ? ' (Stripe)' : ' (HyperPay)'), icon: '💳' },
      ...(p.mada ? [{ key: p.id + ':mada', label: tr('بطاقة مدى', 'mada card'), icon: '💳' }] : []),
    ]);
    if (!options.length) { ui.notify(tr('الدفع غير متاح حالياً', 'Payments are not available yet'), true); return; }
    const picked = options.length > 1 ? await ui.choose({ title: tr('طريقة الدفع', 'Payment method'), options }) : options[0]!.key;
    if (!picked) return;
    const [provider, method] = picked.split(':');
    try {
      const r = await api.post('/payments/checkout', { ...body, provider, method, platform: 'web' });
      window.location.assign(r.redirectUrl);
    } catch (e) { ui.fail(e); }
  }

  return { spend, like, priorityLike, safety, checkout };
}
