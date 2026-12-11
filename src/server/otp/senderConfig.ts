import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { getDataDir, notifyDataFileChanged, registerDataCacheReset } from '../storage/dataDir.ts';

export type SmsProviderType = 'WEBHOOK' | 'BULKSMSBD' | 'GREENWEB' | 'TWILIO' | 'TEXTBEE';
export type EmailProviderType = 'SMTP' | 'APPS_SCRIPT' | 'BREVO_API' | 'RESEND_API';

export interface OtpSenderConfig {
  senderEmail: string;
  senderName: string;
  senderPhone: string;
  emailProvider: EmailProviderType;
  emailWebhookUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smsProvider: SmsProviderType;
  smsWebhookUrl: string;
  smsApiKey: string;
  smsSenderId: string;
  smsAccountSid: string;
  updatedAt: string;
}

export interface PublicOtpSenderSummary {
  senderEmail: string;
  senderName: string;
  senderPhone: string;
  emailProvider: EmailProviderType;
  emailWebhookUrl: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasSmtpPass: boolean;
  smtpConfigured: boolean;
  smtpSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  deliverabilityWarning?: string | null;
  smsProvider: SmsProviderType;
  smsWebhookUrl: string;
  smsSenderId: string;
  smsAccountSid: string;
  hasSmsApiKey: boolean;
  smsConfigured: boolean;
  smsSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  updatedAt: string;
}

const DATA_DIR = getDataDir();
const OTP_SENDER_FILE = path.join(DATA_DIR, 'otp-sender-config.json');

let cachedConfig: OtpSenderConfig | null = null;
let cachedMailer: ReturnType<typeof nodemailer.createTransport> | null = null;
let cachedMailerSig = '';

registerDataCacheReset(() => {
  cachedConfig = null;
  cachedMailer = null;
  cachedMailerSig = '';
});

function defaultSenderEmail(): string {
  return (
    process.env.OTP_SENDER_EMAIL?.trim() ||
    process.env.SMTP_USER?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    ''
  ).toLowerCase();
}

function defaultSenderPhone(): string {
  return (
    process.env.SMS_SENDER_NUMBER?.trim() ||
    process.env.ADMIN_PHONE?.trim() ||
    ''
  );
}

export function loadOtpSenderConfig(): OtpSenderConfig {
  if (cachedConfig) return cachedConfig;

  const fallback: OtpSenderConfig = {
    senderEmail: defaultSenderEmail(),
    senderName: 'Unknown Of Physics',
    senderPhone: defaultSenderPhone(),
    emailProvider: 'SMTP',
    emailWebhookUrl: '',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    smsProvider: 'WEBHOOK',
    smsWebhookUrl: '',
    smsApiKey: '',
    smsSenderId: '',
    smsAccountSid: '',
    updatedAt: new Date().toISOString(),
  };

  try {
    if (fs.existsSync(OTP_SENDER_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(OTP_SENDER_FILE, 'utf8')
      ) as Partial<OtpSenderConfig>;
      const validProvider: SmsProviderType =
        parsed.smsProvider === 'BULKSMSBD' ||
        parsed.smsProvider === 'GREENWEB' ||
        parsed.smsProvider === 'TWILIO' ||
        parsed.smsProvider === 'TEXTBEE'
          ? parsed.smsProvider
          : 'WEBHOOK';
      const validEmailProvider: EmailProviderType =
        parsed.emailProvider === 'APPS_SCRIPT' ||
        parsed.emailProvider === 'BREVO_API' ||
        parsed.emailProvider === 'RESEND_API'
          ? parsed.emailProvider
          : 'SMTP';

      cachedConfig = {
        senderEmail: String(parsed.senderEmail || fallback.senderEmail).trim().toLowerCase(),
        senderName: String(parsed.senderName || fallback.senderName).trim() || 'Unknown Of Physics',
        senderPhone: String(parsed.senderPhone || fallback.senderPhone).trim(),
        emailProvider: validEmailProvider,
        emailWebhookUrl: String(parsed.emailWebhookUrl || '').trim(),
        smtpHost: String(parsed.smtpHost || '').trim(),
        smtpPort: Number(parsed.smtpPort) > 0 ? Number(parsed.smtpPort) : 587,
        smtpUser: String(parsed.smtpUser || '').trim(),
        smtpPass: String(parsed.smtpPass || '').trim(),
        smsProvider: validProvider,
        smsWebhookUrl: String(parsed.smsWebhookUrl || '').trim(),
        smsApiKey: String(parsed.smsApiKey || '').trim(),
        smsSenderId: String(parsed.smsSenderId || '').trim(),
        smsAccountSid: String(parsed.smsAccountSid || '').trim(),
        updatedAt: parsed.updatedAt || fallback.updatedAt,
      };
      return cachedConfig;
    }
  } catch {
    // ignore corrupt config
  }

  cachedConfig = fallback;
  return cachedConfig;
}

export function saveOtpSenderConfig(next: OtpSenderConfig): void {
  cachedConfig = next;
  cachedMailer = null;
  cachedMailerSig = '';
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${OTP_SENDER_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpFile, OTP_SENDER_FILE);
  notifyDataFileChanged('otp-sender-config.json');
}

function getEffectiveSmtpCredentials(): {
  provider: EmailProviderType;
  webhookUrl: string;
  host: string;
  port: number;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  source: 'ENV' | 'ADMIN_PANEL' | 'NONE';
} {
  const cfg = loadOtpSenderConfig();
  const envHost = process.env.SMTP_HOST?.trim() || '';
  const envUser = process.env.SMTP_USER?.trim() || '';
  const envPass = process.env.SMTP_PASS?.trim() || '';
  const envPort = Number(process.env.SMTP_PORT) || 587;
  const envEmailWebhook = process.env.EMAIL_WEBHOOK_URL?.trim() || '';
  const envBrevoKey = process.env.BREVO_API_KEY?.trim() || '';
  const envResendKey = process.env.RESEND_API_KEY?.trim() || '';

  const adminProvider: EmailProviderType = cfg.emailProvider || 'SMTP';
  const adminReady =
    (adminProvider === 'APPS_SCRIPT' && Boolean(cfg.emailWebhookUrl)) ||
    ((adminProvider === 'BREVO_API' || adminProvider === 'RESEND_API') &&
      Boolean(cfg.smtpPass && (cfg.senderEmail || cfg.smtpUser))) ||
    (adminProvider === 'SMTP' && Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass));

  if (adminReady) {
    return {
      provider: adminProvider,
      webhookUrl: cfg.emailWebhookUrl,
      host: cfg.smtpHost,
      port: cfg.smtpPort || 587,
      user: cfg.smtpUser || cfg.senderEmail,
      pass: cfg.smtpPass,
      fromEmail: cfg.senderEmail || cfg.smtpUser,
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ADMIN_PANEL',
    };
  }

  if (envEmailWebhook) {
    return {
      provider: 'APPS_SCRIPT',
      webhookUrl: envEmailWebhook,
      host: '',
      port: 443,
      user: cfg.senderEmail || envUser,
      pass: envPass,
      fromEmail: cfg.senderEmail || process.env.OTP_SENDER_EMAIL?.trim() || envUser,
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ENV',
    };
  }

  if (envBrevoKey && (cfg.senderEmail || defaultSenderEmail())) {
    return {
      provider: 'BREVO_API',
      webhookUrl: '',
      host: 'api.brevo.com',
      port: 443,
      user: cfg.senderEmail || defaultSenderEmail(),
      pass: envBrevoKey,
      fromEmail: cfg.senderEmail || defaultSenderEmail(),
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ENV',
    };
  }

  if (envResendKey && (cfg.senderEmail || defaultSenderEmail())) {
    return {
      provider: 'RESEND_API',
      webhookUrl: '',
      host: 'api.resend.com',
      port: 443,
      user: cfg.senderEmail || defaultSenderEmail(),
      pass: envResendKey,
      fromEmail: cfg.senderEmail || defaultSenderEmail(),
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ENV',
    };
  }

  if (envHost && envUser && envPass) {
    return {
      provider: 'SMTP',
      webhookUrl: '',
      host: envHost,
      port: envPort,
      user: envUser,
      pass: envPass,
      fromEmail: cfg.senderEmail || process.env.OTP_SENDER_EMAIL?.trim() || envUser,
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ENV',
    };
  }

  return {
    provider: adminProvider,
    webhookUrl: cfg.emailWebhookUrl,
    host: cfg.smtpHost || envHost,
    port: cfg.smtpPort || envPort,
    user: cfg.smtpUser || envUser,
    pass: '',
    fromEmail: cfg.senderEmail || defaultSenderEmail(),
    fromName: cfg.senderName || 'Unknown Of Physics',
    source: 'NONE',
  };
}

function getEffectiveSmsCredentials(): {
  provider: SmsProviderType;
  webhookUrl: string;
  apiKey: string;
  senderPhone: string;
  senderId: string;
  accountSid: string;
  source: 'ENV' | 'ADMIN_PANEL' | 'NONE';
} {
  const cfg = loadOtpSenderConfig();
  const envUrl = process.env.SMS_WEBHOOK_URL?.trim() || '';
  const envKey = process.env.SMS_API_KEY?.trim() || '';
  const envSender = process.env.SMS_SENDER_ID?.trim() || process.env.SMS_SENDER_NUMBER?.trim() || '';

  const adminWebhook = cfg.smsWebhookUrl.trim();
  const adminKey = cfg.smsApiKey.trim();
  const adminConfigured =
    (cfg.smsProvider === 'WEBHOOK' && Boolean(adminWebhook)) ||
    ((cfg.smsProvider === 'BULKSMSBD' || cfg.smsProvider === 'GREENWEB' || cfg.smsProvider === 'TEXTBEE') && Boolean(adminKey)) ||
    (cfg.smsProvider === 'TWILIO' && Boolean(cfg.smsAccountSid && adminKey));

  const envConfigured = Boolean(envUrl);

  if (adminConfigured) {
    return {
      provider: cfg.smsProvider,
      webhookUrl: adminWebhook || envUrl,
      apiKey: adminKey || envKey,
      senderPhone: cfg.senderPhone || envSender || '',
      senderId: cfg.smsSenderId || cfg.senderPhone || envSender || 'UnknownPhys',
      accountSid: cfg.smsAccountSid || '',
      source: 'ADMIN_PANEL',
    };
  }

  if (envConfigured) {
    return {
      provider: 'WEBHOOK',
      webhookUrl: envUrl,
      apiKey: envKey,
      senderPhone: cfg.senderPhone || envSender || '',
      senderId: cfg.smsSenderId || envSender || cfg.senderPhone || 'UnknownPhys',
      accountSid: '',
      source: 'ENV',
    };
  }

  return {
    provider: cfg.smsProvider,
    webhookUrl: adminWebhook,
    apiKey: '',
    senderPhone: cfg.senderPhone || defaultSenderPhone(),
    senderId: cfg.smsSenderId || cfg.senderPhone || 'UnknownPhys',
    accountSid: cfg.smsAccountSid,
    source: 'NONE',
  };
}

export function isEffectiveSmtpConfigured(): boolean {
  return getEffectiveSmtpCredentials().source !== 'NONE';
}

export function isEffectiveSmsConfigured(): boolean {
  return getEffectiveSmsCredentials().source !== 'NONE';
}

const FREE_WEBMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.co.uk',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
]);

function extractEmailDomain(email: string): string {
  const parts = String(email || '').trim().toLowerCase().split('@');
  return parts.length === 2 ? parts[1] : '';
}

function computeEmailDeliverabilityWarning(effSmtp: {
  provider: EmailProviderType;
  fromEmail: string;
  user: string;
  host: string;
  source: 'ENV' | 'ADMIN_PANEL' | 'NONE';
}): string | null {
  if (effSmtp.source === 'NONE') return null;
  const fromDomain = extractEmailDomain(effSmtp.fromEmail);
  const userDomain = extractEmailDomain(effSmtp.user);

  if (
    (effSmtp.provider === 'BREVO_API' || effSmtp.provider === 'RESEND_API') &&
    fromDomain &&
    FREE_WEBMAIL_DOMAINS.has(fromDomain)
  ) {
    return `${effSmtp.provider === 'BREVO_API' ? 'Brevo' : 'Resend'} API-তে "@${fromDomain}" ব্যবহার করলে Gmail/Yahoo-এর DMARC চেক ব্যর্থ হয়ে মেইল সরাসরি Spam-এ যায়। ইনবক্সে পেতে ভেরিফায়েড কাস্টম ডোমেইন (SPF+DKIM) ব্যবহার করুন অথবা "Google Apps Script (Free Gmail HTTPS)" বেছে নিন।`;
  }

  if (
    effSmtp.provider === 'SMTP' &&
    fromDomain &&
    userDomain &&
    fromDomain !== userDomain
  ) {
    return `SMTP Username (@${userDomain}) ও Fixed Sender Email (@${fromDomain}) আলাদা ডোমেইনের। Inbox ডেলিভারি নিশ্চিত করতে সার্ভার স্বয়ংক্রিয়ভাবে From: ${effSmtp.user} ও Reply-To: ${effSmtp.fromEmail} অ্যালাইন করবে।`;
  }

  return null;
}

export function getPublicOtpSenderSummary(): PublicOtpSenderSummary {
  const cfg = loadOtpSenderConfig();
  const effSmtp = getEffectiveSmtpCredentials();
  const effSms = getEffectiveSmsCredentials();

  return {
    senderEmail: effSmtp.fromEmail || cfg.senderEmail,
    senderName: cfg.senderName,
    senderPhone: effSms.senderPhone || cfg.senderPhone,
    emailProvider: effSmtp.provider || cfg.emailProvider || 'SMTP',
    emailWebhookUrl: cfg.emailWebhookUrl || process.env.EMAIL_WEBHOOK_URL?.trim() || '',
    smtpHost: cfg.smtpHost || process.env.SMTP_HOST?.trim() || '',
    smtpPort: cfg.smtpPort || Number(process.env.SMTP_PORT) || 587,
    smtpUser: cfg.smtpUser || process.env.SMTP_USER?.trim() || '',
    hasSmtpPass: Boolean(
      cfg.smtpPass ||
        process.env.SMTP_PASS?.trim() ||
        process.env.BREVO_API_KEY?.trim() ||
        process.env.RESEND_API_KEY?.trim()
    ),
    smtpConfigured: effSmtp.source !== 'NONE',
    smtpSource: effSmtp.source,
    deliverabilityWarning: computeEmailDeliverabilityWarning(effSmtp),
    smsProvider: cfg.smsProvider,
    smsWebhookUrl: cfg.smsWebhookUrl || process.env.SMS_WEBHOOK_URL?.trim() || '',
    smsSenderId: cfg.smsSenderId || process.env.SMS_SENDER_ID?.trim() || cfg.senderPhone,
    smsAccountSid: cfg.smsAccountSid || '',
    hasSmsApiKey: Boolean(cfg.smsApiKey || process.env.SMS_API_KEY?.trim()),
    smsConfigured: effSms.source !== 'NONE',
    smsSource: effSms.source,
    updatedAt: cfg.updatedAt,
  };
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      return isPrivateOrLoopbackIp(mapped);
    }
    return false;
  }
  return true;
}

export async function validatePublicWebhookUrl(
  rawUrl: string
): Promise<{ ok: boolean; url: string; error?: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, url: '' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: '', error: 'সঠিক SMS Gateway / Webhook URL লিখুন (যেমন https://... )।' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, url: '', error: 'শুধুমাত্র http অথবা https URL ব্যবহার করা যাবে।' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, url: '', error: 'লোকাল বা ইন্টারনাল হোস্ট URL অনুমোদিত নয়।' };
  }
  if (net.isIP(hostname) && isPrivateOrLoopbackIp(hostname)) {
    return { ok: false, url: '', error: 'প্রাইভেট বা লোকাল IP ঠিকানা অনুমোদিত নয়।' };
  }
  try {
    const resolved = await dns.lookup(hostname, { all: true });
    if (resolved.some((r) => isPrivateOrLoopbackIp(r.address))) {
      return { ok: false, url: '', error: 'প্রাইভেট নেটওয়ার্ক ঠিকানা অনুমোদিত নয়।' };
    }
  } catch {
    // Allow hostname when DNS resolution is temporarily unavailable offline
  }
  return { ok: true, url: parsed.toString() };
}

function getMailer(): ReturnType<typeof nodemailer.createTransport> | null {
  const smtp = getEffectiveSmtpCredentials();
  if (smtp.source === 'NONE' || smtp.provider !== 'SMTP') return null;
  const sig = `${smtp.host}:${smtp.port}:${smtp.user}:${smtp.pass.length}`;
  if (!cachedMailer || cachedMailerSig !== sig) {
    cachedMailer = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      maxMessages: 200,
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      family: 4,
      connectionTimeout: 7000,
      greetingTimeout: 7000,
      socketTimeout: 9000,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    } as any);
    cachedMailerSig = sig;
  }
  return cachedMailer;
}

function escapeEmailHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeDisplayName(raw: string): string {
  return String(raw || 'Unknown Of Physics')
    .replace(/[\r\n"<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Unknown Of Physics';
}

function resolveAlignedSmtpAddresses(smtp: {
  fromEmail: string;
  fromName: string;
  user: string;
  host: string;
}): { headerFromEmail: string; replyToEmail: string; envelopeFrom: string } {
  const cleanFrom = String(smtp.fromEmail || '').trim().toLowerCase();
  const cleanUser = String(smtp.user || '').trim().toLowerCase();
  const userLooksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanUser);
  const fromDomain = extractEmailDomain(cleanFrom);
  const userDomain = extractEmailDomain(cleanUser);
  const hostLower = String(smtp.host || '').toLowerCase();

  // If authenticated via a webmail SMTP (e.g., smtp.gmail.com) or mismatched domain,
  // align From & Envelope with smtp.user so SPF/DKIM/DMARC pass and keep Reply-To as cleanFrom.
  const mustAlignWithSmtpUser =
    userLooksLikeEmail &&
    (!cleanFrom ||
      hostLower.includes('gmail.com') ||
      hostLower.includes('outlook.') ||
      hostLower.includes('office365.') ||
      hostLower.includes('yahoo.') ||
      (fromDomain && userDomain && fromDomain !== userDomain && FREE_WEBMAIL_DOMAINS.has(userDomain)));

  if (mustAlignWithSmtpUser) {
    return {
      headerFromEmail: cleanUser,
      replyToEmail: cleanFrom || cleanUser,
      envelopeFrom: cleanUser,
    };
  }

  return {
    headerFromEmail: cleanFrom || cleanUser,
    replyToEmail: cleanFrom || cleanUser,
    envelopeFrom: cleanFrom || cleanUser,
  };
}

export async function dispatchOtpEmail(params: {
  to: string;
  otpCode: string;
  subject: string;
  portalLabel: string;
  introText: string;
  throwOnProdSmtpFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMTP' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const smtp = getEffectiveSmtpCredentials();
  const safeSenderName = sanitizeDisplayName(smtp.fromName);
  const aligned = resolveAlignedSmtpAddresses(smtp);
  const fromTarget = aligned.headerFromEmail;
  const fromHeader = process.env.SMTP_FROM?.trim() || `"${safeSenderName}" <${aligned.headerFromEmail}>`;
  const entityRefId = crypto.randomUUID();
  const messageDomain = extractEmailDomain(aligned.headerFromEmail) || 'unknownofphysics.com';
  const cleanRecipient = String(params.to || '').trim().toLowerCase();

  const plainText = [
    `${safeSenderName} — ${params.portalLabel}`,
    '',
    params.introText,
    '',
    `Verification Code: ${params.otpCode}`,
    '',
    'This verification code expires in 5 minutes. Never share this code with anyone.',
    `এই কোডের মেয়াদ ৫ মিনিট। নিরাপত্তা নিশ্চিত করতে কোডটি কারো সাথে শেয়ার করবেন না।`,
    '',
    `Requested for: ${cleanRecipient}`,
    `If you did not request this verification code, you can safely ignore this email.`,
  ].join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeEmailHtml(params.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
          <tr>
            <td style="padding:28px 28px 20px;border-bottom:1px solid #f1f5f9;">
              <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#2563eb;">${escapeEmailHtml(params.portalLabel)}</p>
              <h1 style="margin:0;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">Verification Code</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;">
              <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#334155;">${escapeEmailHtml(params.introText)}</p>
              <div style="margin:0 0 20px;padding:16px 20px;background-color:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px;text-align:center;">
                <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:4px;color:#0f172a;">${escapeEmailHtml(params.otpCode)}</span>
              </div>
              <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#475569;">This verification code expires in 5 minutes. Never share this code with anyone.</p>
              <p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">এই কোডের মেয়াদ ৫ মিনিট। নিরাপত্তা নিশ্চিত করতে কোডটি কারো সাথে শেয়ার করবেন না।</p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px 24px;background-color:#f8fafc;border-top:1px solid #f1f5f9;border-radius:0 0 12px 12px;">
              <p style="margin:0 0 4px;font-size:12px;line-height:1.5;color:#64748b;">Requested for: ${escapeEmailHtml(cleanRecipient)}</p>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">If you did not request this verification code, you can safely ignore this message. &mdash; ${escapeEmailHtml(safeSenderName)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  let errorDetail: string | undefined;

  if (smtp.source === 'NONE') {
    errorDetail = 'Email Gateway কনফিগার করা নেই (Source: Not Configured)।';
  } else if (smtp.provider === 'APPS_SCRIPT') {
    try {
      const urlCheck = await validatePublicWebhookUrl(smtp.webhookUrl);
      if (!urlCheck.ok) {
        throw new Error(urlCheck.error || 'সঠিক Google Apps Script Web App URL দিন।');
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(urlCheck.url, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: cleanRecipient,
          replyTo: aligned.replyToEmail,
          fromName: safeSenderName,
          subject: params.subject,
          otp: params.otpCode,
          text: plainText,
          html: htmlBody,
          ...(smtp.pass ? { secret: smtp.pass } : {}),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const rawBody = await res.text().catch(() => '');
      if (res.ok) {
        try {
          const parsed = JSON.parse(rawBody);
          if (parsed && parsed.ok === false) {
            throw new Error(parsed.error || 'Apps Script returned error');
          }
        } catch {
          // Non-JSON 200 OK (or Google redirect HTML) still means POST ran successfully unless status >= 400
        }
        return { deliveredVia: 'SMTP', fromTarget };
      }
      throw new Error(`Apps Script HTTP ${res.status}: ${rawBody.slice(0, 140)}`);
    } catch (err: any) {
      errorDetail = err?.message || 'Google Apps Script Webhook failed';
      console.warn('[OTP Apps Script Warning]', errorDetail);
      if (params.throwOnProdSmtpFailure && process.env.NODE_ENV === 'production') {
        throw new Error(`ইমেইল OTP পাঠানো যায়নি: ${errorDetail}`);
      }
    }
  } else if (smtp.provider === 'BREVO_API') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'api-key': smtp.pass,
        },
        body: JSON.stringify({
          sender: { name: safeSenderName, email: fromTarget },
          replyTo: { name: safeSenderName, email: aligned.replyToEmail },
          to: [{ email: cleanRecipient }],
          subject: params.subject,
          textContent: plainText,
          htmlContent: htmlBody,
          headers: {
            'X-Entity-Ref-ID': entityRefId,
          },
          tags: ['transactional-otp'],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return { deliveredVia: 'SMTP', fromTarget };
      }
      const errBody = await res.text().catch(() => '');
      throw new Error(`Brevo API HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    } catch (err: any) {
      errorDetail = err?.message || 'Brevo HTTPS API request failed';
      console.warn('[OTP Brevo API Warning]', errorDetail);
      if (params.throwOnProdSmtpFailure && process.env.NODE_ENV === 'production') {
        throw new Error(`ইমেইল OTP পাঠানো যায়নি: ${errorDetail}`);
      }
    }
  } else if (smtp.provider === 'RESEND_API') {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8500);
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${smtp.pass}`,
        },
        body: JSON.stringify({
          from: `${safeSenderName} <${fromTarget}>`,
          reply_to: aligned.replyToEmail,
          to: [cleanRecipient],
          subject: params.subject,
          text: plainText,
          html: htmlBody,
          headers: {
            'X-Entity-Ref-ID': entityRefId,
          },
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return { deliveredVia: 'SMTP', fromTarget };
      }
      const errBody = await res.text().catch(() => '');
      throw new Error(`Resend API HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    } catch (err: any) {
      errorDetail = err?.message || 'Resend HTTPS API request failed';
      console.warn('[OTP Resend API Warning]', errorDetail);
      if (params.throwOnProdSmtpFailure && process.env.NODE_ENV === 'production') {
        throw new Error(`ইমেইল OTP পাঠানো যায়নি: ${errorDetail}`);
      }
    }
  } else {
    const transporter = getMailer();
    if (!transporter) {
      errorDetail = 'SMTP Host, User এবং Gmail App Password সেট করা নেই (Source: Not Configured)।';
    } else {
      try {
        await Promise.race([
          transporter.sendMail({
            from: fromHeader,
            replyTo: aligned.replyToEmail,
            to: cleanRecipient,
            envelope: aligned.envelopeFrom
              ? { from: aligned.envelopeFrom, to: cleanRecipient }
              : undefined,
            subject: params.subject,
            text: plainText,
            html: htmlBody,
            messageId: `<otp-${entityRefId}@${messageDomain}>`,
            headers: {
              'X-Entity-Ref-ID': entityRefId,
              'X-Auto-Response-Suppress': 'OOF, AutoReply',
            },
          }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('SMTP timeout')), 7000)),
        ]);
        return { deliveredVia: 'SMTP', fromTarget };
      } catch (err: any) {
        const rawErr = err?.message || 'SMTP connection failed';
        errorDetail = /timeout|ETIMEDOUT/i.test(rawErr)
          ? `${rawErr} — Render Free প্ল্যানে SMTP (Port 587/465) ব্লক থাকে। অনুগ্রহ করে Email Provider হিসেবে "Google Apps Script (Free HTTPS)" বা "Brevo HTTPS API" ব্যবহার করুন।`
          : rawErr;
        console.warn('[OTP SMTP Warning]', errorDetail);
        if (params.throwOnProdSmtpFailure && process.env.NODE_ENV === 'production') {
          throw new Error(errorDetail);
        }
      }
    }
  }

  console.info(`[OTP Email Preview] From ${fromTarget} -> ${params.to} : ${params.otpCode}`);
  return {
    deliveredVia: 'PREVIEW_FALLBACK',
    fromTarget,
    previewCode: process.env.NODE_ENV !== 'production' ? params.otpCode : undefined,
    errorDetail,
  };
}

function toBangladeshIntlPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

function toE164Phone(phone: string): string {
  const clean = toBangladeshIntlPhone(phone);
  return clean.startsWith('+') ? clean : `+${clean}`;
}

export async function dispatchCustomSms(params: {
  toPhone: string;
  message: string;
  portalLabel?: string;
  otpCode?: string;
  throwOnProdSmsFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const sms = getEffectiveSmsCredentials();
  const fromTarget = sms.senderPhone || sms.senderId || 'UnknownPhys';
  const message = params.message;
  let errorDetail: string | undefined;

  if (sms.source === 'NONE') {
    errorDetail = 'SMS Gateway Provider, Webhook URL অথবা API Key কনফিগার করা নেই (Source: Not Configured)।';
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);

      let res: Response;
      if (sms.provider === 'BULKSMSBD') {
        const endpoint = sms.webhookUrl || 'https://bulksmsbd.net/api/smsapi';
        const payload = new URLSearchParams({
          api_key: sms.apiKey,
          type: 'text',
          number: toBangladeshIntlPhone(params.toPhone),
          senderid: sms.senderId,
          message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'GREENWEB') {
        const endpoint = sms.webhookUrl || 'https://api.greenweb.com.bd/api.php';
        const payload = new URLSearchParams({
          token: sms.apiKey,
          to: toBangladeshIntlPhone(params.toPhone),
          message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'TWILIO') {
        const endpoint =
          sms.webhookUrl ||
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
            sms.accountSid
          )}/Messages.json`;
        const [sidPart, authToken] = sms.apiKey.includes(':')
          ? sms.apiKey.split(':', 2)
          : [sms.accountSid, sms.apiKey];
        const basic = Buffer.from(`${sidPart}:${authToken}`, 'utf8').toString('base64');
        const payload = new URLSearchParams({
          To: toE164Phone(params.toPhone),
          From: sms.senderId.startsWith('+') ? sms.senderId : toE164Phone(sms.senderPhone),
          Body: message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'TEXTBEE') {
        const endpoint =
          sms.webhookUrl ||
          (sms.accountSid
            ? `https://api.textbee.dev/api/v1/gateway/devices/${encodeURIComponent(
                sms.accountSid
              )}/send-sms`
            : 'https://api.textbee.dev/api/v1/gateway/send-sms');
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': sms.apiKey,
          },
          body: JSON.stringify({
            recipients: [toE164Phone(params.toPhone)],
            message,
            ...(sms.accountSid ? { deviceId: sms.accountSid } : {}),
          }),
          signal: controller.signal,
        });
      } else {
        const urlCheck = await validatePublicWebhookUrl(sms.webhookUrl);
        if (!urlCheck.ok) {
          throw new Error(urlCheck.error);
        }
        res = await fetch(urlCheck.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sms.apiKey ? { Authorization: `Bearer ${sms.apiKey}` } : {}),
          },
          body: JSON.stringify({
            to: params.toPhone,
            from: sms.senderPhone,
            senderId: sms.senderId,
            message,
            ...(params.otpCode ? { otp: params.otpCode } : {}),
          }),
          signal: controller.signal,
        });
      }

      clearTimeout(timer);
      if (res.ok) {
        return { deliveredVia: 'SMS_GATEWAY', fromTarget };
      }
      const errBody = await res.text().catch(() => '');
      throw new Error(`SMS Gateway HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    } catch (err: any) {
      errorDetail = err?.message || 'SMS Gateway request failed';
      console.warn('[SMS Gateway Warning]', errorDetail);
      if (params.throwOnProdSmsFailure && process.env.NODE_ENV === 'production') {
        throw new Error(
          'SMS পাঠানো যায়নি (SMS Gateway ব্যর্থ)। অনুগ্রহ করে SMS Gateway ও API Key যাচাই করুন।'
        );
      }
    }
  }

  console.info(`[SMS Preview] From ${fromTarget} -> ${params.toPhone} : ${message}`);
  return {
    deliveredVia: 'PREVIEW_FALLBACK',
    fromTarget,
    previewCode:
      params.otpCode && process.env.NODE_ENV !== 'production' ? params.otpCode : undefined,
    errorDetail,
  };
}

export async function dispatchOtpSms(params: {
  toPhone: string;
  otpCode: string;
  portalLabel?: string;
  throwOnProdSmsFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const message = `${params.portalLabel || 'Unknown Of Physics'} OTP: ${params.otpCode} (Valid 5 mins)`;
  return dispatchCustomSms({
    toPhone: params.toPhone,
    message,
    portalLabel: params.portalLabel,
    otpCode: params.otpCode,
    throwOnProdSmsFailure: params.throwOnProdSmsFailure,
  });
}
