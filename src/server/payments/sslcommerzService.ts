import { resolveEffectiveSslCredentials } from './gatewayConfig.ts';

export interface SslCommerzInitInput {
  orderId: string;
  tranId: string;
  amount: number;
  courseTitle: string;
  courseCategory: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  origin: string;
}

export interface SslCommerzInitResult {
  GatewayPageURL: string;
  sessionkey: string;
  mode: 'live' | 'sandbox-api';
}

export interface SslCommerzValidationResult {
  valid: boolean;
  status: string;
  tranId: string;
  valId: string;
  bankTranId: string;
  amount: number;
  currency: string;
  cardType?: string;
  cardIssuer?: string;
  cardBrand?: string;
  rawPayload: Record<string, unknown>;
}

function sanitizeGatewayRedirectUrl(rawUrl: unknown): string {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

async function parseGatewayJsonSafe(res: Response, label: string): Promise<Record<string, any>> {
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    throw new Error(`${label} থেকে খালি রেসপন্স পাওয়া গেছে (HTTP ${res.status})।`);
  }
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, any>;
    }
  } catch {
    // Gateway returned HTML or plain text (e.g. 502/504)
  }
  throw new Error(`${label} গেটওয়ে সাময়িকভাবে অনুপলব্ধ (HTTP ${res.status})। কিছুক্ষণ পর আবার চেষ্টা করুন।`);
}

function normalizeCustomerPhone(rawPhone: string): string {
  const cleaned = String(rawPhone || '').replace(/[^0-9+]/g, '').slice(0, 18);
  return cleaned.length >= 6 ? cleaned : '01700000000';
}

export function getSslCommerzConfig() {
  return resolveEffectiveSslCredentials();
}

export async function initSslCommerzSession(
  input: SslCommerzInitInput
): Promise<SslCommerzInitResult> {
  const cfg = getSslCommerzConfig();

  if (!cfg.isConfigured) {
    throw new Error(
      'SSLCommerz গেটওয়ে এখনো কনফিগার করা হয়নি। অ্যাডমিন প্যানেল বা Environment Variables-এ SSLCZ_STORE_ID এবং SSLCZ_STORE_PASSWORD সেট করুন।'
    );
  }

  const form = new URLSearchParams({
    store_id: cfg.storeId,
    store_passwd: cfg.storePasswd,
    total_amount: input.amount.toFixed(2),
    currency: 'BDT',
    tran_id: input.tranId,
    success_url: `${input.origin}/api/payments/sslcommerz/success`,
    fail_url: `${input.origin}/api/payments/sslcommerz/fail`,
    cancel_url: `${input.origin}/api/payments/sslcommerz/cancel`,
    ipn_url: `${input.origin}/api/payments/sslcommerz/ipn`,
    shipping_method: 'NO',
    product_name: input.courseTitle.slice(0, 200) || 'Course Enrollment',
    product_category: input.courseCategory || 'Education',
    product_profile: 'non-physical-goods',
    cus_name: input.customerName || 'Student',
    cus_email: input.customerEmail || 'student@uop.edu',
    cus_add1: 'Dhaka',
    cus_city: 'Dhaka',
    cus_postcode: '1200',
    cus_country: 'Bangladesh',
    cus_phone: normalizeCustomerPhone(input.customerPhone),
    value_a: input.orderId,
  });

  const res = await fetch(`${cfg.baseUrl}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
    signal: AbortSignal.timeout(20_000),
  });

  const data = await parseGatewayJsonSafe(res, 'SSLCommerz');
  const safeRedirectUrl = sanitizeGatewayRedirectUrl(data.GatewayPageURL);
  if (!res.ok || data.status !== 'SUCCESS' || !safeRedirectUrl) {
    throw new Error(data.failedreason || 'SSLCommerz session initialization failed');
  }

  return {
    GatewayPageURL: safeRedirectUrl,
    sessionkey: String(data.sessionkey || ''),
    mode: cfg.isSandbox ? 'sandbox-api' : 'live',
  };
}

export async function validateSslCommerzPayment(
  valId: string
): Promise<SslCommerzValidationResult> {
  const cfg = getSslCommerzConfig();

  if (!cfg.isConfigured) {
    return {
      valid: false,
      status: 'NOT_CONFIGURED',
      tranId: '',
      valId: '',
      bankTranId: '',
      amount: 0,
      currency: 'BDT',
      rawPayload: { error: 'SSLCommerz is not configured' },
    };
  }

  const cleanValId = String(valId || '').trim();
  if (!cleanValId) {
    return {
      valid: false,
      status: 'MISSING_VAL_ID',
      tranId: '',
      valId: '',
      bankTranId: '',
      amount: 0,
      currency: 'BDT',
      rawPayload: { error: 'Missing val_id' },
    };
  }

  const url = new URL(`${cfg.baseUrl}/validator/api/validationserverAPI.php`);
  url.searchParams.set('val_id', cleanValId);
  url.searchParams.set('store_id', cfg.storeId);
  url.searchParams.set('store_passwd', cfg.storePasswd);
  url.searchParams.set('format', 'json');

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(20_000),
  });
  const data = await parseGatewayJsonSafe(res, 'SSLCommerz Validator');

  const status = String(data.status || '').toUpperCase();
  const valid = status === 'VALID' || status === 'VALIDATED';

  return {
    valid,
    status,
    tranId: String(data.tran_id || ''),
    valId: String(data.val_id || cleanValId),
    bankTranId: String(data.bank_tran_id || data.val_id || cleanValId),
    amount: Number(data.amount || 0),
    currency: String(data.currency || 'BDT').toUpperCase(),
    cardType: typeof data.card_type === 'string' ? data.card_type : undefined,
    cardIssuer: typeof data.card_issuer === 'string' ? data.card_issuer : undefined,
    cardBrand: typeof data.card_brand === 'string' ? data.card_brand : undefined,
    rawPayload: data,
  };
}

export async function testSslCommerzConnection(): Promise<{
  ok: boolean;
  mode: 'live' | 'sandbox-api' | 'not_configured';
  message: string;
}> {
  const cfg = getSslCommerzConfig();
  if (!cfg.isConfigured) {
    return {
      ok: false,
      mode: 'not_configured',
      message: 'SSLCommerz Store ID এবং Store Password এখনো সেট করা নেই।',
    };
  }

  try {
    const form = new URLSearchParams({
      store_id: cfg.storeId,
      store_passwd: cfg.storePasswd,
      total_amount: '10.00',
      currency: 'BDT',
      tran_id: `UOPTEST${Date.now()}`,
      success_url: 'https://example.com/success',
      fail_url: 'https://example.com/fail',
      cancel_url: 'https://example.com/cancel',
      ipn_url: 'https://example.com/ipn',
      shipping_method: 'NO',
      product_name: 'Connection Verification',
      product_category: 'Education',
      product_profile: 'non-physical-goods',
      cus_name: 'Test',
      cus_email: 'test@example.com',
      cus_add1: 'Dhaka',
      cus_city: 'Dhaka',
      cus_postcode: '1200',
      cus_country: 'Bangladesh',
      cus_phone: '01700000000',
    });

    const res = await fetch(`${cfg.baseUrl}/gwprocess/v4/api.php`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await parseGatewayJsonSafe(res, 'SSLCommerz');
    const safeUrl = sanitizeGatewayRedirectUrl(data.GatewayPageURL);
    if (res.ok && data.status === 'SUCCESS' && safeUrl) {
      return {
        ok: true,
        mode: cfg.isSandbox ? 'sandbox-api' : 'live',
        message: `SSLCommerz ${cfg.isSandbox ? 'Sandbox' : 'Live'} API সঠিকভাবে কাজ করছে!`,
      };
    }
    return {
      ok: false,
      mode: cfg.isSandbox ? 'sandbox-api' : 'live',
      message: `SSLCommerz যাচাই ব্যর্থ: ${data.failedreason || data.status || 'Invalid Store ID or Password'}`,
    };
  } catch (err: any) {
    return {
      ok: false,
      mode: cfg.isSandbox ? 'sandbox-api' : 'live',
      message: `SSLCommerz সার্ভারে সংযোগ করা যায়নি: ${err?.message || 'Network error'}`,
    };
  }
}
