import fs from 'node:fs';
import path from 'node:path';
import { getDataDir, notifyDataFileChanged, registerDataCacheReset } from '../storage/dataDir.ts';

export interface StoredPaymentGatewayConfig {
  sslStoreId: string;
  sslStorePasswd: string;
  sslIsSandbox: boolean;
  bkashAppKey: string;
  bkashAppSecret: string;
  bkashUsername: string;
  bkashPassword: string;
  bkashIsSandbox: boolean;
  bkashBaseUrl: string;
  updatedAt: string;
}

export interface PublicGatewayConfigSummary {
  sslConfigured: boolean;
  sslMode: 'live' | 'sandbox-api' | 'not_configured';
  sslSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  sslStoreIdMasked: string;
  hasSslStorePasswd: boolean;
  sslIsSandbox: boolean;
  bkashConfigured: boolean;
  bkashMode: 'live' | 'sandbox-api' | 'not_configured';
  bkashSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  bkashAppKeyMasked: string;
  bkashUsernameMasked: string;
  hasBkashAppSecret: boolean;
  hasBkashPassword: boolean;
  bkashIsSandbox: boolean;
  manualChannels: {
    BKASH: string;
    NAGAD: string;
    ROCKET: string;
  };
  manualConfigured: boolean;
  updatedAt: string;
}

export interface PublicCheckoutMethods {
  sslcommerz: {
    enabled: boolean;
    mode: 'live' | 'sandbox-api' | 'not_configured';
  };
  bkash: {
    enabled: boolean;
    mode: 'live' | 'sandbox-api' | 'not_configured';
  };
  manual: {
    enabled: boolean;
    channels: {
      BKASH: string;
      NAGAD: string;
      ROCKET: string;
    };
  };
}

const DATA_DIR = getDataDir();
const GATEWAY_CONFIG_FILE = path.join(DATA_DIR, 'payment-gateway-config.json');
const SITE_DB_FILE = path.join(DATA_DIR, 'site-db.json');

let cachedGatewayConfig: StoredPaymentGatewayConfig | null = null;

registerDataCacheReset(() => {
  cachedGatewayConfig = null;
});

function maskHint(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 3)}${'•'.repeat(Math.min(8, Math.max(3, s.length - 5)))}${s.slice(-2)}`;
}

export function isValidConfiguredWalletNumber(raw: unknown): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const digits = cleaned.replace(/[^\d+]/g, '');
  // Ignore unconfigured placeholder values like 01XXXXXXXXX
  if (!digits || /x/i.test(cleaned)) return '';
  if (digits.startsWith('+8801') && digits.length === 14) return digits.slice(3);
  if (digits.startsWith('8801') && digits.length === 13) return digits.slice(2);
  if (/^01[3-9]\d{8}$/.test(digits)) return digits;
  return '';
}

export function loadStoredPaymentGatewayConfig(): StoredPaymentGatewayConfig {
  if (cachedGatewayConfig) return cachedGatewayConfig;

  const fallback: StoredPaymentGatewayConfig = {
    sslStoreId: '',
    sslStorePasswd: '',
    sslIsSandbox: (process.env.SSLCZ_IS_SANDBOX || 'true').toLowerCase() !== 'false',
    bkashAppKey: '',
    bkashAppSecret: '',
    bkashUsername: '',
    bkashPassword: '',
    bkashIsSandbox: String(process.env.BKASH_BASE_URL || 'sandbox').includes('sandbox'),
    bkashBaseUrl: '',
    updatedAt: new Date().toISOString(),
  };

  try {
    if (fs.existsSync(GATEWAY_CONFIG_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(GATEWAY_CONFIG_FILE, 'utf8')
      ) as Partial<StoredPaymentGatewayConfig>;
      cachedGatewayConfig = {
        sslStoreId: typeof parsed.sslStoreId === 'string' ? parsed.sslStoreId.trim() : '',
        sslStorePasswd:
          typeof parsed.sslStorePasswd === 'string' ? parsed.sslStorePasswd.trim() : '',
        sslIsSandbox:
          typeof parsed.sslIsSandbox === 'boolean' ? parsed.sslIsSandbox : fallback.sslIsSandbox,
        bkashAppKey: typeof parsed.bkashAppKey === 'string' ? parsed.bkashAppKey.trim() : '',
        bkashAppSecret:
          typeof parsed.bkashAppSecret === 'string' ? parsed.bkashAppSecret.trim() : '',
        bkashUsername:
          typeof parsed.bkashUsername === 'string' ? parsed.bkashUsername.trim() : '',
        bkashPassword:
          typeof parsed.bkashPassword === 'string' ? parsed.bkashPassword.trim() : '',
        bkashIsSandbox:
          typeof parsed.bkashIsSandbox === 'boolean'
            ? parsed.bkashIsSandbox
            : fallback.bkashIsSandbox,
        bkashBaseUrl: typeof parsed.bkashBaseUrl === 'string' ? parsed.bkashBaseUrl.trim() : '',
        updatedAt:
          typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
      };
      return cachedGatewayConfig;
    }
  } catch {
    // ignore corrupt config and fall back to env
  }

  cachedGatewayConfig = fallback;
  return cachedGatewayConfig;
}

export function saveStoredPaymentGatewayConfig(
  patch: Partial<{
    sslStoreId: string;
    sslStorePasswd: string;
    sslIsSandbox: boolean;
    clearSsl: boolean;
    bkashAppKey: string;
    bkashAppSecret: string;
    bkashUsername: string;
    bkashPassword: string;
    bkashIsSandbox: boolean;
    bkashBaseUrl: string;
    clearBkash: boolean;
  }>
): StoredPaymentGatewayConfig {
  const current = loadStoredPaymentGatewayConfig();
  const next: StoredPaymentGatewayConfig = { ...current };

  if (patch.clearSsl) {
    next.sslStoreId = '';
    next.sslStorePasswd = '';
    next.sslIsSandbox = true;
  } else {
    if (typeof patch.sslStoreId === 'string') {
      next.sslStoreId = patch.sslStoreId.trim();
    }
    if (typeof patch.sslStorePasswd === 'string' && patch.sslStorePasswd.trim()) {
      next.sslStorePasswd = patch.sslStorePasswd.trim();
    }
    if (typeof patch.sslIsSandbox === 'boolean') {
      next.sslIsSandbox = patch.sslIsSandbox;
    }
  }

  if (patch.clearBkash) {
    next.bkashAppKey = '';
    next.bkashAppSecret = '';
    next.bkashUsername = '';
    next.bkashPassword = '';
    next.bkashBaseUrl = '';
    next.bkashIsSandbox = true;
  } else {
    if (typeof patch.bkashAppKey === 'string') {
      next.bkashAppKey = patch.bkashAppKey.trim();
    }
    if (typeof patch.bkashAppSecret === 'string' && patch.bkashAppSecret.trim()) {
      next.bkashAppSecret = patch.bkashAppSecret.trim();
    }
    if (typeof patch.bkashUsername === 'string') {
      next.bkashUsername = patch.bkashUsername.trim();
    }
    if (typeof patch.bkashPassword === 'string' && patch.bkashPassword.trim()) {
      next.bkashPassword = patch.bkashPassword.trim();
    }
    if (typeof patch.bkashIsSandbox === 'boolean') {
      next.bkashIsSandbox = patch.bkashIsSandbox;
    }
    if (typeof patch.bkashBaseUrl === 'string') {
      next.bkashBaseUrl = patch.bkashBaseUrl.trim();
    }
  }

  next.updatedAt = new Date().toISOString();
  cachedGatewayConfig = next;

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${GATEWAY_CONFIG_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
    fs.renameSync(tmp, GATEWAY_CONFIG_FILE);
    notifyDataFileChanged('payment-gateway-config.json');
  } catch (err) {
    console.error('[PaymentGatewayConfig Save Error]', err);
  }

  return next;
}

export function resolveEffectiveSslCredentials() {
  const stored = loadStoredPaymentGatewayConfig();
  const envId = process.env.SSLCZ_STORE_ID?.trim() || '';
  const envPass = process.env.SSLCZ_STORE_PASSWORD?.trim() || '';
  const envSandbox = (process.env.SSLCZ_IS_SANDBOX || 'true').toLowerCase() !== 'false';

  const hasAdminPanel = Boolean(stored.sslStoreId && stored.sslStorePasswd);
  const storeId = hasAdminPanel ? stored.sslStoreId : envId;
  const storePasswd = hasAdminPanel ? stored.sslStorePasswd : envPass;
  const isSandbox = hasAdminPanel ? stored.sslIsSandbox : envSandbox;

  const isConfigured = Boolean(storeId && storePasswd);
  const source: 'ENV' | 'ADMIN_PANEL' | 'NONE' = hasAdminPanel
    ? 'ADMIN_PANEL'
    : envId && envPass
      ? 'ENV'
      : 'NONE';

  const baseUrl = isSandbox
    ? 'https://sandbox.sslcommerz.com'
    : 'https://securepay.sslcommerz.com';

  const mode: 'live' | 'sandbox-api' | 'not_configured' = !isConfigured
    ? 'not_configured'
    : isSandbox
      ? 'sandbox-api'
      : 'live';

  return {
    storeId,
    storePasswd,
    isSandbox,
    baseUrl,
    isConfigured,
    source,
    mode,
  };
}

export function resolveEffectiveBkashCredentials() {
  const stored = loadStoredPaymentGatewayConfig();
  const envKey = process.env.BKASH_APP_KEY?.trim() || '';
  const envSecret = process.env.BKASH_APP_SECRET?.trim() || '';
  const envUser = process.env.BKASH_USERNAME?.trim() || '';
  const envPass = process.env.BKASH_PASSWORD?.trim() || '';
  const envBase = (
    process.env.BKASH_BASE_URL || 'https://tokenized.sandbox.bka.sh/v1.2.0-beta'
  ).replace(/\/+$/, '');

  const hasAdminPanel = Boolean(
    stored.bkashAppKey && stored.bkashAppSecret && stored.bkashUsername && stored.bkashPassword
  );

  const appKey = hasAdminPanel ? stored.bkashAppKey : envKey;
  const appSecret = hasAdminPanel ? stored.bkashAppSecret : envSecret;
  const username = hasAdminPanel ? stored.bkashUsername : envUser;
  const password = hasAdminPanel ? stored.bkashPassword : envPass;

  const isSandbox = hasAdminPanel ? stored.bkashIsSandbox : envBase.includes('sandbox');
  const baseUrl = hasAdminPanel
    ? (
        stored.bkashBaseUrl ||
        (stored.bkashIsSandbox
          ? 'https://tokenized.sandbox.bka.sh/v1.2.0-beta'
          : 'https://tokenized.pay.bka.sh/v1.2.0-beta')
      ).replace(/\/+$/, '')
    : envBase;

  const isConfigured = Boolean(appKey && appSecret && username && password);
  const source: 'ENV' | 'ADMIN_PANEL' | 'NONE' = hasAdminPanel
    ? 'ADMIN_PANEL'
    : envKey && envSecret && envUser && envPass
      ? 'ENV'
      : 'NONE';

  const mode: 'live' | 'sandbox-api' | 'not_configured' = !isConfigured
    ? 'not_configured'
    : isSandbox
      ? 'sandbox-api'
      : 'live';

  return {
    appKey,
    appSecret,
    username,
    password,
    isSandbox,
    baseUrl,
    isConfigured,
    source,
    mode,
  };
}

export function loadManualRecipientNumbers(): {
  BKASH: string;
  NAGAD: string;
  ROCKET: string;
} {
  try {
    if (fs.existsSync(SITE_DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SITE_DB_FILE, 'utf8'));
      const settings = parsed?.settings || {};
      return {
        BKASH: isValidConfiguredWalletNumber(settings.bkashNumber),
        NAGAD: isValidConfiguredWalletNumber(settings.nagadNumber),
        ROCKET: isValidConfiguredWalletNumber(settings.rocketNumber),
      };
    }
  } catch {
    // ignore read failure
  }
  return { BKASH: '', NAGAD: '', ROCKET: '' };
}

export function getPublicGatewayConfigSummary(): PublicGatewayConfigSummary {
  const stored = loadStoredPaymentGatewayConfig();
  const ssl = resolveEffectiveSslCredentials();
  const bkash = resolveEffectiveBkashCredentials();
  const manualChannels = loadManualRecipientNumbers();

  return {
    sslConfigured: ssl.isConfigured,
    sslMode: ssl.mode,
    sslSource: ssl.source,
    sslStoreIdMasked: maskHint(ssl.storeId),
    hasSslStorePasswd: Boolean(ssl.storePasswd),
    sslIsSandbox: ssl.isSandbox,
    bkashConfigured: bkash.isConfigured,
    bkashMode: bkash.mode,
    bkashSource: bkash.source,
    bkashAppKeyMasked: maskHint(bkash.appKey),
    bkashUsernameMasked: maskHint(bkash.username),
    hasBkashAppSecret: Boolean(bkash.appSecret),
    hasBkashPassword: Boolean(bkash.password),
    bkashIsSandbox: bkash.isSandbox,
    manualChannels,
    manualConfigured: Boolean(manualChannels.BKASH || manualChannels.NAGAD || manualChannels.ROCKET),
    updatedAt: stored.updatedAt,
  };
}

export function getPublicCheckoutMethods(): PublicCheckoutMethods {
  const ssl = resolveEffectiveSslCredentials();
  const bkash = resolveEffectiveBkashCredentials();
  const manualChannels = loadManualRecipientNumbers();

  return {
    sslcommerz: {
      enabled: ssl.isConfigured,
      mode: ssl.mode,
    },
    bkash: {
      enabled: bkash.isConfigured,
      mode: bkash.mode,
    },
    manual: {
      enabled: Boolean(manualChannels.BKASH || manualChannels.NAGAD || manualChannels.ROCKET),
      channels: manualChannels,
    },
  };
}
