import { Injectable, BadGatewayException, BadRequestException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

export type Checkout = { id: string; amount_minor: number; currency: string; minor_digits: number; description: string };
export type Verified = { paid: boolean; pending: boolean; amountMinor: number | null; currency: string | null; code: string };

const HYPERPAY_BASE = { test: 'https://eu-test.oppwa.com', live: 'https://eu-prod.oppwa.com' } as const;
// HyperPay result codes, per their published "successfully processed" and "pending" patterns.
const HYPERPAY_SUCCESS = /^(000\.000\.|000\.100\.1|000\.[36])/;
const HYPERPAY_PENDING = /^(000\.200)/;

/** Converts minor units to HyperPay's "12.34" amount. Three-decimal currencies must end in 0. */
export function hyperpayAmount(amountMinor: number, digits: number): string {
  if (digits === 3) {
    if (amountMinor % 10 !== 0) throw new BadRequestException('Three-decimal amounts must be multiples of 10 for HyperPay');
    amountMinor = amountMinor / 10; digits = 2;
  }
  return (amountMinor / 10 ** digits).toFixed(2);
}
export function minorFromDecimal(amount: string, digits: number): number {
  if (!/^\d+(\.\d{1,3})?$/.test(amount)) return NaN;
  const [whole, frac = ''] = amount.split('.');
  return Number(whole) * 10 ** digits + Number((frac + '000').slice(0, digits) || 0);
}

/** Verifies a Stripe-Signature header (v1 scheme) against the raw request body. */
export function verifyStripeSignature(rawBody: Buffer, header: string | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = 300): boolean {
  if (!header) return false;
  const parts = header.split(',').map(p => p.split('=') as [string, string]);
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1]);
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!Number.isFinite(timestamp) || !signatures.length || Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return signatures.some(sig => {
    const given = Buffer.from(sig, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** Thin HTTP client for Stripe and HyperPay. `fetch` is replaceable so tests never call a provider. */
@Injectable()
export class PaymentGateway {
  fetch: typeof fetch = (...args) => globalThis.fetch(...args);

  private async call(url: string, init: RequestInit): Promise<any> {
    let response: Response;
    try { response = await this.fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }); }
    catch { throw new BadGatewayException('Payment provider unreachable'); }
    const body = await response.json().catch(() => ({}));
    // Provider error bodies can echo card or account data, so only the status is surfaced.
    if (!response.ok) throw new BadGatewayException(`Payment provider error (${response.status})`);
    return body;
  }

  async stripeCreateSession(secretKey: string, payment: Checkout, successUrl: string, cancelUrl: string) {
    const form = new URLSearchParams({
      mode: 'payment', success_url: successUrl, cancel_url: cancelUrl, client_reference_id: payment.id,
      'metadata[payment_id]': payment.id, 'payment_intent_data[metadata][payment_id]': payment.id,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': payment.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(payment.amount_minor),
      'line_items[0][price_data][product_data][name]': payment.description,
    });
    const session = await this.call('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST', body: form,
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': payment.id },
    });
    if (typeof session.id !== 'string' || typeof session.url !== 'string') throw new BadGatewayException('Unexpected Stripe response');
    return { ref: session.id as string, redirectUrl: session.url as string };
  }
  async stripeStatus(secretKey: string, sessionId: string): Promise<Verified> {
    const s = await this.call(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, { headers: { Authorization: `Bearer ${secretKey}` } });
    return stripeVerified(s);
  }

  async hyperpayCreateCheckout(token: string, entityId: string, mode: 'test' | 'live', payment: Checkout) {
    const form = new URLSearchParams({
      entityId, amount: hyperpayAmount(payment.amount_minor, payment.minor_digits), currency: payment.currency,
      paymentType: 'DB', merchantTransactionId: payment.id,
    });
    const checkout = await this.call(`${HYPERPAY_BASE[mode]}/v1/checkouts`, {
      method: 'POST', body: form, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (typeof checkout.id !== 'string' || !/^[A-Za-z0-9.\-]{8,64}$/.test(checkout.id)) throw new BadGatewayException('Unexpected HyperPay response');
    return { ref: checkout.id as string, widgetScript: `${HYPERPAY_BASE[mode]}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(checkout.id)}` };
  }
  async hyperpayStatus(token: string, entityId: string, mode: 'test' | 'live', checkoutId: string, minorDigits: number): Promise<Verified> {
    const url = `${HYPERPAY_BASE[mode]}/v1/checkouts/${encodeURIComponent(checkoutId)}/payment?entityId=${encodeURIComponent(entityId)}`;
    let r: any;
    try { r = await this.call(url, { headers: { Authorization: `Bearer ${token}` } }); }
    catch (e) { if (e instanceof BadGatewayException) return { paid: false, pending: true, amountMinor: null, currency: null, code: 'unavailable' }; throw e; }
    const code = String(r?.result?.code ?? '');
    const currency = typeof r.currency === 'string' ? r.currency : null;
    return { paid: HYPERPAY_SUCCESS.test(code), pending: HYPERPAY_PENDING.test(code), amountMinor: typeof r.amount === 'string' ? minorFromDecimal(r.amount, minorDigits) : null, currency, code: code.slice(0, 80) };
  }
}

export function stripeVerified(session: any): Verified {
  const paid = session?.status === 'complete' && session?.payment_status === 'paid';
  const open = session?.status === 'open' || (session?.status === 'complete' && session?.payment_status === 'unpaid');
  return {
    paid, pending: !paid && open,
    amountMinor: Number.isInteger(session?.amount_total) ? session.amount_total : null,
    currency: typeof session?.currency === 'string' ? session.currency.toUpperCase() : null,
    code: String(session?.payment_status ?? session?.status ?? 'unknown').slice(0, 80),
  };
}
