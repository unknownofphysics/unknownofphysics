import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  getDataDir,
  markStudentDeletedInCloud,
  notifyDataFileChanged,
  registerDataCacheReset,
} from '../storage/dataDir.ts';
import { dispatchOtpEmail, dispatchOtpSms } from '../otp/senderConfig.ts';

export interface StudentLockedIdentity {
  fullName?: boolean;
  fatherName?: boolean;
  motherName?: boolean;
  parentPhone?: boolean;
}

export interface StudentAccountRecord {
  id: string;
  studentId: string; // Sequential Roll: UOP-00001, UOP-00002, ...
  userId: string | null;
  passwordHash: string | null;
  activeSessionJti?: string | null;
  adminCreated?: boolean;
  otpVerified: boolean;
  verifiedChannel: 'email' | 'phone';
  email: string;
  phone: string;
  full_name: string;
  fatherName: string;
  motherName: string;
  gender?: string;
  bloodGroup: string;
  parentPhone: string;
  address: string;
  institute: string;
  studentClass: string;
  sscYear: string;
  hscYear: string;
  avatar_url: string;
  lockedIdentity?: StudentLockedIdentity;
  createdAt: string;
  updatedAt: string;
}

export interface PublicStudentUser {
  id: string;
  email: string;
  user_metadata: {
    full_name: string;
    avatar_url: string;
    studentId: string;
    userId?: string;
    hasPassword?: boolean;
    adminCreated?: boolean;
    mobile: string;
    address: string;
    fatherName: string;
    motherName: string;
    gender: string;
    bloodGroup: string;
    parentPhone: string;
    institute: string;
    studentClass: string;
    sscYear: string;
    hscYear: string;
    isVerified: boolean;
    qrToken: string;
    lockedIdentity: {
      fullName: boolean;
      fatherName: boolean;
      motherName: boolean;
      parentPhone: boolean;
    };
  };
}

interface StudentsDatabaseState {
  students: StudentAccountRecord[];
  nextRollCounter: number;
}

interface StudentOtpChallenge {
  challengeId: string;
  purpose: 'login' | 'reset';
  channel: 'email' | 'phone';
  identifier: string; // normalized email or normalized phone
  fullNameHint?: string;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  lastSentAt: number;
}

export interface VerifiedStudentSession {
  jti: string;
  sub: string; // StudentAccountRecord.id
  studentId: string;
  exp: number;
}

interface SetupTicketPayload {
  tid: string;
  purpose?: 'setup' | 'reset' | 'admin_first_password';
  channel: 'email' | 'phone';
  identifier: string;
  studentInternalId?: string;
  fullNameHint?: string;
  exp: number;
}

const DATA_DIR = getDataDir();
const STUDENTS_DB_FILE = path.join(DATA_DIR, 'students-db.json');
const STUDENT_SECRET_FILE = path.join(DATA_DIR, '.student-qr-secret');
const STUDENT_OTP_FILE = path.join(DATA_DIR, '.student-otp-challenges.json');

let cachedDiskStudentSecret: string | null = null;

function getStudentSecret(): string {
  const fromEnv =
    process.env.STUDENT_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.MEDIA_TOKEN_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  if (cachedDiskStudentSecret) return cachedDiskStudentSecret;

  try {
    if (fs.existsSync(STUDENT_SECRET_FILE)) {
      const existing = fs.readFileSync(STUDENT_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        cachedDiskStudentSecret = existing;
        return cachedDiskStudentSecret;
      }
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(STUDENT_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    notifyDataFileChanged('.student-qr-secret');
    cachedDiskStudentSecret = generated;
    return cachedDiskStudentSecret;
  } catch {
    cachedDiskStudentSecret = crypto.randomBytes(32).toString('hex');
    return cachedDiskStudentSecret;
  }
}

let memoryState: StudentsDatabaseState | null = null;
const byIdIndex = new Map<string, StudentAccountRecord>();
const byUserIdIndex = new Map<string, StudentAccountRecord>();
const byEmailIndex = new Map<string, StudentAccountRecord>();
const byPhoneIndex = new Map<string, StudentAccountRecord>();

const consumedSetupTickets = new Set<string>();
const revokedStudentJtis = new Set<string>();

registerDataCacheReset(() => {
  memoryState = null;
  cachedDiskStudentSecret = null;
  byIdIndex.clear();
  byUserIdIndex.clear();
  byEmailIndex.clear();
  byPhoneIndex.clear();
});

function loadStudentOtpChallenges(): Record<string, StudentOtpChallenge> {
  const now = Date.now();
  try {
    if (fs.existsSync(STUDENT_OTP_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STUDENT_OTP_FILE, 'utf8')) as Record<
        string,
        StudentOtpChallenge
      >;
      const active: Record<string, StudentOtpChallenge> = {};
      if (parsed && typeof parsed === 'object') {
        for (const [id, ch] of Object.entries(parsed)) {
          if (ch && typeof ch.expiresAt === 'number' && now <= ch.expiresAt) {
            active[id] = ch;
          }
        }
      }
      return active;
    }
  } catch {
    // ignore corrupt OTP store
  }
  return {};
}

function saveStudentOtpChallenges(map: Record<string, StudentOtpChallenge>): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${STUDENT_OTP_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(map), 'utf8');
    fs.renameSync(tmpFile, STUDENT_OTP_FILE);
    notifyDataFileChanged('.student-otp-challenges.json');
  } catch (err) {
    console.warn('[StudentOTP] Failed saving challenge map:', err);
  }
}

let mutationQueue: Promise<unknown> = Promise.resolve();

export function normalizeStudentEmail(email: string | undefined | null): string {
  return String(email || '').trim().toLowerCase();
}

export function normalizeStudentPhone(phone: string | undefined | null): string {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+8801') && digits.length >= 14) {
    return digits.slice(3); // 01XXXXXXXXX
  }
  if (digits.startsWith('8801') && digits.length >= 13) {
    return digits.slice(2); // 01XXXXXXXXX
  }
  return digits.replace(/^\+/, '');
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isRealStudentEmail(email: string | undefined | null): boolean {
  const clean = normalizeStudentEmail(email);
  return Boolean(clean && isValidEmail(clean) && !clean.endsWith('@uop-mobile.com'));
}

export function normalizeStudentNameForMatch(name: string | undefined | null): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isValidPhone(phone: string): boolean {
  const clean = normalizeStudentPhone(phone);
  return /^\d{10,15}$/.test(clean);
}

export function maskStudentTarget(channel: 'email' | 'phone', identifier: string): string {
  if (channel === 'email') {
    const [local, domain] = identifier.split('@');
    if (!local || !domain) return '***';
    const vis = local.slice(0, Math.min(2, local.length));
    return `${vis}${'*'.repeat(Math.max(3, local.length - vis.length))}@${domain}`;
  }
  if (identifier.length < 6) return '***';
  return `${identifier.slice(0, 3)}*****${identifier.slice(-3)}`;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function hashStudentPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyStudentPasswordHash(plainPassword: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(plainPassword, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function rebuildStudentIndexes(state: StudentsDatabaseState): void {
  byIdIndex.clear();
  byUserIdIndex.clear();
  byEmailIndex.clear();
  byPhoneIndex.clear();

  for (const st of state.students) {
    byIdIndex.set(st.id, st);
    if (st.userId) {
      byUserIdIndex.set(st.userId.trim().toLowerCase(), st);
    }
    if (st.email && !st.email.endsWith('@uop-mobile.com')) {
      byEmailIndex.set(normalizeStudentEmail(st.email), st);
    }
    if (st.phone) {
      byPhoneIndex.set(normalizeStudentPhone(st.phone), st);
    }
  }
}

function loadStudentsState(): StudentsDatabaseState {
  if (memoryState) return memoryState;
  try {
    if (fs.existsSync(STUDENTS_DB_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(STUDENTS_DB_FILE, 'utf8')
      ) as Partial<StudentsDatabaseState>;
      memoryState = {
        students: Array.isArray(parsed.students) ? parsed.students : [],
        nextRollCounter: typeof parsed.nextRollCounter === 'number' ? parsed.nextRollCounter : 0,
      };
      rebuildStudentIndexes(memoryState);
      return memoryState;
    }
  } catch {
    // ignore corrupt state
  }
  memoryState = { students: [], nextRollCounter: 0 };
  rebuildStudentIndexes(memoryState);
  return memoryState;
}

function persistStudentsState(state: StudentsDatabaseState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${STUDENTS_DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, STUDENTS_DB_FILE);
  notifyDataFileChanged('students-db.json');
}

function withStudentsLock<T>(fn: (state: StudentsDatabaseState) => Promise<T> | T): Promise<T> {
  const next = mutationQueue.then(async () => {
    const state = loadStudentsState();
    const res = await fn(state);
    rebuildStudentIndexes(state);
    persistStudentsState(state);
    return res;
  });
  mutationQueue = next.catch(() => undefined);
  return next;
}

/**
 * Computes next sequential Roll following exact UOP-00001 rule across server & client records.
 */
function allocateNextStudentRoll(state: StudentsDatabaseState, clientMaxRoll = 0): string {
  let maxNum = Math.max(state.nextRollCounter || 0, Number(clientMaxRoll) || 0);
  for (const s of state.students) {
    if (typeof s.studentId === 'string' && s.studentId.startsWith('UOP-')) {
      const parsed = parseInt(s.studentId.split('-')[1], 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  const nextNum = maxNum + 1;
  state.nextRollCounter = nextNum;
  return `UOP-${String(nextNum).padStart(5, '0')}`;
}

function computeStudentQrFingerprint(rec: StudentAccountRecord): string {
  return crypto
    .createHmac('sha256', getStudentSecret())
    .update(`qr_fp:${rec.id}:${rec.studentId}:${rec.createdAt}`)
    .digest('hex')
    .slice(0, 10);
}

export function signStudentQrToken(rec: StudentAccountRecord): string {
  const payload = {
    v: 1,
    sid: rec.id,
    roll: rec.studentId,
    fp: computeStudentQrFingerprint(rec),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getStudentSecret())
    .update(`st_qr:${encoded}`)
    .digest('base64url');
  return `UOP1.${encoded}.${sig}`;
}

export function verifyStudentQrTokenAndLookup(rawQr: string):
  | { ok: true; student: StudentAccountRecord; roll: string }
  | {
      ok: false;
      code:
        | 'INVALID_FORMAT'
        | 'TAMPERED_SIGNATURE'
        | 'NOT_FOUND'
        | 'MISMATCHED_RECORD'
        | 'DUPLICATE_ROLL'
        | 'UNVERIFIED_STUDENT';
      error: string;
    } {
  const trimmed = String(rawQr || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error: 'QR কোড বা রোল নম্বর খালি রয়েছে।',
    };
  }

  const state = loadStudentsState();

  // Direct Verified Student Roll Number lookup (e.g. UOP-00001)
  if (!trimmed.startsWith('UOP1.') && /^UOP-[A-Z0-9_-]{2,}$/i.test(trimmed)) {
    const normalizedRollInput = trimmed.toUpperCase();
    const matches = state.students.filter(
      (s) => String(s.studentId || '').trim().toUpperCase() === normalizedRollInput
    );
    if (matches.length === 0) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: `রোল নম্বর (${normalizedRollInput}) ডাটাবেসে পাওয়া যায়নি।`,
      };
    }
    if (matches.length > 1) {
      return {
        ok: false,
        code: 'DUPLICATE_ROLL',
        error: `ডুপ্লিকেট রোল (${normalizedRollInput}) শনাক্ত হয়েছে!`,
      };
    }
    const student = matches[0];
    if (!student.otpVerified) {
      return {
        ok: false,
        code: 'UNVERIFIED_STUDENT',
        error: `রোল নম্বর (${normalizedRollInput}) এখনো ভেরিফায়েড নয়।`,
      };
    }
    return { ok: true, student, roll: student.studentId };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'UOP1' || !parts[1] || !parts[2]) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error:
        'অবৈধ বা ভুয়া QR কোড! এটি Unknown Of Physics-এর অফিসিয়াল ভেরিফায়েড ID Card QR বা রোল নয়।',
    };
  }

  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getStudentSecret())
    .update(`st_qr:${encoded}`)
    .digest('base64url');

  if (!timingSafeEqualStr(sig, expectedSig)) {
    return {
      ok: false,
      code: 'TAMPERED_SIGNATURE',
      error: 'ভুয়া বা পরিবর্তিত QR কোড! ডিজিটাল সিগনেচার মেলেনি।',
    };
  }

  let parsed: { v?: number; sid?: string; roll?: string; fp?: string };
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error: 'QR কোডের ডেটা পড়া সম্ভব হয়নি।',
    };
  }

  if (parsed.v !== 1 || !parsed.sid || !parsed.roll || !parsed.fp) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      error: 'QR কোডের তথ্য অসম্পূর্ণ।',
    };
  }

  const student = byIdIndex.get(parsed.sid);
  if (!student) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      error:
        'এই QR কোডের বিপরীতে কোনো শিক্ষার্থী অ্যাকাউন্ট খুঁজে পাওয়া যায়নি (হয়তো ডিলিট করা হয়েছে)।',
    };
  }

  const normalizedRoll = String(student.studentId || '').trim().toUpperCase();
  const payloadRoll = String(parsed.roll || '').trim().toUpperCase();
  if (
    normalizedRoll !== payloadRoll ||
    !timingSafeEqualStr(parsed.fp, computeStudentQrFingerprint(student))
  ) {
    return {
      ok: false,
      code: 'MISMATCHED_RECORD',
      error: 'ডুপ্লিকেট বা অমিল QR কোড! শিক্ষার্থীর বর্তমান রোল/আইডির সাথে QR কোডটি মিলছে না।',
    };
  }

  const sameRollCount = state.students.filter(
    (s) => String(s.studentId || '').trim().toUpperCase() === normalizedRoll
  ).length;
  if (sameRollCount !== 1) {
    return {
      ok: false,
      code: 'DUPLICATE_ROLL',
      error: 'ডুপ্লিকেট রোল শনাক্ত হয়েছে! এই QR কোডটি ব্যবহারযোগ্য নয়।',
    };
  }

  return { ok: true, student, roll: student.studentId };
}

export function getResolvedLockedIdentity(rec: StudentAccountRecord): {
  fullName: boolean;
  fatherName: boolean;
  motherName: boolean;
  parentPhone: boolean;
} {
  const explicit = rec.lockedIdentity || {};
  return {
    fullName: false,
    fatherName:
      typeof explicit.fatherName === 'boolean'
        ? explicit.fatherName
        : Boolean(rec.fatherName?.trim()),
    motherName:
      typeof explicit.motherName === 'boolean'
        ? explicit.motherName
        : Boolean(rec.motherName?.trim()),
    parentPhone:
      typeof explicit.parentPhone === 'boolean'
        ? explicit.parentPhone
        : Boolean(rec.parentPhone?.trim()),
  };
}

export function toPublicStudentUser(rec: StudentAccountRecord): PublicStudentUser {
  const avatarFallback = `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
    rec.userId || rec.email || rec.phone || rec.id
  )}`;
  return {
    id: rec.id,
    email: rec.email,
    user_metadata: {
      full_name: rec.full_name,
      avatar_url: rec.avatar_url || avatarFallback,
      studentId: rec.studentId,
      userId: rec.userId || undefined,
      hasPassword: Boolean(rec.passwordHash),
      adminCreated: Boolean(rec.adminCreated),
      mobile: rec.phone || '',
      address: rec.address || '',
      fatherName: rec.fatherName || '',
      motherName: rec.motherName || '',
      gender: rec.gender || '',
      bloodGroup: rec.bloodGroup || '',
      parentPhone: rec.parentPhone || '',
      institute: rec.institute || '',
      studentClass: rec.studentClass || '',
      sscYear: rec.sscYear || '',
      hscYear: rec.hscYear || '',
      isVerified: Boolean(rec.otpVerified),
      qrToken: signStudentQrToken(rec),
      lockedIdentity: getResolvedLockedIdentity(rec),
    },
  };
}

export function findStudentByChannel(
  channel: 'email' | 'phone',
  identifier: string
): StudentAccountRecord | null {
  loadStudentsState();
  if (channel === 'email') {
    return byEmailIndex.get(normalizeStudentEmail(identifier)) || null;
  }
  return byPhoneIndex.get(normalizeStudentPhone(identifier)) || null;
}

export function findStudentById(id: string): StudentAccountRecord | null {
  loadStudentsState();
  return byIdIndex.get(id) || null;
}

export function findStudentByRoll(roll: string): StudentAccountRecord | null {
  const clean = String(roll || '').trim().toUpperCase();
  if (!clean) return null;
  const state = loadStudentsState();
  return (
    state.students.find(
      (s) => String(s.studentId || '').trim().toUpperCase() === clean
    ) || null
  );
}

export function listAllPublicStudents(): PublicStudentUser[] {
  const state = loadStudentsState();
  return state.students.map(toPublicStudentUser);
}

function hashOtp(challengeId: string, otp: string): string {
  return crypto
    .createHmac('sha256', getStudentSecret())
    .update(`student_otp:${challengeId}:${otp}`)
    .digest('hex');
}

async function dispatchStudentOtp(
  channel: 'email' | 'phone',
  identifier: string,
  otpCode: string
): Promise<{
  deliveredVia: 'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
}> {
  if (channel === 'email') {
    return dispatchOtpEmail({
      to: identifier,
      otpCode,
      subject: 'Your Unknown Of Physics verification code',
      portalLabel: 'Unknown Of Physics · Student Portal',
      introText: 'নিচের ৬-সংখ্যার ভেরিফিকেশন কোডটি ব্যবহার করে আপনার অ্যাকাউন্ট নিশ্চিত করুন:',
    });
  }

  return dispatchOtpSms({
    toPhone: identifier,
    otpCode,
    portalLabel: 'Unknown Of Physics',
  });
}

export async function createStudentOtpChallenge(params: {
  channel: 'email' | 'phone';
  identifier: string;
  fullNameHint?: string;
  purpose?: 'login' | 'reset';
}): Promise<{
  ok: boolean;
  error?: string;
  retryAfterSec?: number;
  challengeId?: string;
  maskedTarget?: string;
  fromTarget?: string;
  expiresInSeconds?: number;
  deliveredVia?: 'SMTP' | 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  previewCode?: string;
  accountExists?: boolean;
  hasPasswordSetup?: boolean;
}> {
  const purpose = params.purpose === 'reset' ? 'reset' : 'login';
  if (purpose === 'reset' && params.channel !== 'email') {
    return {
      ok: false,
      error:
        'পাসওয়ার্ড পরিবর্তন বা রিসেট করতে নিবন্ধিত Email-এ OTP যাচাই করা বাধ্যতামূলক। একাউন্টে Email না থাকলে অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  const cleanIdentifier =
    params.channel === 'email'
      ? normalizeStudentEmail(params.identifier)
      : normalizeStudentPhone(params.identifier);

  if (params.channel === 'email' && !isValidEmail(cleanIdentifier)) {
    return { ok: false, error: 'সঠিক ইমেইল ঠিকানা লিখুন।' };
  }
  if (params.channel === 'phone' && !isValidPhone(cleanIdentifier)) {
    return { ok: false, error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' };
  }

  const existing = findStudentByChannel(params.channel, cleanIdentifier);
  if (purpose === 'reset' && (!existing || !existing.otpVerified || !isRealStudentEmail(existing.email))) {
    return {
      ok: false,
      error:
        'এই ইমেইলে কোনো নিবন্ধিত শিক্ষার্থী অ্যাকাউন্ট পাওয়া যায়নি। একাউন্টে ইমেইল যুক্ত না থাকলে অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  const now = Date.now();
  const challenges = loadStudentOtpChallenges();
  // Prune expired & check cooldown on active challenge for same target
  for (const [id, ch] of Object.entries(challenges)) {
    if (ch.channel === params.channel && ch.identifier === cleanIdentifier) {
      const elapsed = Math.floor((now - ch.lastSentAt) / 1000);
      if (elapsed < 12) {
        return {
          ok: false,
          retryAfterSec: 12 - elapsed,
          error: `নতুন OTP পাঠাতে ${12 - elapsed} সেকেন্ড অপেক্ষা করুন।`,
        };
      }
      delete challenges[id];
    }
  }

  const challengeId = crypto.randomBytes(16).toString('hex');
  const otpCode = String(crypto.randomInt(100000, 1000000));

  challenges[challengeId] = {
    challengeId,
    purpose,
    channel: params.channel,
    identifier: cleanIdentifier,
    fullNameHint: params.fullNameHint?.trim(),
    otpHash: hashOtp(challengeId, otpCode),
    expiresAt: now + 5 * 60_000,
    attempts: 0,
    lastSentAt: now,
  };
  saveStudentOtpChallenges(challenges);

  const dispatch = await dispatchStudentOtp(params.channel, cleanIdentifier, otpCode);

  return {
    ok: true,
    challengeId,
    maskedTarget: maskStudentTarget(params.channel, cleanIdentifier),
    fromTarget: dispatch.fromTarget,
    expiresInSeconds: 300,
    deliveredVia: dispatch.deliveredVia,
    previewCode: dispatch.previewCode,
    accountExists: Boolean(existing),
    hasPasswordSetup: Boolean(existing?.userId && existing?.passwordHash && existing?.otpVerified),
  };
}

function signSetupTicket(payload: SetupTicketPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getStudentSecret())
    .update(`setup:${encoded}`)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySetupTicket(ticket: string): SetupTicketPayload | null {
  const parts = String(ticket || '').split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getStudentSecret())
    .update(`setup:${encoded}`)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SetupTicketPayload;
    if (!payload.tid || !payload.exp || Date.now() / 1000 > payload.exp) return null;
    if (consumedSetupTickets.has(payload.tid)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function verifyStudentOtpChallenge(
  challengeId: string,
  codeInput: string
): Promise<
  | {
      ok: true;
      needsPasswordSetup: false;
      needsPasswordReset?: false;
      student: StudentAccountRecord;
    }
  | {
      ok: true;
      needsPasswordSetup: true;
      needsPasswordReset?: false;
      setupTicket: string;
      channel: 'email' | 'phone';
      identifier: string;
      suggestedUserId: string;
      fullNameHint?: string;
    }
  | {
      ok: true;
      needsPasswordSetup: false;
      needsPasswordReset: true;
      resetTicket: string;
      channel: 'email' | 'phone';
      identifier: string;
      userIdHint?: string;
      fullNameHint?: string;
    }
  | { ok: false; error: string }
> {
  const challenges = loadStudentOtpChallenges();
  const challenge = challenges[challengeId];
  const now = Date.now();
  if (!challenge) {
    return { ok: false, error: 'OTP সেশন পাওয়া যায়নি বা ইতিমধ্যে ব্যবহৃত হয়েছে।' };
  }
  if (now > challenge.expiresAt) {
    delete challenges[challengeId];
    saveStudentOtpChallenges(challenges);
    return { ok: false, error: 'OTP কোডের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে নতুন OTP নিন।' };
  }
  if (challenge.attempts >= 5) {
    delete challenges[challengeId];
    saveStudentOtpChallenges(challenges);
    return { ok: false, error: 'অনেকবার ভুল OTP দেওয়া হয়েছে। অনুগ্রহ করে পুনরায় OTP পাঠান।' };
  }

  const cleanCode = String(codeInput || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    challenge.attempts += 1;
    challenges[challengeId] = challenge;
    saveStudentOtpChallenges(challenges);
    return { ok: false, error: '৬-সংখ্যার সঠিক OTP কোড লিখুন।' };
  }

  if (!timingSafeEqualStr(hashOtp(challengeId, cleanCode), challenge.otpHash)) {
    challenge.attempts += 1;
    challenges[challengeId] = challenge;
    saveStudentOtpChallenges(challenges);
    const remaining = Math.max(0, 5 - challenge.attempts);
    return {
      ok: false,
      error:
        remaining > 0
          ? `ভুল OTP কোড। আর ${remaining} বার চেষ্টা করতে পারবেন।`
          : 'অনেকবার ভুল OTP দেওয়া হয়েছে। পুনরায় কোড পাঠান।',
    };
  }

  delete challenges[challengeId];
  saveStudentOtpChallenges(challenges);
  const existing = findStudentByChannel(challenge.channel, challenge.identifier);

  if (challenge.purpose === 'reset') {
    if (!existing) {
      return { ok: false, error: 'শিক্ষার্থী অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
    }
    const resetTicket = signSetupTicket({
      tid: crypto.randomBytes(12).toString('hex'),
      purpose: 'reset',
      channel: challenge.channel,
      identifier: challenge.identifier,
      fullNameHint: existing.full_name,
      exp: Math.floor(Date.now() / 1000) + 15 * 60,
    });
    return {
      ok: true,
      needsPasswordSetup: false,
      needsPasswordReset: true,
      resetTicket,
      channel: challenge.channel,
      identifier: challenge.identifier,
      userIdHint: existing.userId,
      fullNameHint: existing.full_name,
    };
  }

  if (existing && existing.passwordHash) {
    // Ensure otpVerified is marked true cleanly
    if (!existing.otpVerified) {
      await withStudentsLock((state) => {
        const target = state.students.find((s) => s.id === existing.id);
        if (target) {
          target.otpVerified = true;
          target.updatedAt = new Date().toISOString();
        }
      });
    }
    const fresh = findStudentById(existing.id) || existing;
    return { ok: true, needsPasswordSetup: false, student: fresh };
  }

  const suggestedRaw =
    challenge.channel === 'email'
      ? challenge.identifier.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '')
      : `uop_${challenge.identifier.slice(-6)}`;
  const suggestedUserId = (suggestedRaw.length >= 3 ? suggestedRaw : `std_${Date.now().toString().slice(-4)}`).slice(0, 24);

  const setupTicket = signSetupTicket({
    tid: crypto.randomBytes(12).toString('hex'),
    purpose: 'setup',
    channel: challenge.channel,
    identifier: challenge.identifier,
    fullNameHint: challenge.fullNameHint || existing?.full_name,
    exp: Math.floor(Date.now() / 1000) + 15 * 60,
  });

  return {
    ok: true,
    needsPasswordSetup: true,
    setupTicket,
    channel: challenge.channel,
    identifier: challenge.identifier,
    suggestedUserId,
    fullNameHint: challenge.fullNameHint || existing?.full_name,
  };
}

export async function completeStudentCredentialSetup(params: {
  setupTicket: string;
  userId: string;
  password: string;
  fullName?: string;
  clientMaxRoll?: number;
}): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; status: number; error: string }> {
  const payload = verifySetupTicket(params.setupTicket);
  if (!payload) {
    return {
      ok: false,
      status: 401,
      error: 'OTP ভেরিফিকেশন টিকিট মেয়াদোত্তীর্ণ। অনুগ্রহ করে পুনরায় OTP ভেরিফাই করুন।',
    };
  }

  const cleanUserId = String(params.userId || '').trim();
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUserId)) {
    return {
      ok: false,
      status: 400,
      error: 'User ID ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে (শুধুমাত্র অক্ষর, সংখ্যা, _, ., -)।',
    };
  }

  const password = String(params.password || '');
  if (password.length < 6) {
    return {
      ok: false,
      status: 400,
      error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।',
    };
  }

  return withStudentsLock((state) => {
    const existingByChannel =
      payload.channel === 'email'
        ? state.students.find((s) => normalizeStudentEmail(s.email) === payload.identifier)
        : state.students.find((s) => normalizeStudentPhone(s.phone) === payload.identifier);

    const lowerUserId = cleanUserId.toLowerCase();
    const conflictUser = state.students.find(
      (s) =>
        s.userId &&
        s.userId.trim().toLowerCase() === lowerUserId &&
        s.id !== existingByChannel?.id
    );
    if (conflictUser) {
      return {
        ok: false,
        status: 409,
        error: `User ID "${cleanUserId}" ইতিমধ্যে ব্যবহৃত হয়েছে। অন্য একটি ইউজার আইডি বেছে নিন।`,
      };
    }

    consumedSetupTickets.add(payload.tid);
    const nowIso = new Date().toISOString();
    const passwordHash = hashStudentPassword(password);

    if (existingByChannel) {
      existingByChannel.userId = cleanUserId;
      existingByChannel.passwordHash = passwordHash;
      existingByChannel.otpVerified = true;
      existingByChannel.verifiedChannel = payload.channel;
      if (params.fullName && params.fullName.trim()) {
        existingByChannel.full_name = params.fullName.trim();
        existingByChannel.lockedIdentity = {
          ...(existingByChannel.lockedIdentity || {}),
          fullName: false,
        };
      }
      if (!existingByChannel.studentId) {
        existingByChannel.studentId = allocateNextStudentRoll(state, params.clientMaxRoll);
      }
      existingByChannel.updatedAt = nowIso;
      return { ok: true, student: existingByChannel };
    }

    const roll = allocateNextStudentRoll(state, params.clientMaxRoll);
    const id =
      payload.channel === 'phone'
        ? `ph-${payload.identifier}`
        : `std-${crypto.randomBytes(5).toString('hex')}`;
    const email =
      payload.channel === 'email' ? payload.identifier : `${payload.identifier}@uop-mobile.com`;
    const phone = payload.channel === 'phone' ? payload.identifier : '';
    const explicitFullName = params.fullName?.trim() || payload.fullNameHint?.trim() || '';
    const displayName = explicitFullName || cleanUserId;

    const created: StudentAccountRecord = {
      id,
      studentId: roll,
      userId: cleanUserId,
      passwordHash,
      otpVerified: true,
      verifiedChannel: payload.channel,
      email,
      phone,
      full_name: displayName,
      fatherName: '',
      motherName: '',
      gender: '',
      bloodGroup: '',
      parentPhone: '',
      address: '',
      institute: '',
      studentClass: '',
      sscYear: '',
      hscYear: '',
      avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
        cleanUserId
      )}`,
      lockedIdentity: {
        fullName: false,
        fatherName: false,
        motherName: false,
        parentPhone: false,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.students.push(created);
    return { ok: true, student: created };
  });
}

export async function completeStudentPasswordReset(params: {
  resetTicket: string;
  newPassword: string;
  newUserId?: string;
}): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; error: string }> {
  const payload = verifySetupTicket(params.resetTicket);
  if (!payload || payload.purpose !== 'reset') {
    return {
      ok: false,
      error: 'পাসওয়ার্ড রিসেট সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় OTP দিন।',
    };
  }

  const password = String(params.newPassword || '');
  if (password.length < 6) {
    return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }

  const cleanUserId = params.newUserId ? String(params.newUserId).trim() : '';
  if (cleanUserId && !/^[a-zA-Z0-9_.-]{3,32}$/.test(cleanUserId)) {
    return {
      ok: false,
      error: 'User ID ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
    };
  }

  return withStudentsLock((state) => {
    const target = state.students.find((s) =>
      payload.channel === 'email'
        ? normalizeStudentEmail(s.email) === payload.identifier
        : normalizeStudentPhone(s.phone) === payload.identifier
    );
    if (!target) {
      return { ok: false, error: 'শিক্ষার্থী অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
    }

    if (cleanUserId) {
      const taken = state.students.find(
        (s) => s.id !== target.id && (s.userId || '').toLowerCase() === cleanUserId.toLowerCase()
      );
      if (taken) {
        return { ok: false, error: 'এই User ID ইতিমধ্যে ব্যবহৃত হয়েছে। অন্য একটি দিন।' };
      }
      target.userId = cleanUserId;
    }

    consumedSetupTickets.add(payload.tid);
    target.passwordHash = hashStudentPassword(password);
    target.otpVerified = true;
    target.updatedAt = new Date().toISOString();
    return { ok: true, student: target };
  });
}

const loginAttemptMap = new Map<string, { failures: number; lockedUntil: number }>();

function checkLoginRateLimit(key: string): string | null {
  const rec = loginAttemptMap.get(key);
  if (!rec) return null;
  if (Date.now() < rec.lockedUntil) {
    const waitSec = Math.ceil((rec.lockedUntil - Date.now()) / 1000);
    return `অতিরিক্ত ভুল চেষ্টার কারণে সাময়িকভাবে ব্লক করা হয়েছে। ${waitSec} সেকেন্ড পর আবার চেষ্টা করুন।`;
  }
  if (rec.lockedUntil > 0 && Date.now() >= rec.lockedUntil) {
    loginAttemptMap.delete(key);
  }
  return null;
}

function recordLoginFailure(key: string): void {
  const prev = loginAttemptMap.get(key) || { failures: 0, lockedUntil: 0 };
  const nextFailures = prev.failures + 1;
  loginAttemptMap.set(key, {
    failures: nextFailures,
    lockedUntil: nextFailures >= 10 ? Date.now() + 5 * 60_000 : 0,
  });
}

function clearLoginFailures(key: string): void {
  loginAttemptMap.delete(key);
}

export async function adminCreateStudentAccount(params: {
  full_name: string;
  phone: string;
  email?: string;
  fatherName?: string;
  motherName?: string;
  parentPhone?: string;
  institute?: string;
  studentClass?: string;
  address?: string;
  sscYear?: string;
  hscYear?: string;
  gender?: string;
  bloodGroup?: string;
  clientMaxRoll?: number;
}): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; status: number; error: string }> {
  const cleanName = String(params.full_name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  if (cleanName.length < 2) {
    return { ok: false, status: 400, error: 'শিক্ষার্থীর সঠিক নাম লিখুন।' };
  }

  const cleanPhone = normalizeStudentPhone(params.phone);
  if (!isValidPhone(cleanPhone)) {
    return { ok: false, status: 400, error: 'সঠিক মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' };
  }

  const rawEmail = params.email ? normalizeStudentEmail(params.email) : '';
  if (rawEmail && !isValidEmail(rawEmail)) {
    return { ok: false, status: 400, error: 'সঠিক ইমেইল ঠিকানা দিন অথবা ঘরটি খালি রাখুন।' };
  }

  return withStudentsLock((state) => {
    const phoneConflict = state.students.find((s) => normalizeStudentPhone(s.phone) === cleanPhone);
    if (phoneConflict) {
      return {
        ok: false,
        status: 409,
        error: `এই মোবাইল নম্বর (${cleanPhone}) দিয়ে ইতিমধ্যে Student ID (${phoneConflict.studentId}) তৈরি করা আছে।`,
      };
    }

    if (rawEmail) {
      const emailConflict = state.students.find((s) => normalizeStudentEmail(s.email) === rawEmail);
      if (emailConflict) {
        return {
          ok: false,
          status: 409,
          error: `এই ইমেইল (${rawEmail}) ইতিমধ্যে অন্য শিক্ষার্থী (${emailConflict.studentId}) ব্যবহার করছেন।`,
        };
      }
    }

    const roll = allocateNextStudentRoll(state, params.clientMaxRoll);
    const id = `ph-${cleanPhone}`;
    const finalEmail = rawEmail || `${cleanPhone}@uop-mobile.com`;
    const nowIso = new Date().toISOString();
    const fatherName = String(params.fatherName || '').trim().slice(0, 100);
    const motherName = String(params.motherName || '').trim().slice(0, 100);
    const parentPhone = String(params.parentPhone || '').trim().slice(0, 30);

    const created: StudentAccountRecord = {
      id,
      studentId: roll,
      userId: null,
      passwordHash: null,
      activeSessionJti: null,
      adminCreated: true,
      otpVerified: true,
      verifiedChannel: 'phone',
      email: finalEmail,
      phone: cleanPhone,
      full_name: cleanName,
      fatherName,
      motherName,
      gender: String(params.gender || '').trim().slice(0, 24),
      bloodGroup: String(params.bloodGroup || '').trim().slice(0, 10),
      parentPhone,
      address: String(params.address || '').trim().slice(0, 250),
      institute: String(params.institute || '').trim().slice(0, 150),
      studentClass: String(params.studentClass || '').trim().slice(0, 60),
      sscYear: String(params.sscYear || '').trim().slice(0, 12),
      hscYear: String(params.hscYear || '').trim().slice(0, 12),
      avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(roll)}`,
      lockedIdentity: {
        fullName: false,
        fatherName: Boolean(fatherName),
        motherName: Boolean(motherName),
        parentPhone: Boolean(parentPhone),
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    state.students.push(created);
    return { ok: true, student: created };
  });
}

export async function adminSetStudentPassword(
  studentInternalId: string,
  newPassword: string
): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; status: number; error: string }> {
  const password = String(newPassword || '');
  if (password.length < 6) {
    return { ok: false, status: 400, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }

  return withStudentsLock((state) => {
    const target = state.students.find((s) => s.id === studentInternalId);
    if (!target) {
      return { ok: false, status: 404, error: 'শিক্ষার্থী অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
    }
    if (!target.userId) {
      const slugBase = String(target.studentId || target.id)
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '_');
      target.userId = slugBase.slice(0, 28);
    }
    target.passwordHash = hashStudentPassword(password);
    target.otpVerified = true;
    target.activeSessionJti = null; // Force re-login cleanly with new password
    target.updatedAt = new Date().toISOString();
    return { ok: true, student: target };
  });
}

export async function completeFirstPasswordSetup(params: {
  setupTicket: string;
  newPassword: string;
  userId?: string;
}): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; status: number; error: string }> {
  const payload = verifySetupTicket(params.setupTicket);
  if (!payload || payload.purpose !== 'admin_first_password' || !payload.studentInternalId) {
    return {
      ok: false,
      status: 401,
      error: 'পাসওয়ার্ড সেট করার সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার নাম ও নম্বর দিয়ে চেষ্টা করুন।',
    };
  }

  const password = String(params.newPassword || '');
  if (password.length < 6) {
    return { ok: false, status: 400, error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' };
  }

  const requestedUserId = params.userId ? String(params.userId).trim() : '';
  if (requestedUserId && !/^[a-zA-Z0-9_.-]{3,32}$/.test(requestedUserId)) {
    return {
      ok: false,
      status: 400,
      error: 'User ID ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
    };
  }

  return withStudentsLock((state) => {
    const target = state.students.find((s) => s.id === payload.studentInternalId);
    if (!target) {
      return { ok: false, status: 404, error: 'শিক্ষার্থী অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' };
    }
    if (target.passwordHash) {
      return {
        ok: false,
        status: 409,
        error: 'এই অ্যাকাউন্টে ইতিমধ্যে পাসওয়ার্ড সেট করা আছে। পাসওয়ার্ড দিয়ে লগইন করুন।',
      };
    }

    if (requestedUserId) {
      const taken = state.students.find(
        (s) => s.id !== target.id && (s.userId || '').toLowerCase() === requestedUserId.toLowerCase()
      );
      if (taken) {
        return {
          ok: false,
          status: 409,
          error: `User ID "${requestedUserId}" ইতিমধ্যে ব্যবহৃত হয়েছে। অন্য একটি দিন।`,
        };
      }
      target.userId = requestedUserId;
    } else if (!target.userId) {
      target.userId = String(target.studentId || target.phone || target.id)
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '_');
    }

    consumedSetupTickets.add(payload.tid);
    target.passwordHash = hashStudentPassword(password);
    target.otpVerified = true;
    target.updatedAt = new Date().toISOString();
    return { ok: true, student: target };
  });
}

export function loginStudentWithPassword(params: {
  identifier: string;
  password?: string;
  fullName?: string;
}):
  | {
      ok: true;
      needsFirstPasswordSetup?: false;
      needsEmailLoginOtp?: false;
      student: StudentAccountRecord;
    }
  | {
      ok: true;
      needsFirstPasswordSetup?: false;
      needsEmailLoginOtp: true;
      student: StudentAccountRecord;
    }
  | {
      ok: true;
      needsFirstPasswordSetup: true;
      needsEmailLoginOtp?: false;
      setupTicket: string;
      student: StudentAccountRecord;
      suggestedUserId: string;
    }
  | {
      ok: false;
      status: number;
      requiresOtp?: boolean;
      needsAdminNameMatch?: boolean;
      error: string;
    } {
  loadStudentsState();
  const rawId = String(params.identifier || '').trim();
  const password = String(params.password || '');
  const fullNameInput = String(params.fullName || '').trim();

  if (!rawId) {
    return {
      ok: false,
      status: 400,
      error: 'মোবাইল নম্বর, User ID, Email অথবা Roll লিখুন।',
    };
  }

  const rateKey = rawId.toLowerCase();
  const lockedErr = checkLoginRateLimit(rateKey);
  if (lockedErr) {
    return { ok: false, status: 429, error: lockedErr };
  }

  let match: StudentAccountRecord | undefined;
  const lower = rawId.toLowerCase();
  if (byUserIdIndex.has(lower)) {
    match = byUserIdIndex.get(lower);
  } else if (rawId.includes('@') && byEmailIndex.has(lower)) {
    match = byEmailIndex.get(lower);
  } else if (/^UOP-[A-Z0-9_-]{2,}$/i.test(rawId)) {
    match = findStudentByRoll(rawId) || undefined;
  } else {
    const cleanPh = normalizeStudentPhone(rawId);
    if (cleanPh && byPhoneIndex.has(cleanPh)) {
      match = byPhoneIndex.get(cleanPh);
    }
  }

  if (!match) {
    recordLoginFailure(rateKey);
    return {
      ok: false,
      status: 401,
      error: 'এই নম্বর বা আইডিতে কোনো অ্যাকাউন্ট পাওয়া যায়নি। নতুন হলে OTP ভেরিফাই করুন অথবা অ্যাডমিনের সাথে যোগাযোগ করুন।',
    };
  }

  // Case 1: Account has NO password yet (e.g. Admin created ID with Name + Number)
  if (!match.passwordHash) {
    if (!fullNameInput) {
      return {
        ok: false,
        status: 403,
        needsAdminNameMatch: true,
        error: 'প্রথমবার পাসওয়ার্ড সেট করতে আপনার সঠিক নাম ও মোবাইল নম্বর দিন।',
      };
    }

    if (normalizeStudentNameForMatch(fullNameInput) !== normalizeStudentNameForMatch(match.full_name)) {
      recordLoginFailure(rateKey);
      return {
        ok: false,
        status: 401,
        needsAdminNameMatch: true,
        error: 'অ্যাডমিনের তৈরি করা নামের সাথে আপনার নাম মিলছে না। সঠিক নাম ও নম্বর লিখুন।',
      };
    }

    clearLoginFailures(rateKey);
    const setupTicket = signSetupTicket({
      tid: crypto.randomBytes(12).toString('hex'),
      purpose: 'admin_first_password',
      channel: 'phone',
      identifier: match.phone || match.id,
      studentInternalId: match.id,
      fullNameHint: match.full_name,
      exp: Math.floor(Date.now() / 1000) + 15 * 60,
    });
    const suggestedUserId = (
      match.userId ||
      String(match.studentId || `uop_${(match.phone || match.id).slice(-6)}`)
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '_')
    ).slice(0, 28);

    return {
      ok: true,
      needsFirstPasswordSetup: true,
      setupTicket,
      student: match,
      suggestedUserId,
    };
  }

  // Case 2: Account already has a password -> Only Number/Email/User ID + Password needed (no Name required)
  if (!match.otpVerified) {
    return {
      ok: false,
      status: 403,
      requiresOtp: true,
      error: 'লগইন করার আগে অ্যাকাউন্ট ভেরিফিকেশন সম্পন্ন করুন।',
    };
  }

  if (!password) {
    return {
      ok: false,
      status: 400,
      error: 'লগইন করতে আপনার পাসওয়ার্ড লিখুন।',
    };
  }

  if (!verifyStudentPasswordHash(password, match.passwordHash)) {
    recordLoginFailure(rateKey);
    return {
      ok: false,
      status: 401,
      error: 'সঠিক পাসওয়ার্ড দিন। পাসওয়ার্ড ভুলে গেলে Email OTP বা অ্যাডমিনের মাধ্যমে পরিবর্তন করুন।',
    };
  }

  clearLoginFailures(rateKey);

  // If logged in with Email + Password, require Email OTP verification
  const usedEmailIdentifier = rawId.includes('@');
  if (usedEmailIdentifier && isRealStudentEmail(match.email)) {
    return { ok: true, needsEmailLoginOtp: true, student: match };
  }

  return { ok: true, student: match };
}

export async function updateStudentProfileRecord(
  studentInternalId: string,
  updates: {
    full_name?: string;
    fatherName?: string;
    motherName?: string;
    gender?: string;
    bloodGroup?: string;
    parentPhone?: string;
    mobile?: string;
    email?: string;
    address?: string;
    institute?: string;
    studentClass?: string;
    sscYear?: string;
    hscYear?: string;
    avatar_url?: string;
  },
  options?: { isAdminOverride?: boolean }
): Promise<{ ok: true; student: StudentAccountRecord } | { ok: false; status: number; error: string }> {
  const isAdminOverride = Boolean(options?.isAdminOverride);

  return withStudentsLock((state) => {
    const target = state.students.find((s) => s.id === studentInternalId);
    if (!target) {
      return { ok: false, status: 404, error: 'Student profile not found.' };
    }

    const currentLocks = getResolvedLockedIdentity(target);
    if (!isAdminOverride) {
      if (
        currentLocks.fatherName &&
        typeof updates.fatherName === 'string' &&
        updates.fatherName.trim() !== String(target.fatherName || '').trim()
      ) {
        return {
          ok: false,
          status: 403,
          error:
            'পিতার নাম (Father Name) একবার সেট করার পর শিক্ষার্থী নিজে পরিবর্তন করতে পারবে না। পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।',
        };
      }
      if (
        currentLocks.motherName &&
        typeof updates.motherName === 'string' &&
        updates.motherName.trim() !== String(target.motherName || '').trim()
      ) {
        return {
          ok: false,
          status: 403,
          error:
            'মাতার নাম (Mother Name) একবার সেট করার পর শিক্ষার্থী নিজে পরিবর্তন করতে পারবে না। পরিবর্তনের জন্য অ্যাডমিনের সাথে যোগাযোগ করুন।',
        };
      }
      if (
        currentLocks.parentPhone &&
        typeof updates.parentPhone === 'string' &&
        updates.parentPhone.trim() !== String(target.parentPhone || '').trim()
      ) {
        return {
          ok: false,
          status: 403,
          error:
            'অভিভাবকের ফোন নম্বর (Parents Phone) একবার সেট করার পর শিক্ষার্থী নিজে পরিবর্তন করতে পারবে না। শুধুমাত্র অ্যাডমিন পরিবর্তন করতে পারবেন।',
        };
      }
    }

    if (typeof updates.email === 'string' && updates.email.trim()) {
      const nextEmail = normalizeStudentEmail(updates.email);
      if (!isValidEmail(nextEmail)) {
        return { ok: false, status: 400, error: 'সঠিক ইমেইল ঠিকানা লিখুন।' };
      }
      const conflict = state.students.find(
        (s) => s.id !== target.id && normalizeStudentEmail(s.email) === nextEmail
      );
      if (conflict) {
        return { ok: false, status: 409, error: 'এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' };
      }
      target.email = nextEmail;
    }

    if (typeof updates.mobile === 'string') {
      const cleanPhone = normalizeStudentPhone(updates.mobile);
      if (cleanPhone) {
        const conflict = state.students.find(
          (s) => s.id !== target.id && normalizeStudentPhone(s.phone) === cleanPhone
        );
        if (conflict) {
          return { ok: false, status: 409, error: 'এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' };
        }
      }
      target.phone = cleanPhone;
    }

    const strOrKeep = (val: unknown, fallback: string, maxLen = 180) =>
      typeof val === 'string' ? val.trim().slice(0, maxLen) : fallback;

    target.full_name = strOrKeep(updates.full_name, target.full_name, 100) || target.full_name;
    target.fatherName = strOrKeep(updates.fatherName, target.fatherName, 100);
    target.motherName = strOrKeep(updates.motherName, target.motherName, 100);
    target.gender = strOrKeep(updates.gender, target.gender || '', 24);
    target.bloodGroup = strOrKeep(updates.bloodGroup, target.bloodGroup, 10);
    target.parentPhone = strOrKeep(updates.parentPhone, target.parentPhone, 30);
    target.address = strOrKeep(updates.address, target.address, 250);
    target.institute = strOrKeep(updates.institute, target.institute, 150);
    target.studentClass = strOrKeep(updates.studentClass, target.studentClass, 60);
    target.sscYear = strOrKeep(updates.sscYear, target.sscYear, 12);
    target.hscYear = strOrKeep(updates.hscYear, target.hscYear, 12);
    if (typeof updates.avatar_url === 'string' && updates.avatar_url.trim()) {
      target.avatar_url = updates.avatar_url.trim();
    }

    // Keep student fullName editable while locking father/mother/parentPhone once saved
    target.lockedIdentity = {
      fullName: false,
      fatherName: Boolean(target.fatherName?.trim()),
      motherName: Boolean(target.motherName?.trim()),
      parentPhone: Boolean(target.parentPhone?.trim()),
    };

    target.updatedAt = new Date().toISOString();

    return { ok: true, student: target };
  });
}

export async function syncLegacyStudentsFromAdmin(
  legacyUsers: Array<{
    id?: string;
    email?: string;
    user_metadata?: Record<string, any>;
  }>
): Promise<PublicStudentUser[]> {
  if (!Array.isArray(legacyUsers) || legacyUsers.length === 0) {
    return listAllPublicStudents();
  }

  await withStudentsLock((state) => {
    const nowIso = new Date().toISOString();
    for (const raw of legacyUsers) {
      if (!raw || typeof raw !== 'object') continue;
      const meta = raw.user_metadata && typeof raw.user_metadata === 'object' ? raw.user_metadata : {};
      const id = String(raw.id || '').trim();
      const roll = String(meta.studentId || '').trim().toUpperCase();
      if (!id || !roll) continue;
      if (meta.isVerified === false) continue;

      const existing = state.students.find(
        (s) => s.id === id || String(s.studentId || '').trim().toUpperCase() === roll
      );
      if (existing) continue;

      const emailRaw = String(raw.email || '').trim().toLowerCase();
      const phoneRaw = normalizeStudentPhone(String(meta.mobile || ''));
      const fullName = String(meta.full_name || meta.name || 'Student').trim().slice(0, 100);
      const fatherName = String(meta.fatherName || '').trim().slice(0, 100);
      const motherName = String(meta.motherName || '').trim().slice(0, 100);
      const parentPhone = String(meta.parentPhone || '').trim().slice(0, 30);

      const rec: StudentAccountRecord = {
        id,
        studentId: roll,
        userId: meta.userId ? String(meta.userId).trim() : null,
        passwordHash: null,
        otpVerified: true,
        verifiedChannel: emailRaw && !emailRaw.endsWith('@uop-mobile.com') ? 'email' : 'phone',
        email: emailRaw || `${phoneRaw || id}@uop-mobile.com`,
        phone: phoneRaw,
        full_name: fullName,
        fatherName,
        motherName,
        gender: String(meta.gender || '').trim().slice(0, 24),
        bloodGroup: String(meta.bloodGroup || '').trim().slice(0, 10),
        parentPhone,
        address: String(meta.address || '').trim().slice(0, 250),
        institute: String(meta.institute || '').trim().slice(0, 150),
        studentClass: String(meta.studentClass || '').trim().slice(0, 60),
        sscYear: String(meta.sscYear || '').trim().slice(0, 12),
        hscYear: String(meta.hscYear || '').trim().slice(0, 12),
        avatar_url: String(meta.avatar_url || '').trim(),
        lockedIdentity: {
          fullName: false,
          fatherName: Boolean(fatherName),
          motherName: Boolean(motherName),
          parentPhone: Boolean(parentPhone),
        },
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      state.students.push(rec);

      const parsedRoll = roll.startsWith('UOP-') ? parseInt(roll.split('-')[1], 10) : NaN;
      if (!isNaN(parsedRoll) && parsedRoll > (state.nextRollCounter || 0)) {
        state.nextRollCounter = parsedRoll;
      }
    }
  });

  return listAllPublicStudents();
}

export async function deleteStudentAccountById(userId: string): Promise<boolean> {
  const clean = String(userId || '').trim();
  if (!clean) return false;
  const deleted = await withStudentsLock((state) => {
    const before = state.students.length;
    state.students = state.students.filter((s) => s.id !== clean);
    return state.students.length < before;
  });
  if (deleted) {
    void markStudentDeletedInCloud(clean);
  }
  return deleted;
}

export async function wipeAllStudentAccounts(): Promise<void> {
  await withStudentsLock((state) => {
    state.students = [];
  });
}

export async function issueStudentSessionToken(studentInternalId: string): Promise<{
  token: string;
  session: VerifiedStudentSession;
  student: StudentAccountRecord;
} | null> {
  return withStudentsLock((state) => {
    const target = state.students.find((s) => s.id === studentInternalId);
    if (!target) return null;

    const jti = crypto.randomBytes(12).toString('hex');
    target.activeSessionJti = jti;
    target.updatedAt = new Date().toISOString();

    const session: VerifiedStudentSession = {
      jti,
      sub: target.id,
      studentId: target.studentId,
      exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
    };
    const encoded = Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', getStudentSecret())
      .update(`st_sess:${encoded}`)
      .digest('base64url');
    return { token: `${encoded}.${sig}`, session, student: target };
  });
}

export function inspectStudentSessionToken(
  token: string | undefined | null
):
  | { valid: true; session: VerifiedStudentSession }
  | { valid: false; reason: 'INVALID' | 'EXPIRED' | 'REVOKED' | 'REPLACED' } {
  if (!token || typeof token !== 'string') return { valid: false, reason: 'INVALID' };
  const parts = token.trim().split('.');
  if (parts.length !== 2) return { valid: false, reason: 'INVALID' };
  const [encoded, sig] = parts;
  if (!encoded || !sig) return { valid: false, reason: 'INVALID' };

  const expectedSig = crypto
    .createHmac('sha256', getStudentSecret())
    .update(`st_sess:${encoded}`)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expectedSig)) return { valid: false, reason: 'INVALID' };

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as VerifiedStudentSession;
    if (!parsed.exp || Date.now() / 1000 > parsed.exp) {
      return { valid: false, reason: 'EXPIRED' };
    }
    if (revokedStudentJtis.has(parsed.jti)) {
      return { valid: false, reason: 'REVOKED' };
    }
    const student = findStudentById(parsed.sub);
    if (!student) {
      return { valid: false, reason: 'INVALID' };
    }
    if (student.activeSessionJti && parsed.jti !== student.activeSessionJti) {
      return { valid: false, reason: 'REPLACED' };
    }
    return { valid: true, session: parsed };
  } catch {
    return { valid: false, reason: 'INVALID' };
  }
}

export function verifyStudentSessionToken(
  token: string | undefined | null
): VerifiedStudentSession | null {
  const inspected = inspectStudentSessionToken(token);
  return inspected.valid ? inspected.session : null;
}

export function revokeStudentSessionToken(token: string | undefined | null): void {
  const inspected = inspectStudentSessionToken(token);
  if (inspected.valid) {
    revokedStudentJtis.add(inspected.session.jti);
  }
}
