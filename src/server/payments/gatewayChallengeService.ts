import crypto from 'node:crypto';
import { dispatchOtpEmail, dispatchOtpSms } from '../otp/senderConfig.ts';

export type PaymentChannel = 'BKASH' | 'NAGAD' | 'ATM_CARD' | 'BANK';

export interface GatewayChallengeRecord {
  challengeId: string;
  userId: string;
  courseId: string;
  channel: PaymentChannel;
  promoCode?: string;
  payableAmount: number;
  maskedTarget: string;
  payerLabel: string;
  notifyEmail?: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 15 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;

const EPHEMERAL_PAYMENT_SECRET = crypto.randomBytes(32).toString('hex');

function getChallengeSecret(): string {
  const envSecret =
    process.env.MEDIA_TOKEN_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_PAYMENT_SECRET;
}

const challenges = new Map<string, GatewayChallengeRecord>();

function pruneExpiredChallenges(): void {
  const now = Date.now();
  for (const [id, rec] of challenges.entries()) {
    if (now > rec.expiresAt) {
      challenges.delete(id);
    }
  }
}

export function normalizeBdMobile(raw: string | undefined | null): string {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+8801') && digits.length >= 14) return digits.slice(3);
  if (digits.startsWith('8801') && digits.length >= 13) return digits.slice(2);
  return digits.replace(/^\+/, '');
}

export function isValidBdMobile(raw: string): boolean {
  return /^01[3-9]\d{8}$/.test(normalizeBdMobile(raw));
}

function maskMobile(mobile: string): string {
  if (mobile.length < 7) return '***';
  return `${mobile.slice(0, 3)}*****${mobile.slice(-3)}`;
}

function maskAccountNumber(acc: string): string {
  const clean = acc.trim();
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(Math.min(6, clean.length - 4))}${clean.slice(-4)}`;
}

function isValidCardExpiry(expiry: string): boolean {
  const match = /^(\d{2})\/(\d{2})$/.exec(expiry.trim());
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  return year > curYear || (year === curYear && month >= curMonth);
}

function hashChallengeCode(challengeId: string, code: string): string {
  return crypto
    .createHmac('sha256', getChallengeSecret())
    .update(`gw_otp:${challengeId}:${code}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function getChannelLabel(channel: PaymentChannel): string {
  switch (channel) {
    case 'BKASH':
      return 'bKash Wallet';
    case 'NAGAD':
      return 'Nagad Wallet';
    case 'ATM_CARD':
      return 'ATM / Debit / Credit Card';
    case 'BANK':
      return 'Bank Transfer';
  }
}

async function dispatchGatewayOtp(params: {
  channel: PaymentChannel;
  mobileTarget?: string;
  notifyEmail?: string;
  maskedTarget: string;
  amount: number;
  courseTitle: string;
  otpCode: string;
}): Promise<{ deliveredVia: 'SMS_GATEWAY' | 'SMTP' | 'PREVIEW_FALLBACK'; previewCode?: string }> {
  const { channel, mobileTarget, notifyEmail, maskedTarget, amount, courseTitle, otpCode } = params;

  if ((channel === 'BKASH' || channel === 'NAGAD') && mobileTarget) {
    const smsRes = await dispatchOtpSms({
      toPhone: mobileTarget,
      otpCode,
      portalLabel: `Unknown Of Physics ${getChannelLabel(channel)} (BDT ${amount})`,
    });
    if (smsRes.deliveredVia === 'SMS_GATEWAY') {
      return { deliveredVia: 'SMS_GATEWAY' };
    }
  }

  const cleanEmail = String(notifyEmail || '').trim().toLowerCase();
  if (cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) && !cleanEmail.endsWith('@uop-mobile.com')) {
    const emailRes = await dispatchOtpEmail({
      to: cleanEmail,
      otpCode,
      subject: `Unknown Of Physics — ${getChannelLabel(channel)} Payment Verification Code`,
      portalLabel: 'Unknown Of Physics · Payment Gateway',
      introText: `Course: "${courseTitle}" · Amount: BDT ${amount} · Account: ${maskedTarget}`,
    });
    if (emailRes.deliveredVia === 'SMTP') {
      return { deliveredVia: 'SMTP' };
    }
  }

  return {
    deliveredVia: 'PREVIEW_FALLBACK',
    previewCode: otpCode,
  };
}

export interface CreateGatewayChallengeInput {
  userId: string;
  courseId: string;
  courseTitle: string;
  channel: PaymentChannel;
  promoCode?: string;
  payableAmount: number;
  notifyEmail?: string;
  accountNumber?: string;
  cardNumber?: string;
  cardExpiry?: string;
  cardCvc?: string;
  cardHolderName?: string;
  bankName?: string;
  accountHolderName?: string;
}

export async function createGatewayPaymentChallenge(
  input: CreateGatewayChallengeInput
): Promise<
  | {
      ok: true;
      challengeId: string;
      channel: PaymentChannel;
      maskedTarget: string;
      amount: number;
      expiresInSeconds: number;
      deliveredVia: 'SMS_GATEWAY' | 'SMTP' | 'PREVIEW_FALLBACK';
      previewCode?: string;
    }
  | { ok: false; error: string }
> {
  pruneExpiredChallenges();

  let maskedTarget = '';
  let payerLabel = '';
  let mobileTarget: string | undefined;

  if (input.channel === 'BKASH' || input.channel === 'NAGAD') {
    const cleanMobile = normalizeBdMobile(input.accountNumber);
    if (!isValidBdMobile(cleanMobile)) {
      return {
        ok: false,
        error: `সঠিক ১১-সংখ্যার ${input.channel === 'BKASH' ? 'বিকাশ' : 'নগদ'} মোবাইল নম্বর (01XXXXXXXXX) দিন।`,
      };
    }
    mobileTarget = cleanMobile;
    maskedTarget = maskMobile(cleanMobile);
    payerLabel = `${input.channel}:${maskedTarget}`;
  } else if (input.channel === 'ATM_CARD') {
    const cleanCard = String(input.cardNumber || '').replace(/[\s-]/g, '');
    if (!/^\d{13,19}$/.test(cleanCard)) {
      return {
        ok: false,
        error: 'সঠিক ১৩ থেকে ১৯ সংখ্যার ATM / ডেবিট / ক্রেডিট কার্ড নম্বর দিন।',
      };
    }
    if (!isValidCardExpiry(String(input.cardExpiry || ''))) {
      return {
        ok: false,
        error: 'কার্ডের মেয়াদ (MM/YY) সঠিক এবং কার্যকর হতে হবে।',
      };
    }
    if (!/^\d{3,4}$/.test(String(input.cardCvc || '').trim())) {
      return {
        ok: false,
        error: 'কার্ডের পেছনের ৩ বা ৪ সংখ্যার CVC/CVV কোড দিন।',
      };
    }
    const holder = String(input.cardHolderName || '').trim();
    if (holder.length < 2) {
      return {
        ok: false,
        error: 'কার্ড হোল্ডারের নাম লিখুন।',
      };
    }
    const last4 = cleanCard.slice(-4);
    // Security: discard full PAN and CVV immediately; never retain them
    maskedTarget = `Card **** ${last4}`;
    payerLabel = `${holder} (${maskedTarget})`;
  } else if (input.channel === 'BANK') {
    const bank = String(input.bankName || '').trim();
    const acc = String(input.accountNumber || '').trim();
    const holder = String(input.accountHolderName || '').trim();
    if (bank.length < 2) {
      return {
        ok: false,
        error: 'অনুগ্রহ করে ব্যাংকের নাম নির্বাচন করুন বা লিখুন।',
      };
    }
    if (acc.length < 6) {
      return {
        ok: false,
        error: 'সঠিক ব্যাংক অ্যাকাউন্ট নম্বর বা অনলাইন ব্যাংকিং আইডি লিখুন।',
      };
    }
    if (holder.length < 2) {
      return {
        ok: false,
        error: 'অ্যাকাউন্ট হোল্ডারের নাম লিখুন।',
      };
    }
    maskedTarget = `${bank} (${maskAccountNumber(acc)})`;
    payerLabel = `${holder} - ${maskedTarget}`;
  }

  const challengeId = `gw_${crypto.randomBytes(12).toString('hex')}`;
  const otpCode = String(crypto.randomInt(100000, 999999));
  const now = Date.now();

  const record: GatewayChallengeRecord = {
    challengeId,
    userId: input.userId,
    courseId: input.courseId,
    channel: input.channel,
    promoCode: input.promoCode,
    payableAmount: input.payableAmount,
    maskedTarget,
    payerLabel,
    notifyEmail: input.notifyEmail,
    otpHash: hashChallengeCode(challengeId, otpCode),
    expiresAt: now + CHALLENGE_TTL_MS,
    attempts: 0,
    lastSentAt: now,
  };

  challenges.set(challengeId, record);

  const delivery = await dispatchGatewayOtp({
    channel: input.channel,
    mobileTarget,
    notifyEmail: input.notifyEmail,
    maskedTarget,
    amount: input.payableAmount,
    courseTitle: input.courseTitle,
    otpCode,
  });

  return {
    ok: true,
    challengeId,
    channel: input.channel,
    maskedTarget,
    amount: input.payableAmount,
    expiresInSeconds: Math.round(CHALLENGE_TTL_MS / 1000),
    deliveredVia: delivery.deliveredVia,
    ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
  };
}

export async function resendGatewayPaymentChallenge(
  challengeId: string,
  courseTitle: string
): Promise<
  | {
      ok: true;
      deliveredVia: 'SMS_GATEWAY' | 'SMTP' | 'PREVIEW_FALLBACK';
      previewCode?: string;
      expiresInSeconds: number;
    }
  | { ok: false; error: string; retryAfterSec?: number }
> {
  pruneExpiredChallenges();
  const record = challenges.get(challengeId);
  if (!record) {
    return { ok: false, error: 'পেমেন্ট সেশনের মেয়াদ শেষ হয়ে গেছে। আবার চেষ্টা করুন।' };
  }
  const now = Date.now();
  const elapsed = now - record.lastSentAt;
  if (elapsed < RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
    return {
      ok: false,
      retryAfterSec,
      error: `নতুন ভেরিফিকেশন কোড পাঠাতে ${retryAfterSec} সেকেন্ড অপেক্ষা করুন।`,
    };
  }

  const otpCode = String(crypto.randomInt(100000, 999999));
  record.otpHash = hashChallengeCode(challengeId, otpCode);
  record.expiresAt = now + CHALLENGE_TTL_MS;
  record.attempts = 0;
  record.lastSentAt = now;

  const delivery = await dispatchGatewayOtp({
    channel: record.channel,
    notifyEmail: record.notifyEmail,
    maskedTarget: record.maskedTarget,
    amount: record.payableAmount,
    courseTitle,
    otpCode,
  });

  return {
    ok: true,
    deliveredVia: delivery.deliveredVia,
    expiresInSeconds: Math.round(CHALLENGE_TTL_MS / 1000),
    ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
  };
}

export function verifyAndConsumeGatewayChallenge(params: {
  challengeId: string;
  userId: string;
  courseId: string;
  verificationCode: string;
  pinOrPassword: string;
}): { ok: true; record: GatewayChallengeRecord } | { ok: false; status: number; error: string } {
  pruneExpiredChallenges();
  const record = challenges.get(params.challengeId);
  if (!record) {
    return {
      ok: false,
      status: 400,
      error: 'ভেরিফিকেশন সেশনের মেয়াদ শেষ হয়ে গেছে। অনুগ্রহ করে নতুন করে কোড নিন।',
    };
  }

  if (record.userId !== params.userId || record.courseId !== params.courseId) {
    return {
      ok: false,
      status: 403,
      error: 'অবৈধ পেমেন্ট সেশন অনুরোধ।',
    };
  }

  if (Date.now() > record.expiresAt) {
    challenges.delete(params.challengeId);
    return {
      ok: false,
      status: 400,
      error: 'ভেরিফিকেশন কোডের মেয়াদ শেষ হয়ে গেছে। নতুন কোড পাঠান।',
    };
  }

  const cleanCode = String(params.verificationCode || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return {
      ok: false,
      status: 400,
      error: 'সঠিক ৬-সংখ্যার ভেরিফিকেশন কোড লিখুন।',
    };
  }

  const expectedHash = hashChallengeCode(params.challengeId, cleanCode);
  if (!timingSafeHexEqual(expectedHash, record.otpHash)) {
    record.attempts += 1;
    if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
      challenges.delete(params.challengeId);
      return {
        ok: false,
        status: 401,
        error: 'একাধিকবার ভুল ভেরিফিকেশন কোড দেওয়ায় সেশন বাতিল হয়েছে। অনুগ্রহ করে নতুন করে চেষ্টা করুন।',
      };
    }
    const left = MAX_VERIFY_ATTEMPTS - record.attempts;
    return {
      ok: false,
      status: 401,
      error: `ভেরিফিকেশন কোড সঠিক নয়। আর ${left} বার চেষ্টা করতে পারবেন।`,
    };
  }

  // Validate channel-specific PIN / Password (never stored or logged)
  const cleanPin = String(params.pinOrPassword || '').trim();
  if (record.channel === 'BKASH' && !/^\d{5}$/.test(cleanPin)) {
    return {
      ok: false,
      status: 400,
      error: 'বিকাশ পেমেন্ট নিশ্চিত করতে সঠিক ৫-সংখ্যার bKash PIN দিন।',
    };
  }
  if (record.channel === 'NAGAD' && !/^\d{4}$/.test(cleanPin)) {
    return {
      ok: false,
      status: 400,
      error: 'নগদ পেমেন্ট নিশ্চিত করতে সঠিক ৪-সংখ্যার Nagad PIN দিন।',
    };
  }
  if (record.channel === 'ATM_CARD' && cleanPin.length < 4) {
    return {
      ok: false,
      status: 400,
      error: 'সঠিক ৪-সংখ্যার ATM PIN অথবা 3D-Secure কার্ড পাসওয়ার্ড দিন।',
    };
  }
  if (record.channel === 'BANK' && cleanPin.length < 4) {
    return {
      ok: false,
      status: 400,
      error: 'ব্যাংক ট্রান্সফার নিশ্চিত করতে কমপক্ষে ৪ অক্ষরের ব্যাংকিং পাসওয়ার্ড / T-PIN দিন।',
    };
  }

  // Consume one-time challenge immediately upon verification
  challenges.delete(params.challengeId);
  return { ok: true, record };
}
