import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  ShieldCheck,
  Smartphone,
  Tag,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../auth/AuthProvider';
import { safeJsonParse, safeSetLocal, sanitizeExternalUrl } from '../../lib/catalogSync';
import CoursePreEnrollDetails from '../course/CoursePreEnrollDetails';

export type ManualWalletChannel = 'BKASH' | 'NAGAD' | 'ROCKET';

export interface CheckoutCourse {
  id: string;
  slug?: string;
  title: string;
  price: string | number;
  accessDurationDays?: number | null;
  category?: string;
  duration?: string;
  originalPrice?: string;
  discountPercent?: number | null;
  courseType?: 'FREE' | 'PAID';
  description?: string;
  imageUrl?: string;
  instructorIds?: string[];
}

interface CheckoutCardProps {
  course: CheckoutCourse;
  onAlreadyEnrolled?: (courseSlug: string) => void;
  onEnrolledSuccess?: (courseSlug: string) => void;
}

interface PublicCheckoutMethods {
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

interface SubmittedManualOrder {
  id: string;
  courseTitle: string;
  amount: number;
  gateway: ManualWalletChannel;
  gatewayTransactionId: string;
  senderNumber: string;
  recipientNumber: string;
}

const WALLET_META: Record<
  ManualWalletChannel,
  {
    label: string;
    shortLabel: string;
    accentBg: string;
    accentBorder: string;
    accentSoft: string;
    textAccent: string;
  }
> = {
  BKASH: {
    label: 'বিকাশ (bKash Personal)',
    shortLabel: 'bKash',
    accentBg: 'bg-[#E2136E] hover:bg-[#c80f60]',
    accentBorder: 'border-[#E2136E]',
    accentSoft: 'bg-pink-50/70 dark:bg-pink-950/30',
    textAccent: 'text-[#E2136E]',
  },
  NAGAD: {
    label: 'নগদ (Nagad Personal)',
    shortLabel: 'Nagad',
    accentBg: 'bg-[#F26522] hover:bg-[#d95417]',
    accentBorder: 'border-[#F26522]',
    accentSoft: 'bg-orange-50/70 dark:bg-orange-950/30',
    textAccent: 'text-[#F26522]',
  },
  ROCKET: {
    label: 'রকেট (Rocket Personal)',
    shortLabel: 'Rocket',
    accentBg: 'bg-[#8C3494] hover:bg-[#73277a]',
    accentBorder: 'border-[#8C3494]',
    accentSoft: 'bg-purple-50/70 dark:bg-purple-950/30',
    textAccent: 'text-[#8C3494]',
  },
};

function parsePriceBdt(rawPrice: string | number): number {
  if (typeof rawPrice === 'number') return Math.max(0, rawPrice);
  const normalized = (rawPrice || '').replace(/[০-৯]/g, (d) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(d))
  );
  if (normalized.trim().toLowerCase() === 'free') return 0;
  return parseInt(normalized.replace(/[^0-9]/g, ''), 10) || 0;
}

export default function CheckoutCard({
  course,
  onAlreadyEnrolled,
  onEnrolledSuccess,
}: CheckoutCardProps) {
  const { user } = useAuth();
  const originalPrice = useMemo(() => parsePriceBdt(course.price), [course.price]);

  const [methods, setMethods] = useState<PublicCheckoutMethods | null>(null);
  const [loadingMethods, setLoadingMethods] = useState(true);
  const [activeMode, setActiveMode] = useState<'SSLCOMMERZ' | 'BKASH_PGW' | 'MANUAL'>('SSLCOMMERZ');

  // Manual Send Money + TrxID state
  const [manualChannel, setManualChannel] = useState<ManualWalletChannel>('BKASH');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedRecipient, setCopiedRecipient] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<SubmittedManualOrder | null>(null);

  // Promo state
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [promoFeedback, setPromoFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [validatingPromo, setValidatingPromo] = useState(false);
  const [couponsEnabled, setCouponsEnabled] = useState(true);
  const [availableCoupons, setAvailableCoupons] = useState<
    Array<{
      id: string;
      code: string;
      discountType: 'PERCENT' | 'FIXED';
      discountValue: number;
      label?: string;
    }>
  >([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingMethods(true);

    Promise.all([
      fetch(`/api/payments/coupons?courseId=${encodeURIComponent(course.id)}`, {
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
      fetch('/api/payments/gateway-methods', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null),
    ]).then(([couponsData, gatewayData]) => {
      if (!active) return;

      if (couponsData) {
        setCouponsEnabled(couponsData.couponsEnabled !== false);
        setAvailableCoupons(Array.isArray(couponsData.coupons) ? couponsData.coupons : []);
      }

      if (gatewayData) {
        setMethods(gatewayData);
        const channels: ManualWalletChannel[] = (['BKASH', 'NAGAD', 'ROCKET'] as const).filter(
          (ch) => Boolean(gatewayData.manual?.channels?.[ch])
        );
        if (channels.length > 0) {
          setManualChannel(channels[0]);
        }

        if (gatewayData.sslcommerz?.enabled) {
          setActiveMode('SSLCOMMERZ');
        } else if (gatewayData.bkash?.enabled) {
          setActiveMode('BKASH_PGW');
        } else if (gatewayData.manual?.enabled) {
          setActiveMode('MANUAL');
        } else {
          setActiveMode('SSLCOMMERZ');
        }
      }
      setLoadingMethods(false);
    });

    return () => {
      active = false;
    };
  }, [course.id]);

  useEffect(() => {
    if (!senderNumber && user?.user_metadata?.mobile) {
      setSenderNumber(String(user.user_metadata.mobile));
    }
  }, [user, senderNumber]);

  const payableAmount = Math.max(0, originalPrice - discountAmount);

  const configuredManualChannels = useMemo((): ManualWalletChannel[] => {
    if (!methods?.manual?.channels) return [];
    return (['BKASH', 'NAGAD', 'ROCKET'] as const).filter((ch) =>
      Boolean(methods.manual.channels[ch])
    );
  }, [methods]);

  const activeRecipientNumber = methods?.manual?.channels?.[manualChannel] || '';

  const syncLocalEnrollment = (courseId: string, courseTitle: string, price: string | number) => {
    if (!user) return;
    const enrollList = safeJsonParse<string[]>(
      localStorage.getItem(`enrollments_${user.id}`),
      []
    );
    if (!enrollList.includes(courseId)) {
      safeSetLocal(`enrollments_${user.id}`, [...enrollList, courseId]);
    }
    const globalEnrollments = safeJsonParse<any[]>(
      localStorage.getItem('global_enrollments'),
      []
    );
    if (!globalEnrollments.some((e) => e.user_id === user.id && e.course_id === courseId)) {
      safeSetLocal('global_enrollments', [
        {
          id: `${user.id}_${courseId}`,
          user_id: user.id,
          user_email: user.email,
          course_id: courseId,
          course_title: courseTitle,
          price: String(price || '0'),
          status: 'ACTIVE',
          enrolled_at: new Date().toISOString(),
        },
        ...globalEnrollments,
      ]);
    }
  };

  const handleApplyPromo = async (codeOverride?: string) => {
    const code = (codeOverride ?? promoInput).trim().toUpperCase();
    if (!code) {
      setPromoFeedback({
        type: 'error',
        message: 'অনুগ্রহ করে একটি প্রোমো কোড লিখুন (Enter a Promo Code)।',
      });
      return;
    }

    setValidatingPromo(true);
    setPromoFeedback(null);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/validate-promo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId: course.id,
          promoCode: code,
          fallbackTitle: course.title,
          fallbackPriceBdt: originalPrice,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Promo validation failed');
      }

      if (data.valid) {
        setAppliedPromo(data.code);
        setPromoInput(data.code);
        setDiscountAmount(Number(data.discountAmount) || 0);
        setPromoFeedback({
          type: 'success',
          message: data.label ? `${data.message} (${data.label})` : data.message,
        });
      } else {
        setAppliedPromo('');
        setDiscountAmount(0);
        setPromoFeedback({
          type: 'error',
          message: data.message || 'প্রোমো কোডটি সঠিক নয়।',
        });
      }
    } catch (err: any) {
      setPromoFeedback({
        type: 'error',
        message: err?.message || 'প্রোমো কোড যাচাই করা যায়নি।',
      });
    } finally {
      setValidatingPromo(false);
    }
  };

  const handleFreeEnroll = async () => {
    if (!user) {
      setErrorMsg('এনরোল করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      // If 100% coupon dropped a paid course to ৳0, verify coupon via sslcommerz/init
      if (originalPrice > 0 && appliedPromo) {
        const res = await fetch('/api/payments/sslcommerz/init', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: user.id,
            courseId: course.id,
            promoCode: appliedPromo,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'অ্যাক্সেস চালু করা যায়নি।');
        }
        const safeUrl = sanitizeExternalUrl(data.GatewayPageURL);
        if (safeUrl) {
          window.location.assign(safeUrl);
          return;
        }
      }

      const res = await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          mode: 'FREE',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'অ্যাক্সেস চালু করা যায়নি।');
      }

      syncLocalEnrollment(course.id, course.title, 0);
      const slug = course.slug || course.id;
      if (onEnrolledSuccess) {
        onEnrolledSuccess(slug);
      } else {
        window.location.assign(`/dashboard/courses/${slug}`);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'এনরোল করতে সমস্যা হয়েছে।');
      setSubmitting(false);
    }
  };

  const handleSslCommerzPay = async () => {
    if (!user) {
      setErrorMsg('পেমেন্ট করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/sslcommerz/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          promoCode: appliedPromo || undefined,
          customerName: user.user_metadata?.full_name || 'Student',
          customerEmail: user.email || 'student@uop.edu',
          customerPhone: user.user_metadata?.mobile || '01700000000',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.alreadyEnrolled) {
        if (onAlreadyEnrolled) {
          onAlreadyEnrolled(data.courseSlug || course.slug || course.id);
          return;
        }
        window.location.assign(`/dashboard/courses/${data.courseSlug || course.id}`);
        return;
      }

      const safeGatewayUrl = sanitizeExternalUrl(data.GatewayPageURL);
      if (!res.ok || !safeGatewayUrl) {
        throw new Error(data.error || 'SSLCommerz পেমেন্ট সেশন তৈরি করা যায়নি।');
      }

      window.location.assign(safeGatewayUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'SSLCommerz পেমেন্ট শুরু করা যায়নি।');
      setSubmitting(false);
    }
  };

  const handleBkashPgwPay = async () => {
    if (!user) {
      setErrorMsg('পেমেন্ট করার আগে অনুগ্রহ করে লগইন করুন (Login Required)।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/bkash/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          promoCode: appliedPromo || undefined,
          payerReference: user.user_metadata?.mobile || user.id,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.alreadyEnrolled) {
        if (onAlreadyEnrolled) {
          onAlreadyEnrolled(data.courseSlug || course.slug || course.id);
          return;
        }
        window.location.assign(`/dashboard/courses/${data.courseSlug || course.id}`);
        return;
      }

      const safeBkashUrl = sanitizeExternalUrl(data.bkashURL);
      if (!res.ok || !safeBkashUrl) {
        throw new Error(data.error || 'bKash পেমেন্ট সেশন তৈরি করা যায়নি।');
      }

      window.location.assign(safeBkashUrl);
    } catch (err: any) {
      setErrorMsg(err?.message || 'bKash পেমেন্ট শুরু করা যায়নি।');
      setSubmitting(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setErrorMsg('পেমেন্ট তথ্য জমা দেওয়ার আগে অনুগ্রহ করে লগইন করুন।');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/payments/manual/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          channel: manualChannel,
          senderNumber: senderNumber.trim(),
          transactionId: transactionId.trim().toUpperCase(),
          promoCode: appliedPromo || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && data.alreadyEnrolled) {
        if (onAlreadyEnrolled) {
          onAlreadyEnrolled(data.courseSlug || course.slug || course.id);
          return;
        }
        window.location.assign(`/dashboard/courses/${data.courseSlug || course.id}`);
        return;
      }

      if (!res.ok || !data.submitted) {
        throw new Error(data.error || 'পেমেন্ট তথ্য জমা দেওয়া যায়নি।');
      }

      setSubmittedOrder({
        id: data.order?.id || '',
        courseTitle: course.title,
        amount: data.order?.amount ?? payableAmount,
        gateway: manualChannel,
        gatewayTransactionId: data.order?.gatewayTransactionId || transactionId.trim().toUpperCase(),
        senderNumber: senderNumber.trim(),
        recipientNumber: activeRecipientNumber,
      });
      setTransactionId('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'পেমেন্ট তথ্য জমা দিতে সমস্যা হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyNumber = async () => {
    if (!activeRecipientNumber) return;
    try {
      await navigator.clipboard.writeText(activeRecipientNumber);
      setCopiedRecipient(true);
      setTimeout(() => setCopiedRecipient(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (submittedOrder) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="bg-amber-600 text-white px-6 py-5 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-amber-100">
              Pending Admin Verification
            </p>
            <h3 className="text-lg font-extrabold mt-0.5">
              পেমেন্ট তথ্য জমা হয়েছে (যাচাইয়ের অপেক্ষায়)
            </h3>
          </div>
          <Clock className="w-7 h-7 text-amber-100 shrink-0" />
        </div>

        <div className="p-6 space-y-5">
          <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
            আপনার <strong>{WALLET_META[submittedOrder.gateway].shortLabel}</strong> Send Money তথ্য ও
            Transaction ID যাচাইয়ের জন্য পাঠানো হয়েছে। অ্যাডমিন টাকা প্রাপ্তি নিশ্চিত করে অ্যাপ্রুভ
            করলেই আপনার কোর্স অ্যাক্সেস ও প্রাইভেট গ্রুপ OTP চালু হবে।
          </div>

          <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-200 dark:border-slate-700 space-y-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">অর্ডার আইডি</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {submittedOrder.id}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">কোর্স</span>
              <span className="font-bold text-slate-900 dark:text-white text-right">
                {submittedOrder.courseTitle}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">প্রেরক নম্বর</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {submittedOrder.senderNumber}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Transaction ID</span>
              <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400">
                {submittedOrder.gatewayTransactionId}
              </span>
            </div>
            <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <span className="font-bold text-slate-700 dark:text-slate-300">পরিশোধিত টাকা</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                ৳{submittedOrder.amount.toLocaleString('en-US')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.location.assign(`/payment/success?orderId=${encodeURIComponent(submittedOrder.id)}`)}
            className="w-full py-3.5 px-5 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:opacity-95 text-white font-bold text-sm flex items-center justify-center gap-2 transition-all"
          >
            <span>অর্ডার স্ট্যাটাস দেখুন</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="bg-slate-900 dark:bg-slate-950 text-white px-6 py-5 flex items-center justify-between border-b border-slate-800 gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-blue-400">
            Verified Payment Checkout
          </p>
          <h3 className="text-lg font-extrabold mt-0.5 leading-snug">
            কোর্স পেমেন্ট গেটওয়ে
          </h3>
        </div>
        <div className="flex items-center gap-1.5 bg-white/10 px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          100% Verified
        </div>
      </div>

      <div className="p-6 space-y-5">
        {/* Course & Pricing Summary */}
        <div className="bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-4 border border-slate-200/70 dark:border-slate-700 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Course Title
              </span>
              <p className="font-bold text-slate-900 dark:text-white text-base mt-0.5">
                {course.title}
              </p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 shrink-0 whitespace-nowrap">
              {course.accessDurationDays && course.accessDurationDays > 0
                ? `${course.accessDurationDays} Days Access`
                : 'Full Access'}
            </span>
          </div>

          <div className="border-t border-slate-200/80 dark:border-slate-700 pt-3 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600 dark:text-slate-300">
              <span>কোর্স ফি (Course Fee)</span>
              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                {originalPrice === 0 ? 'Free' : `৳${originalPrice.toLocaleString('en-US')}`}
              </span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>প্রোমো ডিসকাউন্ট ({appliedPromo})</span>
                <span className="font-bold tabular-nums">
                  -৳{discountAmount.toLocaleString('en-US')}
                </span>
              </div>
            )}

            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200/80 dark:border-slate-700">
              <span className="font-bold text-slate-900 dark:text-white">
                পরিশোধযোগ্য (Payable Amount)
              </span>
              <span className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums">
                {payableAmount === 0 ? 'Free' : `৳${payableAmount.toLocaleString('en-US')}`}
              </span>
            </div>
          </div>
        </div>

        {/* Pre-Payment Course Details, Course Instructors & Non-Refundable Notice */}
        <CoursePreEnrollDetails course={course} variant="checkout" />

        {/* Coupon Input */}
        {originalPrice > 0 && couponsEnabled && (
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              কুপন / প্রোমো কোড (Coupon Code)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                placeholder="কুপন কোড লিখুন"
                className="flex-1 px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold uppercase tracking-wider focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 outline-none"
              />
              <button
                type="button"
                disabled={validatingPromo}
                onClick={() => handleApplyPromo()}
                className="px-5 py-2.5 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {validatingPromo ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
              </button>
            </div>

            {availableCoupons.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                  সক্রিয় কুপন:
                </span>
                {availableCoupons.map((cpn) => (
                  <button
                    key={cpn.id || cpn.code}
                    type="button"
                    onClick={() => {
                      setPromoInput(cpn.code);
                      handleApplyPromo(cpn.code);
                    }}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors tabular-nums"
                  >
                    {cpn.code} ·{' '}
                    {cpn.discountType === 'PERCENT'
                      ? `${cpn.discountValue}% OFF`
                      : `৳${cpn.discountValue} OFF`}
                  </button>
                ))}
              </div>
            )}

            {promoFeedback && (
              <p
                className={`text-xs font-semibold flex items-center gap-1.5 pt-1 ${
                  promoFeedback.type === 'success'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {promoFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                {promoFeedback.message}
              </p>
            )}
          </div>
        )}

        {/* Free Course Action OR Paid Checkout Options */}
        {payableAmount <= 0 ? (
          <>
            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={handleFreeEnroll}
              className="w-full py-4 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>অ্যাক্সেস চালু হচ্ছে...</span>
                </>
              ) : (
                <>
                  <span>ফ্রি এনরোল করুন (Unlock Now)</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </>
        ) : loadingMethods ? (
          <div className="py-10 text-center space-y-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin mx-auto text-blue-600" />
            <p className="text-xs font-semibold">পেমেন্ট গেটওয়ে অপশন লোড হচ্ছে...</p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Gateway Method Selector Tabs */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                পেমেন্ট মাধ্যম নির্বাচন করুন (Select Payment Method)
              </label>

              <div className="grid grid-cols-1 gap-2">
                {/* 1. SSLCommerz Official Multi-Channel Gateway */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveMode('SSLCOMMERZ');
                    setErrorMsg(null);
                  }}
                  className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 ${
                    activeMode === 'SSLCOMMERZ'
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-slate-900 dark:text-white text-sm">
                          SSLCommerz অনলাইন পেমেন্ট
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            methods?.sslcommerz.enabled
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {methods?.sslcommerz.enabled
                            ? methods.sslcommerz.mode === 'sandbox-api'
                              ? 'Sandbox'
                              : 'Instant Unlock'
                            : 'Setup Pending'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        bKash, Nagad, Rocket, VISA / Mastercard ও Net Banking (অটো-যাচাই)
                      </p>
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      activeMode === 'SSLCOMMERZ'
                        ? 'border-blue-600'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {activeMode === 'SSLCOMMERZ' && (
                      <div className="w-2.5 h-2.5 rounded-full bg-blue-600" />
                    )}
                  </div>
                </button>

                {/* 2. Direct bKash PGW (only shown if merchant API configured) */}
                {methods?.bkash.enabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMode('BKASH_PGW');
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 ${
                      activeMode === 'BKASH_PGW'
                        ? 'border-[#E2136E] bg-pink-50/70 dark:bg-pink-950/30 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#E2136E] text-white flex items-center justify-center shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                          অফিসিয়াল bKash পেমেন্ট গেটওয়ে
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          বিকাশ মার্চেন্ট পোর্টালে অটোমেটিক টাকা কেটে কোর্স আনলক হবে
                        </p>
                      </div>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        activeMode === 'BKASH_PGW'
                          ? 'border-[#E2136E]'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {activeMode === 'BKASH_PGW' && (
                        <div className="w-2.5 h-2.5 rounded-full bg-[#E2136E]" />
                      )}
                    </div>
                  </button>
                )}

                {/* 3. Verified Send Money + TrxID */}
                {configuredManualChannels.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMode('MANUAL');
                      setErrorMsg(null);
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 ${
                      activeMode === 'MANUAL'
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30 shadow-sm'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Wallet className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 dark:text-white text-sm">
                          Send Money + TrxID ভেরিফিকেশন
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {configuredManualChannels.map((c) => WALLET_META[c].shortLabel).join(' / ')} নম্বরে Send Money করে TrxID দিন (অ্যাডমিন যাচাই করে আনলক করবেন)
                        </p>
                      </div>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        activeMode === 'MANUAL'
                          ? 'border-emerald-600'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {activeMode === 'MANUAL' && (
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                      )}
                    </div>
                  </button>
                )}
              </div>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Mode Content */}
            {activeMode === 'SSLCOMMERZ' && (
              <div className="space-y-3">
                {methods?.sslcommerz.enabled ? (
                  <>
                    <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                      নিচের বাটনে ক্লিক করলে আপনি অফিসিয়াল <strong>SSLCommerz</strong> নিরাপদ
                      পেমেন্ট পেজে চলে যাবেন। সেখানে bKash, Nagad, Rocket, কার্ড বা ব্যাংকের মাধ্যমে
                      টাকা পরিশোধ হলেই অটোমেটিক কোর্স আনলক হবে।
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleSslCommerzPay}
                      className="w-full py-4 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg shadow-blue-600/20 transition-all disabled:opacity-60"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>SSLCommerz গেটওয়েতে নেওয়া হচ্ছে...</span>
                        </>
                      ) : (
                        <>
                          <span>
                            SSLCommerz দিয়ে পেমেন্ট করুন (৳{payableAmount.toLocaleString('en-US')})
                          </span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-bold">SSLCommerz গেটওয়ে এখনো কনফিগার করা হয়নি।</p>
                    <p>
                      ফ্রি অ্যাক্সেস রোধ করতে পেমেন্ট ছাড়া কোনো কোর্স আনলক হবে না।{' '}
                      {configuredManualChannels.length > 0
                        ? 'উপর থেকে Send Money + TrxID অপশন ব্যবহার করে পেমেন্ট সম্পন্ন করতে পারেন।'
                        : 'অ্যাডমিন প্যানেলের Settings থেকে SSLCommerz Store ID অথবা bKash/Nagad নম্বর সেট করুন।'}
                    </p>
                    {configuredManualChannels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveMode('MANUAL')}
                        className="mt-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs inline-flex items-center gap-1.5"
                      >
                        Send Money + TrxID দিয়ে পেমেন্ট করুন
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeMode === 'BKASH_PGW' && methods?.bkash.enabled && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-pink-50/70 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-800 text-xs text-pink-950 dark:text-pink-200 leading-relaxed">
                  নিচের বাটনে ক্লিক করলে সরাসরি অফিসিয়াল <strong>bKash Checkout</strong> পেজে
                  যাবেন এবং আপনার বিকাশ অ্যাকাউন্ট থেকে টাকা কাটার পরই কোর্স চালু হবে।
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleBkashPgwPay}
                  className="w-full py-4 px-6 rounded-2xl bg-[#E2136E] hover:bg-[#c80f60] text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>bKash গেটওয়েতে নেওয়া হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <span>
                        bKash দিয়ে পেমেন্ট করুন (৳{payableAmount.toLocaleString('en-US')})
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            )}

            {activeMode === 'MANUAL' && configuredManualChannels.length > 0 && (
              <form onSubmit={handleManualSubmit} className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {configuredManualChannels.map((ch) => {
                      const meta = WALLET_META[ch];
                      const selected = manualChannel === ch;
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => {
                            setManualChannel(ch);
                            setCopiedRecipient(false);
                          }}
                          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border-2 transition-all ${
                            selected
                              ? `${meta.accentBorder} ${meta.accentSoft} text-slate-900 dark:text-white`
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {meta.shortLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                      নিচের <strong>{WALLET_META[manualChannel].label}</strong> নম্বরে ঠিক{' '}
                      <strong className="text-slate-900 dark:text-white">
                        ৳{payableAmount.toLocaleString('en-US')}
                      </strong>{' '}
                      Send Money করুন:
                    </p>
                    <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                      <span className="font-mono text-base font-black text-slate-900 dark:text-white tabular-nums">
                        {activeRecipientNumber}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyNumber}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                      >
                        {copiedRecipient ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedRecipient ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold">
                      নিরাপত্তার স্বার্থে আপনার বিকাশ/নগদ পিন এখানে লিখবেন না। টাকা পাঠানোর পর প্রাপ্ত TrxID নিচে দিন।
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        যে নম্বর থেকে পাঠিয়েছেন <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={senderNumber}
                        onChange={(e) => setSenderNumber(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-bold tabular-nums outline-none focus:border-blue-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        Transaction ID (TrxID) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={transactionId}
                        onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                        placeholder="যেমন: BGH7A2K9X1"
                        className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl text-sm font-mono font-bold uppercase outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm tracking-wide flex items-center justify-center gap-2.5 shadow-lg transition-all disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>তথ্য জমা হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <span>পেমেন্ট ভেরিফিকেশনের জন্য সাবমিট করুন</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
