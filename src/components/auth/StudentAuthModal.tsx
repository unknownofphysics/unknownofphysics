import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mail,
  Phone,
  Lock,
  X,
  ArrowRight,
  ShieldCheck,
  Loader2,
  KeyRound,
  User as UserIcon,
  Eye,
  EyeOff,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { getLocalMaxStudentRoll, useAuth } from './AuthProvider';

interface StudentAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalMode = 'otp' | 'password' | 'forgot';
type OtpStep = 'TARGET' | 'VERIFY' | 'SETUP';
type ForgotStep = 'TARGET' | 'VERIFY' | 'NEW_PASS';

export default function StudentAuthModal({ isOpen, onClose }: StudentAuthModalProps) {
  const { setStudentAuthenticated } = useAuth();
  const [modalMode, setModalMode] = useState<ModalMode>('password');
  const [channel, setChannel] = useState<'email' | 'phone'>('phone');
  const [otpStep, setOtpStep] = useState<OtpStep>('TARGET');
  const [forgotStep, setForgotStep] = useState<ForgotStep>('TARGET');

  // Target & OTP verification state
  const [identifier, setIdentifier] = useState('');
  const [fullName, setFullName] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [maskedTarget, setMaskedTarget] = useState('');
  const [fromTarget, setFromTarget] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [deliveredVia, setDeliveredVia] = useState<string>('');
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Post-OTP User ID & Password Setup
  const [setupTicket, setSetupTicket] = useState('');
  const [customUserId, setCustomUserId] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPass, setShowSetupPass] = useState(false);

  // Forgot Password Reset (Email OTP mandatory)
  const [resetTicket, setResetTicket] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPass, setShowResetPass] = useState(false);

  // Number/Email + Password Login & First-Time Setup for Admin-Created IDs
  const [loginFullName, setLoginFullName] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);
  const [needsAdminNamePrompt, setNeedsAdminNamePrompt] = useState(false);

  const [firstPasswordStep, setFirstPasswordStep] = useState(false);
  const [firstPassTicket, setFirstPassTicket] = useState('');
  const [firstPassStudentInfo, setFirstPassStudentInfo] = useState<{
    fullName: string;
    mobile: string;
    studentId: string;
  } | null>(null);
  const [firstPassUserId, setFirstPassUserId] = useState('');
  const [firstPass, setFirstPass] = useState('');
  const [firstPassConfirm, setFirstPassConfirm] = useState('');
  const [showFirstPass, setShowFirstPass] = useState(false);

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info' | 'success'; message: string } | null>(
    null
  );

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const resetModalState = () => {
    setOtpStep('TARGET');
    setForgotStep('TARGET');
    setFirstPasswordStep(false);
    setNeedsAdminNamePrompt(false);
    setFirstPassTicket('');
    setFirstPassStudentInfo(null);
    setFirstPassUserId('');
    setFirstPass('');
    setFirstPassConfirm('');
    setChallengeId('');
    setFromTarget('');
    setOtpCode('');
    setPreviewCode(null);
    setSetupTicket('');
    setSetupPassword('');
    setSetupConfirmPassword('');
    setResetTicket('');
    setResetPassword('');
    setResetConfirmPassword('');
    setFeedback(null);
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFeedback(null);

    const target = identifier.trim();
    if (!target) {
      setFeedback({
        type: 'error',
        message:
          channel === 'email'
            ? 'অনুগ্রহ করে আপনার ইমেইল ঠিকানা লিখুন।'
            : 'অনুগ্রহ করে আপনার মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          identifier: target,
          fullName: fullName.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.challengeId) {
        setFeedback({ type: 'error', message: data.error || 'OTP পাঠানো যায়নি।' });
        return;
      }

      setChallengeId(data.challengeId);
      setMaskedTarget(data.maskedTarget || target);
      setFromTarget(data.fromTarget || '');
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewCode(data.previewCode || null);
      setOtpCode('');
      setCooldown(15);
      setOtpStep('VERIFY');
      setFeedback({
        type: 'info',
        message: `${data.maskedTarget || target} নম্বরে/ইমেইলে দ্রুত ৬-সংখ্যার OTP পাঠানো হয়েছে।`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (otpCode.trim().length !== 6) {
      setFeedback({ type: 'error', message: '৬-সংখ্যার OTP কোড লিখুন।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'error', message: data.error || 'OTP ভেরিফিকেশন ব্যর্থ হয়েছে।' });
        return;
      }

      if (data.needsPasswordSetup && data.setupTicket) {
        setSetupTicket(data.setupTicket);
        setCustomUserId(data.suggestedUserId || '');
        if (!fullName && data.fullNameHint) {
          setFullName(data.fullNameHint);
        }
        setOtpStep('SETUP');
        setFeedback({
          type: 'success',
          message: 'OTP সফলভাবে ভেরিফাই হয়েছে! পরবর্তী লগইনের জন্য আপনার User ID ও Password সেট করুন।',
        });
        return;
      }

      if (data.authenticated && data.user) {
        setStudentAuthenticated(data.token || '', data.user);
        resetModalState();
        onClose();
      }
    } catch {
      setFeedback({ type: 'error', message: 'OTP ভেরিফাই করা যায়নি।' });
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteCredentialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(customUserId.trim())) {
      setFeedback({
        type: 'error',
        message: 'User ID ৩ থেকে ৩২ অক্ষরের মধ্যে হতে হবে (ইংরেজি অক্ষর, সংখ্যা, _, ., -)।',
      });
      return;
    }
    if (setupPassword.length < 6) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড দুটি মিলছে না।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/complete-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          setupTicket,
          userId: customUserId.trim(),
          password: setupPassword,
          fullName: fullName.trim() || undefined,
          clientMaxRoll: getLocalMaxStudentRoll(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authenticated || !data.user) {
        setFeedback({ type: 'error', message: data.error || 'অ্যাকাউন্ট সেটআপ করা যায়নি।' });
        return;
      }

      setStudentAuthenticated(data.token || '', data.user);
      resetModalState();
      onClose();
    } catch {
      setFeedback({ type: 'error', message: 'অ্যাকাউন্ট সেটআপ করতে নেটওয়ার্ক সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!loginIdentifier.trim()) {
      setFeedback({
        type: 'error',
        message: 'আপনার মোবাইল নম্বর, ইউজার আইডি অথবা রোল লিখুন।',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/login-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: loginFullName.trim() || undefined,
          identifier: loginIdentifier.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.requiresOtp) {
          setModalMode('otp');
        }
        if (data.needsAdminNameMatch) {
          setNeedsAdminNamePrompt(true);
        }
        setFeedback({ type: 'error', message: data.error || 'লগইন তথ্য সঠিক নয়।' });
        return;
      }

      if (data.needsFirstPasswordSetup && data.setupTicket) {
        setNeedsAdminNamePrompt(false);
        setFirstPassTicket(data.setupTicket);
        setFirstPassStudentInfo(
          data.student || {
            fullName: loginFullName.trim() || 'Student',
            mobile: loginIdentifier.trim(),
            studentId: '',
          }
        );
        setFirstPassUserId(data.suggestedUserId || '');
        setFirstPass('');
        setFirstPassConfirm('');
        setFirstPasswordStep(true);
        setFeedback({
          type: 'info',
          message:
            data.message ||
            'আপনার নাম ও মোবাইল নম্বর মিলেছে! এখন আপনার নিজের পাসওয়ার্ড সেট করুন।',
        });
        return;
      }

      if (data.needsEmailLoginOtp && data.challengeId) {
        setNeedsAdminNamePrompt(false);
        setChannel('email');
        setIdentifier(data.email || loginIdentifier.trim());
        setChallengeId(data.challengeId);
        setMaskedTarget(data.maskedTarget || data.email || loginIdentifier.trim());
        setFromTarget(data.fromTarget || '');
        setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
        setPreviewCode(data.previewCode || null);
        setOtpCode('');
        setCooldown(15);
        setModalMode('otp');
        setOtpStep('VERIFY');
        setFeedback({
          type: 'info',
          message: `${data.maskedTarget || data.email} ইমেইলে লগইন যাচাইয়ের জন্য ৬-সংখ্যার OTP পাঠানো হয়েছে।`,
        });
        return;
      }

      if (data.authenticated && data.user) {
        setStudentAuthenticated(data.token || '', data.user);
        resetModalState();
        onClose();
      }
    } catch {
      setFeedback({ type: 'error', message: 'লগইন সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteFirstPasswordSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (firstPass.length < 6) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (firstPass !== firstPassConfirm) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড দুটি মিলছে না।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/complete-first-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          setupTicket: firstPassTicket,
          password: firstPass,
          userId: firstPassUserId.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.passwordSet) {
        setFeedback({ type: 'error', message: data.error || 'পাসওয়ার্ড সেট করা যায়নি।' });
        return;
      }

      setFirstPasswordStep(false);
      setFirstPassTicket('');
      setNeedsAdminNamePrompt(false);
      setLoginFullName('');
      setLoginPassword('');
      setFirstPass('');
      setFirstPassConfirm('');
      setFeedback({
        type: 'success',
        message:
          data.message ||
          'পাসওয়ার্ড সফলভাবে সেট হয়েছে! এখন থেকে নাম ছাড়াই শুধু মোবাইল নম্বর/ইমেইল এবং নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
      });
    } catch {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড সেট করতে নেটওয়ার্ক সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleSendForgotOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setFeedback(null);
    const target = identifier.trim();
    if (!target) {
      setFeedback({
        type: 'error',
        message: 'পাসওয়ার্ড রিসেট করতে নিবন্ধিত ইমেইল ঠিকানা লিখুন (ইমেইল বাধ্যতামূলক)।',
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          identifier: target,
          purpose: 'reset',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.challengeId) {
        setFeedback({ type: 'error', message: data.error || 'রিসেট OTP পাঠানো যায়নি।' });
        return;
      }

      setChannel('email');
      setChallengeId(data.challengeId);
      setMaskedTarget(data.maskedTarget || target);
      setFromTarget(data.fromTarget || '');
      setDeliveredVia(data.deliveredVia || 'PREVIEW_FALLBACK');
      setPreviewCode(data.previewCode || null);
      setOtpCode('');
      setCooldown(15);
      setForgotStep('VERIFY');
      setFeedback({
        type: 'info',
        message: `${data.maskedTarget || target} ইমেইলে পাসওয়ার্ড রিসেট OTP পাঠানো হয়েছে।`,
      });
    } catch {
      setFeedback({ type: 'error', message: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyForgotOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (otpCode.trim().length !== 6) {
      setFeedback({ type: 'error', message: '৬-সংখ্যার OTP কোড লিখুন।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          challengeId,
          code: otpCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.resetTicket) {
        setFeedback({ type: 'error', message: data.error || 'রিসেট OTP যাচাই ব্যর্থ হয়েছে।' });
        return;
      }

      setResetTicket(data.resetTicket);
      setForgotStep('NEW_PASS');
      setFeedback({
        type: 'success',
        message: 'OTP যাচাই সম্পন্ন হয়েছে! এখন নতুন পাসওয়ার্ড সেট করুন।',
      });
    } catch {
      setFeedback({ type: 'error', message: 'OTP যাচাই করা যায়নি।' });
    } finally {
      setLoading(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (resetPassword.length < 6) {
      setFeedback({ type: 'error', message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (resetPassword !== resetConfirmPassword) {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড দুটি মিলছে না।' });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/student/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          resetTicket,
          newPassword: resetPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authenticated || !data.user) {
        setFeedback({ type: 'error', message: data.error || 'পাসওয়ার্ড রিসেট করা যায়নি।' });
        return;
      }

      setStudentAuthenticated(data.token || '', data.user);
      resetModalState();
      onClose();
    } catch {
      setFeedback({ type: 'error', message: 'পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে।' });
    } finally {
      setLoading(false);
    }
  };

  const modalTree = (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 overflow-y-auto">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/80 backdrop-blur-md"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-md rounded-[2.5rem] shadow-2xl overflow-hidden my-6"
          >
            {/* Header */}
            <div className="relative bg-gradient-to-br from-blue-600 to-indigo-900 px-8 pt-10 pb-7 text-center">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close login modal"
                className="absolute top-5 right-5 p-2 bg-white/15 hover:bg-white/25 text-white rounded-full transition-colors"
              >
                <X size={18} />
              </button>

              <h2 className="text-2xl sm:text-3xl font-black text-white uppercase italic tracking-tight leading-none mb-2">
                {modalMode === 'forgot'
                  ? 'Reset Password'
                  : firstPasswordStep
                  ? 'Set Your Password'
                  : otpStep === 'SETUP'
                  ? 'Set User ID & Password'
                  : modalMode === 'otp'
                  ? 'Student OTP Access'
                  : 'Student Login'}
              </h2>
              <p className="text-blue-100/80 text-[11px] font-bold tracking-wide">
                {modalMode === 'forgot'
                  ? 'নিবন্ধিত ইমেইলে OTP যাচাই করে নতুন পাসওয়ার্ড দিন (ইমেইল বাধ্যতামূলক)'
                  : firstPasswordStep
                  ? 'আপনার আইডির জন্য নিজের পাসওয়ার্ড সেট করুন, তারপর লগইন করুন'
                  : otpStep === 'SETUP'
                  ? 'ভবিষ্যতে দ্রুত লগইনের জন্য User ID ও Password সেট করুন'
                  : modalMode === 'password'
                  ? 'মোবাইল নম্বর / ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন (ইমেইল দিলে OTP যাবে)'
                  : 'Email অথবা Phone Number + OTP ভেরিফিকেশনের মাধ্যমে প্রবেশ করুন'}
              </p>
            </div>

            <div className="p-7 sm:p-8 space-y-5">
              {/* Primary Auth Mode Switch (Password Login vs OTP Verification) */}
              {otpStep !== 'SETUP' && modalMode !== 'forgot' && !firstPasswordStep && (
                <div className="grid grid-cols-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('password');
                      setFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      modalMode === 'password'
                        ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Password Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalMode('otp');
                      setFeedback(null);
                    }}
                    className={`py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      modalMode === 'otp'
                        ? 'bg-white dark:bg-slate-900 shadow-sm text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Email / Phone OTP
                  </button>
                </div>
              )}

              {feedback && (
                <div
                  role="alert"
                  className={`px-4 py-3 rounded-xl text-xs font-bold border ${
                    feedback.type === 'error'
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                      : feedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  {feedback.message}
                </div>
              )}

              {modalMode === 'otp' ? (
                otpStep === 'TARGET' ? (
                  <form onSubmit={handleSendOtp} className="space-y-4">
                    {/* Email vs Phone Selector */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('phone');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'phone'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Phone size={14} /> Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChannel('email');
                          setIdentifier('');
                          setFeedback(null);
                        }}
                        className={`flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-extrabold transition-all ${
                          channel === 'email'
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Mail size={14} /> Email
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        {channel === 'phone' ? 'Student Phone Number' : 'Student Email Address'}
                      </label>
                      <div className="relative">
                        {channel === 'phone' ? (
                          <Phone
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                            size={17}
                          />
                        ) : (
                          <Mail
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                            size={17}
                          />
                        )}
                        <input
                          type={channel === 'email' ? 'email' : 'tel'}
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder={channel === 'phone' ? '017XXXXXXXX' : 'name@example.com'}
                          className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Full Name (নতুন হলে নাম লিখুন)
                      </label>
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="e.g. Arifur Rahman"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-semibold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <span>Send Fast OTP</span>
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </form>
                ) : otpStep === 'VERIFY' ? (
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                      <p className="font-bold text-slate-700 dark:text-slate-200">
                        Verification Target:{' '}
                        <span className="font-mono text-blue-600 dark:text-blue-400">
                          {maskedTarget}
                        </span>
                      </p>
                      {fromTarget && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          প্রেরক (From):{' '}
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {fromTarget}
                          </span>
                        </p>
                      )}
                      {deliveredVia === 'PREVIEW_FALLBACK' && previewCode ? (
                        <p className="mt-1.5 font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                          Fast Preview OTP: {previewCode}
                        </p>
                      ) : deliveredVia === 'PREVIEW_FALLBACK' ? (
                        <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 leading-relaxed">
                          লাইভ ইমেইল/SMS OTP পাঠানোর জন্য <span className="font-bold">Admin Panel &rarr; Site Settings &rarr; Fixed OTP Sender</span>-এ SMTP বা SMS Gateway সেট করুন (অথবা সার্ভার <code className="font-mono">.env</code>-এ যোগ করুন)।
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                          6-Digit OTP Code
                        </label>
                        {cooldown > 0 && (
                          <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                            Resend in {cooldown}s
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        required
                        value={otpCode}
                        onChange={(e) =>
                          setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))
                        }
                        placeholder="000000"
                        className="w-full px-4 py-4 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl outline-none font-mono font-black text-center text-2xl tracking-[0.45em] text-blue-600 dark:text-blue-400 tabular-nums"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6}
                      className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <CheckCircle2 size={16} />
                          <span>Confirm OTP &amp; Continue</span>
                        </>
                      )}
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOtpStep('TARGET');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        &larr; নম্বর/ইমেইল পরিবর্তন
                      </button>

                      <button
                        type="button"
                        disabled={cooldown > 0 || loading}
                        onClick={() => handleSendOtp()}
                        className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 disabled:opacity-40"
                      >
                        <RefreshCw size={12} />
                        <span>Resend OTP</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleCompleteCredentialSetup} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="আপনার পূর্ণ নাম"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Choose User ID (পরবর্তী লগইনের জন্য) *
                      </label>
                      <div className="relative">
                        <UserIcon
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                          size={16}
                        />
                        <input
                          type="text"
                          required
                          value={customUserId}
                          onChange={(e) =>
                            setCustomUserId(e.target.value.replace(/[^a-zA-Z0-9_.-]/g, ''))
                          }
                          placeholder="e.g. rahim_hsc26"
                          className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-mono font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Set Password (কমপক্ষে ৬ অক্ষর) *
                      </label>
                      <div className="relative">
                        <Lock
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                          size={16}
                        />
                        <input
                          type={showSetupPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={setupPassword}
                          onChange={(e) => setSetupPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-11 pr-11 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSetupPass((v) => !v)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showSetupPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Confirm Password *
                      </label>
                      <input
                        type={showSetupPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={setupConfirmPassword}
                        onChange={(e) => setSetupConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <KeyRound size={16} />
                          <span>Save Credentials &amp; Login</span>
                        </>
                      )}
                    </button>
                  </form>
                )
              ) : modalMode === 'forgot' ? (
                forgotStep === 'TARGET' ? (
                  <form onSubmit={handleSendForgotOtp} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-[11px] font-bold text-blue-800 dark:text-blue-200 leading-relaxed">
                      পাসওয়ার্ড পরিবর্তন বা রিসেট করতে নিবন্ধিত <span className="font-black">Email OTP</span> বাধ্যতামূলক। আপনার অ্যাকাউন্টে ইমেইল না থাকলে অ্যাডমিনের সাথে যোগাযোগ করুন — অ্যাডমিন OTP ছাড়াই পাসওয়ার্ড পরিবর্তন করে দিতে পারবেন।
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Registered Email Address (বাধ্যতামূলক)
                      </label>
                      <div className="relative">
                        <Mail
                          className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                          size={16}
                        />
                        <input
                          type="email"
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? <Loader2 className="animate-spin" size={18} /> : <span>Send Email OTP</span>}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('password');
                        setFeedback(null);
                      }}
                      className="w-full text-center text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      &larr; পাসওয়ার্ড লগইনে ফিরে যান
                    </button>
                  </form>
                ) : forgotStep === 'VERIFY' ? (
                  <form onSubmit={handleVerifyForgotOtp} className="space-y-4">
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs">
                      <p className="font-bold text-slate-700 dark:text-slate-200">
                        Reset Target:{' '}
                        <span className="font-mono text-blue-600 dark:text-blue-400">{maskedTarget}</span>
                      </p>
                      {fromTarget && (
                        <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          প্রেরক (From):{' '}
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {fromTarget}
                          </span>
                        </p>
                      )}
                      {deliveredVia === 'PREVIEW_FALLBACK' && previewCode ? (
                        <p className="mt-1.5 font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                          Fast Preview OTP: {previewCode}
                        </p>
                      ) : deliveredVia === 'PREVIEW_FALLBACK' ? (
                        <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400 leading-relaxed">
                          লাইভ ইমেইল/SMS OTP পাঠানোর জন্য <span className="font-bold">Admin Panel &rarr; Site Settings &rarr; Fixed OTP Sender</span>-এ SMTP বা SMS Gateway সেট করুন (অথবা সার্ভার <code className="font-mono">.env</code>-এ যোগ করুন)।
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                          6-Digit Reset OTP
                        </label>
                        {cooldown > 0 && (
                          <span className="text-[10px] font-bold text-slate-400 tabular-nums">
                            Resend in {cooldown}s
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        autoFocus
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-4 py-4 bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl outline-none font-mono font-black text-center text-2xl tracking-[0.45em] text-blue-600 dark:text-blue-400 tabular-nums"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6}
                      className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? <Loader2 className="animate-spin" size={18} /> : <span>Verify OTP</span>}
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setForgotStep('TARGET');
                          setOtpCode('');
                          setFeedback(null);
                        }}
                        className="font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      >
                        &larr; নম্বর/ইমেইল পরিবর্তন
                      </button>
                      <button
                        type="button"
                        disabled={cooldown > 0 || loading}
                        onClick={() => handleSendForgotOtp()}
                        className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 disabled:opacity-40"
                      >
                        <RefreshCw size={12} />
                        <span>Resend OTP</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleCompletePasswordReset} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        New Password (কমপক্ষে ৬ অক্ষর) *
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                        <input
                          type={showResetPass ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={resetPassword}
                          onChange={(e) => setResetPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-11 pr-11 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowResetPass((v) => !v)}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          {showResetPass ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                        Confirm New Password *
                      </label>
                      <input
                        type={showResetPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin" size={18} />
                      ) : (
                        <>
                          <KeyRound size={16} />
                          <span>Save New Password &amp; Login</span>
                        </>
                      )}
                    </button>
                  </form>
                )
              ) : firstPasswordStep ? (
                <form onSubmit={handleCompleteFirstPasswordSetup} className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-1">
                    <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                      Student Record Matched
                    </p>
                    <p className="text-sm font-black text-slate-900 dark:text-white">
                      {firstPassStudentInfo?.fullName}{' '}
                      {firstPassStudentInfo?.studentId && (
                        <span className="text-xs font-mono text-blue-600 dark:text-blue-400">
                          ({firstPassStudentInfo.studentId})
                        </span>
                      )}
                    </p>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                      Mobile: {firstPassStudentInfo?.mobile}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                      Set Your Password (কমপক্ষে ৬ অক্ষর) *
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                      <input
                        type={showFirstPass ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoFocus
                        value={firstPass}
                        onChange={(e) => setFirstPass(e.target.value)}
                        placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন"
                        className="w-full pl-11 pr-11 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowFirstPass((v) => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showFirstPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                      Confirm Password *
                    </label>
                    <input
                      type={showFirstPass ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={firstPassConfirm}
                      onChange={(e) => setFirstPassConfirm(e.target.value)}
                      placeholder="পুনরায় পাসওয়ার্ড লিখুন"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                      User ID (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={firstPassUserId}
                      onChange={(e) =>
                        setFirstPassUserId(e.target.value.replace(/[^a-zA-Z0-9_.-]/g, ''))
                      }
                      placeholder="e.g. rahim_uop"
                      className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-mono font-bold text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                  >
                    {loading ? (
                      <Loader2 className="animate-spin" size={18} />
                    ) : (
                      <>
                        <KeyRound size={16} />
                        <span>Save Password &amp; Proceed to Login</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFirstPasswordStep(false);
                      setFeedback(null);
                    }}
                    className="w-full text-center text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    &larr; লগইন স্ক্রিনে ফিরে যান
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 px-1">
                      Mobile Number / Email / User ID / Roll *
                    </label>
                    <div className="relative">
                      <Phone
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                        size={16}
                      />
                      <input
                        type="text"
                        required
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="017XXXXXXXX / email@example.com / UOP-10001"
                        className="w-full pl-11 pr-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setModalMode('forgot');
                          setChannel('email');
                          setIdentifier('');
                          setForgotStep('TARGET');
                          setOtpCode('');
                          setPreviewCode(null);
                          setFeedback(null);
                        }}
                        className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        পাসওয়ার্ড ভুলে গেছেন?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                        size={16}
                      />
                      <input
                        type={showLoginPass ? 'text' : 'password'}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="পাসওয়ার্ড দিন (প্রথমবার Admin আইডি হলে ফাঁকা রাখুন)"
                        className="w-full pl-11 pr-11 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPass((v) => !v)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showLoginPass ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      className={`text-[10px] font-black uppercase tracking-widest px-1 flex items-center justify-between ${
                        needsAdminNamePrompt
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span>Student Name (প্রথমবার Admin আইডিতে পাসওয়ার্ড সেটের জন্য)</span>
                      <span className="text-[9px] font-bold normal-case opacity-80">
                        {needsAdminNamePrompt ? 'আবশ্যিক' : 'পরে লাগবে না'}
                      </span>
                    </label>
                    <div className="relative">
                      <UserIcon
                        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                        size={16}
                      />
                      <input
                        type="text"
                        autoFocus={needsAdminNamePrompt}
                        value={loginFullName}
                        onChange={(e) => setLoginFullName(e.target.value)}
                        placeholder="শুধুমাত্র প্রথমবার পাসওয়ার্ড সেট না থাকলে পূর্ণ নাম লিখুন"
                        className={`w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-slate-800 border rounded-2xl outline-none font-bold text-sm text-slate-900 dark:text-slate-100 focus:border-blue-600 ${
                          needsAdminNamePrompt
                            ? 'border-blue-500 ring-2 ring-blue-500/20'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs flex items-center justify-center gap-2 transition-all"
                  >
                    {loading ? (
                      <Loader2 className="animate-spin" size={18} />
                    ) : (
                      <>
                        <span>Login / Verify ID</span>
                        <ArrowRight size={16} />
                      </>
                    )}
                  </button>

                  <p className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-relaxed">
                    পাসওয়ার্ড সেট করা থাকলে নাম ছাড়াই শুধু মোবাইল নম্বর বা ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন (ইমেইল দিলে ইমেইলে OTP যাবে)। অথবা{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setModalMode('otp');
                        setOtpStep('TARGET');
                        setFeedback(null);
                      }}
                      className="text-blue-600 dark:text-blue-400 font-bold hover:underline"
                    >
                      OTP Verification
                    </button>{' '}
                    করুন।
                  </p>
                </form>
              )}

              <div className="flex items-center justify-center gap-2 py-3 px-4 bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700">
                <ShieldCheck className="text-emerald-500 shrink-0" size={14} />
                <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider leading-none">
                  OTP Verified &amp; Encrypted Student Access
                </span>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalTree, document.body);
}
