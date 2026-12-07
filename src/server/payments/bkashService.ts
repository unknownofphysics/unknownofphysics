import { resolveEffectiveBkashCredentials } from './gatewayConfig.ts';

export interface BkashGrantTokenResult {
  idToken: string;
  refreshToken: string;
  expiresAt: number;
  mode: 'live' | 'sandbox-api';
}

export interface BkashCreatePaymentInput {
  orderId: string;
  amount: number;
  payerReference: string;
  callbackURL: string;
  origin: string;
}

export interface BkashCreatePaymentResult {
  paymentID: string;
  bkashURL: string;
  merchantInvoiceNumber: string;
  mode: 'live' | 'sandbox-api';
}

export interface BkashExecutePaymentResult {
  paymentID: string;
  trxID: string;
  transactionStatus: string;
  amount: number;
  currency: string;
  merchantInvoiceNumber: string;
  rawPayload: Record<string, unknown>;
}

interface TokenCache {
  idToken: string;
  refreshToken: string;
  expiresAt: number;
  sig: string;
}

let tokenCache: TokenCache | null = null;

function sanitizeBkashUrl(rawUrl: unknown): string {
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

async function parseBkashJsonSafe(res: Response, actionLabel: string): Promise<Record<string, any>> {
  const rawText = await res.text();
  if (!rawText || !rawText.trim()) {
    throw new Error(`bKash ${actionLabel} থেকে খালি রেসপন্স পাওয়া গেছে (HTTP ${res.status})।`);
  }
  try {
    const parsed = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, any>;
    }
  } catch {
    // non-JSON upstream response
  }
  throw new Error(`bKash ${actionLabel} গেটওয়ে সাময়িকভাবে অনুপলব্ধ (HTTP ${res.status})।`);
}

export function getBkashConfig() {
  return resolveEffectiveBkashCredentials();
}

export async function grantBkashToken(
  forceRefresh = false
): Promise<BkashGrantTokenResult> {
  const cfg = getBkashConfig();

  if (!cfg.isConfigured) {
    throw new Error(
      'bKash Merchant Tokenized API এখনো কনফিগার করা হয়নি। SSLCommerz অথবা ভেরিফায়েড Manual Send Money ব্যবহার করুন।'
    );
  }

  const sig = `${cfg.baseUrl}:${cfg.appKey}:${cfg.username}`;
  const mode: 'live' | 'sandbox-api' = cfg.isSandbox ? 'sandbox-api' : 'live';
  const now = Date.now();

  if (forceRefresh || (tokenCache && tokenCache.sig !== sig)) {
    tokenCache = null;
  }

  if (!forceRefresh && tokenCache && tokenCache.sig === sig && tokenCache.expiresAt - 60_000 > now) {
    return {
      idToken: tokenCache.idToken,
      refreshToken: tokenCache.refreshToken,
      expiresAt: tokenCache.expiresAt,
      mode,
    };
  }

  if (!forceRefresh && tokenCache && tokenCache.sig === sig && tokenCache.refreshToken) {
    try {
      const refreshRes = await fetch(`${cfg.baseUrl}/tokenized/checkout/token/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          username: cfg.username,
          password: cfg.password,
        },
        body: JSON.stringify({
          app_key: cfg.appKey,
          app_secret: cfg.appSecret,
          refresh_token: tokenCache.refreshToken,
        }),
        signal: AbortSignal.timeout(15_000),
      });

      const refreshData = await parseBkashJsonSafe(refreshRes, 'Token Refresh');
      if (refreshRes.ok && refreshData.id_token) {
        const expiresInSec = Number(refreshData.expires_in) || 3600;
        tokenCache = {
          idToken: String(refreshData.id_token),
          refreshToken: String(refreshData.refresh_token || tokenCache.refreshToken),
          expiresAt: Date.now() + expiresInSec * 1000,
          sig,
        };
        return {
          idToken: tokenCache.idToken,
          refreshToken: tokenCache.refreshToken,
          expiresAt: tokenCache.expiresAt,
          mode,
        };
      }
      tokenCache = null;
    } catch {
      tokenCache = null;
      // Fall through to fresh token grant
    }
  }

  const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      username: cfg.username,
      password: cfg.password,
    },
    body: JSON.stringify({
      app_key: cfg.appKey,
      app_secret: cfg.appSecret,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const data = await parseBkashJsonSafe(res, 'Token Grant');
  if (!res.ok || !data.id_token) {
    tokenCache = null;
    throw new Error(
      data.statusMessage || data.msg || 'Failed to obtain bKash grant token'
    );
  }

  const expiresInSec = Number(data.expires_in) || 3600;
  tokenCache = {
    idToken: String(data.id_token),
    refreshToken: String(data.refresh_token || ''),
    expiresAt: Date.now() + expiresInSec * 1000,
    sig,
  };

  return {
    idToken: tokenCache.idToken,
    refreshToken: tokenCache.refreshToken,
    expiresAt: tokenCache.expiresAt,
    mode,
  };
}

export async function createBkashPayment(
  input: BkashCreatePaymentInput
): Promise<BkashCreatePaymentResult> {
  const cfg = getBkashConfig();
  if (!cfg.isConfigured) {
    throw new Error(
      'bKash Merchant Tokenized API এখনো কনফিগার করা হয়নি।'
    );
  }

  const merchantInvoiceNumber = `INV-${input.orderId.slice(-10).toUpperCase()}`;

  const invokeCreate = async (forceTokenRefresh: boolean) => {
    const token = await grantBkashToken(forceTokenRefresh);
    const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token.idToken,
        'X-App-Key': cfg.appKey,
      },
      body: JSON.stringify({
        mode: '0011',
        payerReference: input.payerReference,
        callbackURL: input.callbackURL,
        amount: input.amount.toFixed(2),
        currency: 'BDT',
        intent: 'sale',
        merchantInvoiceNumber,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    return { res, data: await parseBkashJsonSafe(res, 'Create Payment') };
  };

  let { res, data } = await invokeCreate(false);
  if (res.status === 401) {
    tokenCache = null;
    ({ res, data } = await invokeCreate(true));
  }

  const safeBkashUrl = sanitizeBkashUrl(data.bkashURL);
  if (!res.ok || data.statusCode !== '0000' || !safeBkashUrl || !data.paymentID) {
    throw new Error(data.statusMessage || 'bKash create payment failed');
  }

  return {
    paymentID: String(data.paymentID),
    bkashURL: safeBkashUrl,
    merchantInvoiceNumber: String(data.merchantInvoiceNumber || merchantInvoiceNumber),
    mode: cfg.isSandbox ? 'sandbox-api' : 'live',
  };
}

export async function executeBkashPayment(
  paymentID: string
): Promise<BkashExecutePaymentResult> {
  const cfg = getBkashConfig();

  if (!cfg.isConfigured) {
    throw new Error('bKash Merchant Tokenized API কনফিগার করা নেই; পেমেন্ট সম্পন্ন করা যায়নি।');
  }

  const token = await grantBkashToken();
  let data: Record<string, any>;

  try {
    const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token.idToken,
        'X-App-Key': cfg.appKey,
      },
      body: JSON.stringify({ paymentID }),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 401) {
      tokenCache = null;
      const freshToken = await grantBkashToken(true);
      const retryRes = await fetch(`${cfg.baseUrl}/tokenized/checkout/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: freshToken.idToken,
          'X-App-Key': cfg.appKey,
        },
        body: JSON.stringify({ paymentID }),
        signal: AbortSignal.timeout(30_000),
      });
      data = await parseBkashJsonSafe(retryRes, 'Execute Payment');
    } else {
      data = await parseBkashJsonSafe(res, 'Execute Payment');
    }
  } catch {
    const queryRes = await fetch(`${cfg.baseUrl}/tokenized/checkout/payment/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token.idToken,
        'X-App-Key': cfg.appKey,
      },
      body: JSON.stringify({ paymentID }),
      signal: AbortSignal.timeout(15_000),
    });
    data = await parseBkashJsonSafe(queryRes, 'Payment Status Query');
  }

  if (data.statusCode !== '0000' || data.transactionStatus !== 'Completed') {
    throw new Error(
      data.statusMessage || `bKash execution status: ${data.transactionStatus || 'Unknown'}`
    );
  }

  return {
    paymentID: String(data.paymentID || paymentID),
    trxID: String(data.trxID),
    transactionStatus: String(data.transactionStatus),
    amount: Number(data.amount),
    currency: String(data.currency || 'BDT').toUpperCase(),
    merchantInvoiceNumber: String(data.merchantInvoiceNumber || ''),
    rawPayload: data,
  };
}
