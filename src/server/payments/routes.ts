import express, { type Request, type Response } from 'express';
import {
  calculatePromoPricing,
  computeCourseExpiryDate,
  deleteCouponRule,
  generateGroupJoinCode,
  generateId,
  getAllUserEnrollments,
  getCouponsState,
  getCourseFromCatalog,
  getEnrollmentByUserAndCourse,
  getOrderAuditLogs,
  getOrderByBkashPaymentId,
  getOrderById,
  getOrderBySslTranId,
  getOrderByTransactionId,
  getUserEnrollments,
  listAllEnrollments,
  listAllOrders,
  runAtomicTransaction,
  setCouponsGlobalEnabled,
  toggleCouponRule,
  upsertCouponRule,
} from './store.ts';
import { extractAdminToken, requireFullAdminAuth } from '../admin/authRoutes.ts';
import { verifyAdminSessionToken } from '../admin/authStore.ts';
import {
  fulfillEnrollment,
  markOrderFailedOrCancelled,
  refundOrderAndRevokeAccess,
} from './fulfillmentService.ts';
import { verifyCourseAccess } from '../access/accessGuard.ts';
import {
  createBkashPayment,
  executeBkashPayment,
  getBkashConfig,
  grantBkashToken,
} from './bkashService.ts';
import {
  getSslCommerzConfig,
  initSslCommerzSession,
  testSslCommerzConnection,
  validateSslCommerzPayment,
} from './sslcommerzService.ts';
import {
  getPublicCheckoutMethods,
  getPublicGatewayConfigSummary,
  loadManualRecipientNumbers,
  saveStoredPaymentGatewayConfig,
} from './gatewayConfig.ts';
import type { Enrollment, PaymentOrder } from './types.ts';
import { broadcastNotification } from '../notifications/store.ts';
import { deleteStudentProgress, wipeAllProgress } from '../courses/routes.ts';
import {
  deleteStudentExamSubmissions,
  wipeAllExamSubmissions,
} from '../exams/store.ts';
import {
  deleteStudentAccountById,
  findStudentById,
  wipeAllStudentAccounts,
} from '../students/authStore.ts';
import { flushCloudSyncNow } from '../storage/dataDir.ts';

function getAppOrigin(req: Request): string {
  if (process.env.APP_URL?.trim()) {
    return process.env.APP_URL.trim().replace(/\/+$/, '');
  }
  const forwardedProto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim();
  const proto = forwardedProto || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function createPaymentsRouter() {
  const router = express.Router();
  router.use(express.urlencoded({ extended: true }));

  // 0. Public available payment gateway capabilities (no secrets exposed)
  router.get('/gateway-methods', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json(getPublicCheckoutMethods());
  });

  // 1. Validate Promo Code (Server-side calculation)
  router.post('/validate-promo', (req: Request, res: Response) => {
    const { courseId, promoCode, fallbackTitle, fallbackPriceBdt } = req.body || {};
    if (!courseId || typeof courseId !== 'string') {
      return res.status(400).json({ error: 'courseId is required' });
    }

    const course = getCourseFromCatalog(
      courseId,
      typeof fallbackTitle === 'string' ? fallbackTitle : undefined,
      typeof fallbackPriceBdt === 'number' ? fallbackPriceBdt : undefined
    );

    if (!course) {
      return res.status(404).json({ error: 'Course not found' });
    }

    const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
    return res.json({
      courseId: course.id,
      courseTitle: course.title,
      ...pricing,
    });
  });

  // 1b. Fetch Coupon Configuration (public active coupons or full admin list when authenticated)
  router.get('/coupons', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    const state = getCouponsState();
    const token = extractAdminToken(req);
    const adminSession = verifyAdminSessionToken(token);
    const isVerifiedAdmin = adminSession?.role === 'FULL_ADMIN';
    const requestedCourseId =
      typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';

    if (isVerifiedAdmin) {
      return res.json({
        couponsEnabled: state.couponsEnabled,
        coupons: state.coupons,
      });
    }

    const filteredPublic = state.couponsEnabled
      ? state.coupons.filter((c) => {
          if (!c.isActive) return false;
          if (c.appliesTo === 'BOOKS') return false;
          if (!Array.isArray(c.courseIds) || c.courseIds.length === 0) return true;
          return requestedCourseId ? c.courseIds.includes(requestedCourseId) : false;
        })
      : [];

    return res.json({
      couponsEnabled: state.couponsEnabled,
      coupons: filteredPublic,
    });
  });

  // 1c. Admin: Global ON/OFF toggle for coupon system
  router.post('/coupons/global-toggle', requireFullAdminAuth, (req: Request, res: Response) => {
    const enabled = Boolean(req.body?.enabled);
    const updated = setCouponsGlobalEnabled(enabled);
    return res.json({
      saved: true,
      couponsEnabled: updated.couponsEnabled,
      coupons: updated.coupons,
    });
  });

  // 1d. Admin: Create or update custom coupon with % discount & course/book scope
  router.post('/coupons', requireFullAdminAuth, (req: Request, res: Response) => {
    try {
      const {
        id,
        code,
        discountType,
        discountValue,
        maxDiscountBdt,
        appliesTo,
        courseIds,
        bookIds,
        label,
        isActive,
      } = req.body || {};
      const coupon = upsertCouponRule({
        id: typeof id === 'string' ? id : undefined,
        code: String(code || ''),
        discountType: discountType === 'FIXED' ? 'FIXED' : 'PERCENT',
        discountValue: Number(discountValue),
        maxDiscountBdt:
          maxDiscountBdt !== null && maxDiscountBdt !== undefined && maxDiscountBdt !== ''
            ? Number(maxDiscountBdt)
            : null,
        appliesTo:
          appliesTo === 'COURSES' || appliesTo === 'BOOKS' ? appliesTo : 'ALL',
        courseIds: Array.isArray(courseIds) ? courseIds : undefined,
        bookIds: Array.isArray(bookIds) ? bookIds : undefined,
        label: typeof label === 'string' ? label : undefined,
        isActive: typeof isActive === 'boolean' ? isActive : true,
      });
      return res.json({ saved: true, coupon, state: getCouponsState() });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'কুপন সংরক্ষণ করা যায়নি।' });
    }
  });

  // 1e. Admin: Toggle individual coupon ON/OFF or adjust % or scope
  router.patch('/coupons/:id/toggle', requireFullAdminAuth, (req: Request, res: Response) => {
    const updated = toggleCouponRule(req.params.id, {
      isActive: typeof req.body?.isActive === 'boolean' ? req.body.isActive : undefined,
      discountValue:
        typeof req.body?.discountValue === 'number' ? req.body.discountValue : undefined,
      appliesTo:
        req.body?.appliesTo === 'ALL' ||
        req.body?.appliesTo === 'COURSES' ||
        req.body?.appliesTo === 'BOOKS'
          ? req.body.appliesTo
          : undefined,
      courseIds: Array.isArray(req.body?.courseIds) ? req.body.courseIds : undefined,
      bookIds: Array.isArray(req.body?.bookIds) ? req.body.bookIds : undefined,
    });
    if (!updated) {
      return res.status(404).json({ error: 'কুপন খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ updated: true, coupon: updated, state: getCouponsState() });
  });

  // 1f. Admin: Delete coupon
  router.delete('/coupons/:id', requireFullAdminAuth, (req: Request, res: Response) => {
    const deleted = deleteCouponRule(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'কুপন খুঁজে পাওয়া যায়নি।' });
    }
    return res.json({ deleted: true, state: getCouponsState() });
  });

  async function ensureJoinCodesForEnrollments(list: Enrollment[]): Promise<void> {
    const missingIds = list.filter((e) => !e.groupJoinCode).map((e) => e.id);
    if (missingIds.length === 0) return;
    await runAtomicTransaction((state) => {
      for (const id of missingIds) {
        const target = state.enrollments.find((e) => e.id === id);
        if (target && !target.groupJoinCode) {
          target.groupJoinCode = generateGroupJoinCode();
          target.groupVerificationStatus = target.groupVerificationStatus || 'PENDING';
        }
      }
    });
  }

  function enrichEnrollmentRecord(enr: Enrollment, ordersPool?: PaymentOrder[]) {
    const course = getCourseFromCatalog(enr.courseId);
    const matchedOrder =
      (enr.orderId ? getOrderById(enr.orderId) : null) ||
      ordersPool?.find((o) => o.id === enr.orderId || (o.userId === enr.userId && o.courseId === enr.courseId && o.status === 'SUCCESS')) ||
      null;
    const enrolledByAdminEmail =
      typeof matchedOrder?.metadata?.enrolledByAdminEmail === 'string'
        ? matchedOrder.metadata.enrolledByAdminEmail
        : '';
    const enrolledByAdminName =
      typeof matchedOrder?.metadata?.enrolledByAdminName === 'string'
        ? matchedOrder.metadata.enrolledByAdminName
        : '';
    return {
      ...enr,
      groupJoinCode: enr.groupJoinCode || '',
      groupVerificationStatus: enr.groupVerificationStatus || 'PENDING',
      courseTitle: matchedOrder?.courseTitle || course?.title || enr.courseId,
      fbGroupUrl: course?.fbGroupUrl || '',
      telegramGroupUrl: course?.telegramGroupUrl || '',
      amountPaidBdt: matchedOrder?.amount ?? course?.priceBdt ?? 0,
      gateway: matchedOrder?.gateway || 'AUTO',
      transactionId: matchedOrder?.gatewayTransactionId || matchedOrder?.id || enr.orderId || enr.id,
      enrolledByAdminEmail,
      enrolledByAdminName,
      banType: enr.banType || null,
      bannedAt: enr.bannedAt || null,
      bannedUntil: enr.bannedUntil || null,
      banReason: enr.banReason || null,
      bannedByAdminEmail: enr.bannedByAdminEmail || null,
      expelledNoRefund: Boolean(enr.expelledNoRefund),
      previousStatusBeforeBan: enr.previousStatusBeforeBan || null,
    };
  }

  // 2. Fetch real-time Order + Enrollment status (used by /payment/success & /payment/fail)
  router.get('/orders/:orderId', async (req: Request, res: Response) => {
    const { orderId } = req.params;
    const order = getOrderById(orderId);
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    let enrollment = getEnrollmentByUserAndCourse(order.userId, order.courseId);
    if (enrollment) {
      await ensureJoinCodesForEnrollments([enrollment]);
      enrollment = getEnrollmentByUserAndCourse(order.userId, order.courseId);
    }
    const auditLogs = getOrderAuditLogs(order.id);
    const { rawGatewayPayload: _omitRawPayload, ...safeMeta } = (order.metadata || {}) as Record<
      string,
      unknown
    >;
    const sanitizedOrder = {
      ...order,
      metadata: safeMeta,
    };

    return res.json({
      order: sanitizedOrder,
      enrollment: enrollment ? enrichEnrollmentRecord(enrollment, [order]) : null,
      auditLogs,
    });
  });

  // 3. List enrollments for a user (supports includeAll=true for dashboard badges)
  router.get('/enrollments', async (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const includeAll = req.query.includeAll === 'true' || req.query.includeAll === '1';
    if (!userId) {
      return res.status(400).json({ error: 'userId query param is required' });
    }

    // Lazily verify any active/banned enrollments so expired durations or expired temp bans auto-update
    const allCurrent = getAllUserEnrollments(userId);
    for (const enr of allCurrent) {
      if (
        enr.status === 'BANNED' ||
        (enr.status === 'ACTIVE' && enr.expiresAt && new Date() >= new Date(enr.expiresAt))
      ) {
        await verifyCourseAccess(userId, enr.courseId);
      }
    }
    await ensureJoinCodesForEnrollments(getAllUserEnrollments(userId));

    const userOrders = listAllOrders(userId);
    const list = includeAll ? getAllUserEnrollments(userId) : getUserEnrollments(userId);

    return res.json({
      enrollments: list.map((e) => enrichEnrollmentRecord(e, userOrders)),
      orders: includeAll ? userOrders : undefined,
    });
  });

  // 3b. Single Source of Truth course access check endpoint
  router.get('/access/:courseId', async (req: Request, res: Response) => {
    const { courseId } = req.params;
    const userId = typeof req.query.userId === 'string' ? req.query.userId : '';
    const access = await verifyCourseAccess(userId, courseId);
    return res
      .status(access.httpStatus)
      .setHeader('Cache-Control', 'no-store, private')
      .json(access);
  });

  // 3c. List payment orders (admin for all orders, or scoped to specific userId)
  router.get('/orders', (req: Request, res: Response) => {
    const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const token = extractAdminToken(req);
    const adminSession = verifyAdminSessionToken(token);
    const isVerifiedAdmin = adminSession?.role === 'FULL_ADMIN';
    if (!userId && !isVerifiedAdmin) {
      return res.status(401).json({ error: 'Unauthorized: Full Admin authentication required' });
    }
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ orders: listAllOrders(userId || undefined) });
  });

  // 3d. Refund payment order & immediately revoke course access + reverse referrals (Admin only)
  router.post('/orders/:orderId/refund', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { orderId } = req.params;
      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim()
          : 'পেমেন্ট রিফান্ড করা হয়েছে';
      const result = await refundOrderAndRevokeAccess(orderId, reason);
      return res.json({
        refunded: true,
        ...result,
      });
    } catch (err: any) {
      return res.status(404).json({
        error: err?.message || 'Failed to refund order',
      });
    }
  });

  // 3e. Delete a student and all server-side enrollments, orders, progress, and exam submissions
  router.delete('/students/:userId', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.params.userId || '').trim();
      if (!cleanUserId) {
        return res.status(400).json({ error: 'userId is required' });
      }

      const paymentStats = await runAtomicTransaction((state) => {
        const prevOrders = state.paymentOrders.length;
        const prevEnrollments = state.enrollments.length;
        state.paymentOrders = state.paymentOrders.filter((o) => o.userId !== cleanUserId);
        state.enrollments = state.enrollments.filter((e) => e.userId !== cleanUserId);
        state.referralRewards = state.referralRewards.filter(
          (r) => r.referrerUserId !== cleanUserId && r.referredUserId !== cleanUserId
        );
        state.auditLogs = state.auditLogs.filter((l) => l.userId !== cleanUserId);
        return {
          removedOrders: prevOrders - state.paymentOrders.length,
          removedEnrollments: prevEnrollments - state.enrollments.length,
        };
      });

      const removedProgress = deleteStudentProgress(cleanUserId);
      const removedSubmissions = await deleteStudentExamSubmissions(cleanUserId);
      const removedAccount = await deleteStudentAccountById(cleanUserId);

      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        deleted: true,
        userId: cleanUserId,
        ...paymentStats,
        removedProgress,
        removedSubmissions,
        removedAccount,
      });
    } catch (err) {
      console.error('[Delete Student Error]', err);
      return res.status(500).json({ error: 'Failed to delete student records' });
    }
  });

  // 3f. Wipe all student records across payments, progress, and exam submissions
  router.post('/students/wipe-all', requireFullAdminAuth, async (_req: Request, res: Response) => {
    try {
      await runAtomicTransaction((state) => {
        state.paymentOrders = [];
        state.enrollments = [];
        state.referralRewards = [];
        state.auditLogs = [];
      });
      wipeAllProgress();
      await wipeAllExamSubmissions();
      await wipeAllStudentAccounts();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({ wiped: true });
    } catch (err) {
      console.error('[Wipe Students Error]', err);
      return res.status(500).json({ error: 'Failed to wipe student records' });
    }
  });

  // 4. Instant automatic enrollment activation (ONLY for free courses or verified admin manual activation)
  router.post('/enroll-activate', async (req: Request, res: Response) => {
    try {
      const { userId, courseId, mode, courseTitle, priceBdt } = req.body || {};
      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const isAdminManual = mode === 'ADMIN_MANUAL';
      let verifiedAdminSession: ReturnType<typeof verifyAdminSessionToken> = null;
      if (isAdminManual) {
        const token = extractAdminToken(req);
        verifiedAdminSession = verifyAdminSessionToken(token);
        if (!verifiedAdminSession || verifiedAdminSession.role !== 'FULL_ADMIN') {
          return res.status(403).json({ error: 'Unauthorized: Valid Full Admin session required' });
        }
      }

      const course = getCourseFromCatalog(
        String(courseId),
        isAdminManual && typeof courseTitle === 'string' ? courseTitle : undefined,
        isAdminManual && typeof priceBdt === 'number' ? priceBdt : undefined
      );

      if (!isAdminManual && !course) {
        return res.status(404).json({
          error: 'কোর্সটি সার্ভারে পাওয়া যায়নি। পেমেন্ট ছাড়া এনরোল করা যায়নি।',
        });
      }

      const authoritativePrice = course?.priceBdt ?? Math.max(0, Number(priceBdt) || 0);
      if (!isAdminManual && authoritativePrice > 0) {
        return res.status(403).json({
          error: 'পেইড কোর্সে অ্যাক্সেস পেতে ভেরিফায়েড পেমেন্ট সম্পন্ন করতে হবে। পেমেন্ট ছাড়া এনরোল করা যাবে না।',
        });
      }

      if (!isAdminManual) {
        const banCheck = await verifyCourseAccess(String(userId), String(courseId));
        if (
          banCheck.reason === 'BANNED_TEMPORARY' ||
          banCheck.reason === 'BANNED_PERMANENT'
        ) {
          return res.status(403).json({ error: banCheck.message, banned: true });
        }
      }

      const nowDate = new Date();
      const now = nowDate.toISOString();
      const expiresAt = computeCourseExpiryDate(course, nowDate);
      const resolvedTitle = course?.title || String(courseTitle || 'Course');
      const resolvedAmount = authoritativePrice;
      const manualAdminEmail = verifiedAdminSession?.email || '';
      const manualAdminName =
        verifiedAdminSession?.name || verifiedAdminSession?.username || '';

      const result = await runAtomicTransaction((state) => {
        const orderId = generateId(mode === 'ADMIN_MANUAL' ? 'man' : 'free');

        const order: PaymentOrder = {
          id: orderId,
          userId: String(userId),
          courseId: String(courseId),
          courseSlug: String(courseId),
          courseTitle: resolvedTitle,
          amount: resolvedAmount,
          gateway: isAdminManual ? 'OFFLINE' : 'AUTO',
          status: 'SUCCESS',
          gatewayTransactionId: isAdminManual
            ? `OFFLINE_${orderId.replace(/^man_/, '').toUpperCase()}`
            : `FREE_${orderId}`,
          bkashPaymentId: null,
          sslTranId: null,
          promoCodeDiscount: 0,
          metadata: {
            mode: mode || 'FREE',
            autoApproved: true,
            ...(isAdminManual
              ? {
                  enrolledByAdmin: true,
                  enrolledByAdminEmail: manualAdminEmail,
                  enrolledByAdminName: manualAdminName,
                }
              : {}),
          },
          createdAt: now,
          updatedAt: now,
        };
        state.paymentOrders.push(order);

        const existing = state.enrollments.find(
          (e) => e.userId === userId && e.courseId === courseId
        );
        let enrollment: Enrollment;
        if (existing) {
          existing.status = 'ACTIVE';
          existing.orderId = order.id;
          existing.enrolledAt = now;
          existing.expiresAt = expiresAt;
          existing.revokedAt = null;
          existing.revocationReason = null;
          existing.banType = null;
          existing.bannedAt = null;
          existing.bannedUntil = null;
          existing.banReason = null;
          existing.bannedByAdminEmail = null;
          existing.expelledNoRefund = false;
          existing.previousStatusBeforeBan = null;
          existing.accessTokenVersion = (existing.accessTokenVersion || 1) + 1;
          existing.groupJoinCode = existing.groupJoinCode || generateGroupJoinCode();
          existing.groupVerificationStatus = existing.groupVerificationStatus || 'PENDING';
          enrollment = existing;
        } else {
          enrollment = {
            id: generateId('enr'),
            userId: String(userId),
            courseId: String(courseId),
            orderId: order.id,
            enrolledAt: now,
            expiresAt,
            revokedAt: null,
            revocationReason: null,
            accessTokenVersion: 1,
            status: 'ACTIVE' as const,
            groupJoinCode: generateGroupJoinCode(),
            groupVerificationStatus: 'PENDING',
          };
          state.enrollments.push(enrollment);
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: String(userId),
          event: 'AUTO_ENROLLMENT_ACTIVATED',
          details: {
            courseId,
            mode: mode || 'FREE',
            expiresAt,
            groupJoinCode: enrollment.groupJoinCode,
          },
          createdAt: now,
        });

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `কোর্স ও গ্রুপ অ্যাক্সেস OTP: ${enrollment.groupJoinCode}`,
          message: `${resolvedTitle} কোর্সে আপনার এনরোলমেন্ট সম্পন্ন হয়েছে। প্রাইভেট FB/Telegram গ্রুপে জয়েন করতে আপনার OTP কোড: ${enrollment.groupJoinCode}`,
          courseId: String(courseId),
          courseTitle: resolvedTitle,
          targetUserId: String(userId),
          link: `/course/${encodeURIComponent(String(courseId))}`,
          dedupeKey: `enroll-otp:${enrollment.id}:${enrollment.groupJoinCode}`,
        });

        return { order, enrollment };
      });

      await flushCloudSyncNow();

      return res.json({
        activated: true,
        order: result.order,
        enrollment: enrichEnrollmentRecord(result.enrollment, [result.order]),
      });
    } catch (err) {
      console.error('[Enroll Activate Error]', err);
      return res.status(500).json({ error: 'Failed to activate enrollment' });
    }
  });

  // 4a-1. Student submits their Group Join OTP after clicking FB / Telegram link
  router.post('/enrollments/:enrollmentId/submit-group-otp', async (req: Request, res: Response) => {
    try {
      const { enrollmentId } = req.params;
      const userId = String(req.body?.userId || '').trim();
      const submittedOtp = String(req.body?.submittedOtp || '').trim();
      const memberHandle = String(req.body?.memberHandle || '').trim().slice(0, 120);
      const rawPlatform = String(req.body?.platform || 'BOTH').toUpperCase();
      const platform: 'FACEBOOK' | 'TELEGRAM' | 'BOTH' =
        rawPlatform === 'FACEBOOK' || rawPlatform === 'TELEGRAM' ? rawPlatform : 'BOTH';

      if (!userId || !submittedOtp) {
        return res.status(400).json({
          error: 'আপনার OTP কোড এবং প্রোফাইল তথ্য লিখুন।',
        });
      }

      const outcome = await runAtomicTransaction((state) => {
        const enr = state.enrollments.find((e) => e.id === enrollmentId);
        if (!enr || enr.userId !== userId) {
          return { error: 'এনরোলমেন্ট রেকর্ড পাওয়া যায়নি।', status: 404 as const };
        }
        if (enr.status !== 'ACTIVE') {
          return { error: 'শুধুমাত্র সক্রিয় এনরোলমেন্টের জন্য গ্রুপ ভেরিফিকেশন করা যাবে।', status: 403 as const };
        }
        if (!enr.groupJoinCode) {
          enr.groupJoinCode = generateGroupJoinCode();
        }
        if (submittedOtp !== enr.groupJoinCode) {
          return {
            error: 'প্রদত্ত OTP কোডটি আপনার অটো-জেনারেটেড গ্রুপ কোডের সাথে মেলেনি। সঠিক ৬-সংখ্যার OTP দিন।',
            status: 400 as const,
          };
        }

        const now = new Date().toISOString();
        enr.groupSubmittedOtp = submittedOtp;
        enr.groupMemberHandle = memberHandle || enr.groupMemberHandle || '';
        enr.groupPlatformSubmitted = platform;
        enr.groupSubmittedAt = now;
        if (enr.groupVerificationStatus !== 'APPROVED') {
          enr.groupVerificationStatus = 'SUBMITTED';
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: enr.userId,
          event: 'GROUP_OTP_SUBMITTED_BY_STUDENT',
          details: {
            enrollmentId: enr.id,
            courseId: enr.courseId,
            platform,
            memberHandle: enr.groupMemberHandle,
          },
          createdAt: now,
        });

        return { ok: true as const, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      return res.json({
        submitted: true,
        enrollment: enrichEnrollmentRecord(outcome.enrollment),
        message: 'আপনার গ্রুপ OTP যাচাইয়ের জন্য পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই অ্যাপ্রুভ করবেন।',
      });
    } catch (err) {
      console.error('[Submit Group OTP Error]', err);
      return res.status(500).json({ error: 'OTP জমা দিতে সমস্যা হয়েছে।' });
    }
  });

  // 4a-2. Admin: List all Group OTP verification requests & codes
  router.get('/admin/group-verifications', requireFullAdminAuth, async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, private');
      const all = listAllEnrollments();
      await ensureJoinCodesForEnrollments(all);
      const refreshed = listAllEnrollments();
      const orders = listAllOrders();

      const items = refreshed.map((enr) => {
        const enriched = enrichEnrollmentRecord(enr, orders);
        const std = findStudentById(enr.userId);
        return {
          ...enriched,
          studentName: std?.full_name || 'Student',
          studentRoll: std?.studentId || 'N/A',
          studentEmail: std?.email || '',
          studentPhone: std?.phone || '',
        };
      });

      return res.json({ items, verifications: items });
    } catch (err) {
      console.error('[Admin Group Verifications Error]', err);
      return res.status(500).json({ error: 'Failed to load group verifications' });
    }
  });

  // 4a-2b. Admin: List active, banned, and expelled enrollments for Admin Student Management
  router.get('/admin/enrollments', requireFullAdminAuth, async (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, private');
      const all = listAllEnrollments();
      for (const enr of all) {
        if (enr.status === 'BANNED' && enr.banType === 'TEMPORARY' && enr.bannedUntil) {
          await verifyCourseAccess(enr.userId, enr.courseId);
        }
      }
      const afterSweep = listAllEnrollments();
      await ensureJoinCodesForEnrollments(afterSweep.filter((e) => e.status === 'ACTIVE'));
      const refreshed = listAllEnrollments().filter(
        (e) =>
          e.status === 'ACTIVE' ||
          e.status === 'BANNED' ||
          (e.status === 'REVOKED' && Boolean(e.expelledNoRefund))
      );
      const orders = listAllOrders();

      const enrollments = refreshed.map((enr) => enrichEnrollmentRecord(enr, orders));
      return res.json({ enrollments });
    } catch (err) {
      console.error('[Admin Enrollments Error]', err);
      return res.status(500).json({ error: 'Failed to load enrollments' });
    }
  });

  // 4a-2c. Admin: Offline Manual Course Enrollment + Automatic Identical Invoice Generation
  router.post('/admin/manual-enroll', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.body?.userId || '').trim();
      const cleanCourseId = String(req.body?.courseId || '').trim();
      const fallbackTitle =
        typeof req.body?.courseTitle === 'string' ? req.body.courseTitle.trim() : undefined;
      const receiptNote =
        typeof req.body?.offlineReceiptNo === 'string'
          ? req.body.offlineReceiptNo.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
          : '';
      const rawPaidAmount = req.body?.paidAmountBdt;

      if (!cleanUserId || !cleanCourseId) {
        return res.status(400).json({ error: 'শিক্ষার্থী এবং কোর্স নির্বাচন করুন।' });
      }

      const student = findStudentById(cleanUserId);
      if (!student) {
        return res.status(404).json({ error: 'শিক্ষার্থীর অ্যাকাউন্ট পাওয়া যায়নি।' });
      }

      const numericPaidInput =
        rawPaidAmount !== undefined && rawPaidAmount !== null && String(rawPaidAmount).trim() !== ''
          ? Math.max(0, Math.round(Number(rawPaidAmount) || 0))
          : undefined;

      const course = getCourseFromCatalog(cleanCourseId, fallbackTitle, numericPaidInput);
      if (!course && !fallbackTitle) {
        return res.status(404).json({ error: 'কোর্সটি ক্যাটালগে পাওয়া যায়নি।' });
      }

      const resolvedTitle = course?.title || fallbackTitle || cleanCourseId;
      const resolvedAmount =
        numericPaidInput !== undefined ? numericPaidInput : course?.priceBdt ?? 0;

      const accessStatus = await verifyCourseAccess(student.id, cleanCourseId);
      if (
        accessStatus.reason === 'BANNED_TEMPORARY' ||
        accessStatus.reason === 'BANNED_PERMANENT'
      ) {
        return res.status(409).json({
          error: 'এই শিক্ষার্থী এই কোর্স থেকে ব্যান অবস্থায় আছেন। পুনরায় এনরোল করার আগে Unban করুন।',
        });
      }

      const existing = getEnrollmentByUserAndCourse(student.id, cleanCourseId);
      if (existing && existing.status === 'ACTIVE') {
        const notExpired =
          !existing.expiresAt || new Date() < new Date(existing.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'এই শিক্ষার্থী ইতিমধ্যেই নির্বাচিত কোর্সে এনরোল করা আছেন।',
          });
        }
      }

      const adminSession = (req as any).adminSession as
        | { email?: string; username?: string; name?: string }
        | undefined;
      const enrolledByAdminEmail = String(adminSession?.email || '').trim().toLowerCase();
      const enrolledByAdminName = String(
        adminSession?.name || adminSession?.username || 'Admin'
      ).trim();

      const nowDate = new Date();
      const now = nowDate.toISOString();
      const expiresAt = computeCourseExpiryDate(course, nowDate);

      const outcome = await runAtomicTransaction((state) => {
        const orderId = generateId('off');
        const trxId = receiptNote
          ? `OFFLINE_${receiptNote.toUpperCase()}`
          : `OFFLINE_${orderId.replace(/^off_/, '').toUpperCase()}`;

        const order: PaymentOrder = {
          id: orderId,
          userId: student.id,
          courseId: cleanCourseId,
          courseSlug: course?.slug || cleanCourseId,
          courseTitle: resolvedTitle,
          amount: resolvedAmount,
          gateway: 'OFFLINE',
          status: 'SUCCESS',
          gatewayTransactionId: trxId,
          bkashPaymentId: null,
          sslTranId: null,
          promoCodeDiscount: 0,
          metadata: {
            mode: 'ADMIN_OFFLINE_ADMISSION',
            offlineAdmission: true,
            enrolledByAdmin: true,
            enrolledByAdminEmail,
            enrolledByAdminName,
            offlineReceiptNo: receiptNote || null,
            studentName: student.full_name,
            studentRoll: student.studentId,
            studentPhone: student.phone,
          },
          createdAt: now,
          updatedAt: now,
        };
        state.paymentOrders.push(order);

        const targetEnr = state.enrollments.find(
          (e) => e.userId === student.id && e.courseId === cleanCourseId
        );
        let enrollment: Enrollment;
        if (targetEnr) {
          targetEnr.status = 'ACTIVE';
          targetEnr.orderId = order.id;
          targetEnr.enrolledAt = now;
          targetEnr.expiresAt = expiresAt;
          targetEnr.revokedAt = null;
          targetEnr.revocationReason = null;
          targetEnr.banType = null;
          targetEnr.bannedAt = null;
          targetEnr.bannedUntil = null;
          targetEnr.banReason = null;
          targetEnr.bannedByAdminEmail = null;
          targetEnr.expelledNoRefund = false;
          targetEnr.previousStatusBeforeBan = null;
          targetEnr.accessTokenVersion = (targetEnr.accessTokenVersion || 1) + 1;
          targetEnr.groupJoinCode = targetEnr.groupJoinCode || generateGroupJoinCode();
          targetEnr.groupVerificationStatus = targetEnr.groupVerificationStatus || 'PENDING';
          enrollment = targetEnr;
        } else {
          enrollment = {
            id: generateId('enr'),
            userId: student.id,
            courseId: cleanCourseId,
            orderId: order.id,
            enrolledAt: now,
            expiresAt,
            revokedAt: null,
            revocationReason: null,
            accessTokenVersion: 1,
            status: 'ACTIVE',
            groupJoinCode: generateGroupJoinCode(),
            groupVerificationStatus: 'PENDING',
          };
          state.enrollments.push(enrollment);
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: student.id,
          event: 'ADMIN_OFFLINE_ENROLLMENT',
          details: {
            courseId: cleanCourseId,
            courseTitle: resolvedTitle,
            amount: resolvedAmount,
            trxId,
            groupJoinCode: enrollment.groupJoinCode,
            studentRoll: student.studentId,
            enrolledByAdminEmail,
            enrolledByAdminName,
          },
          createdAt: now,
        });

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `অফলাইন ভর্তি ও ইনভয়েস সম্পন্ন: ${resolvedTitle}`,
          message: `অ্যাডমিন আপনার স্টুডেন্ট আইডি (${student.studentId})-তে ${resolvedTitle} কোর্সটি যোগ করেছেন। আপনার ইনভয়েস ও গ্রুপ OTP (${enrollment.groupJoinCode}) প্রোফাইলে যুক্ত হয়েছে।`,
          courseId: cleanCourseId,
          courseTitle: resolvedTitle,
          targetUserId: student.id,
          link: `/course/${encodeURIComponent(cleanCourseId)}`,
          dedupeKey: `offline-enroll:${enrollment.id}:${order.id}`,
        });

        return { order, enrollment };
      });

      await flushCloudSyncNow();

      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(201).json({
        enrolled: true,
        order: outcome.order,
        enrollment: enrichEnrollmentRecord(outcome.enrollment, [outcome.order]),
      });
    } catch (err: any) {
      console.error('[Admin Manual Enroll Error]', err);
      return res.status(500).json({
        error: err?.message || 'অফলাইন কোর্স এনরোল করা যায়নি।',
      });
    }
  });

  // 4a-2d. Admin: Temporary (N days) or Permanent Ban from a Course
  router.post('/admin/course-ban', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.body?.userId || '').trim();
      const cleanCourseId = String(req.body?.courseId || '').trim();
      const rawBanType = String(req.body?.banType || 'TEMPORARY').trim().toUpperCase();
      const banType: 'TEMPORARY' | 'PERMANENT' =
        rawBanType === 'PERMANENT' ? 'PERMANENT' : 'TEMPORARY';
      const rawDays = Number(req.body?.durationDays);
      const reasonInput =
        typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      if (!cleanUserId || !cleanCourseId) {
        return res.status(400).json({ error: 'শিক্ষার্থী এবং কোর্স নির্বাচন করুন।' });
      }

      const student = findStudentById(cleanUserId);
      if (!student) {
        return res.status(404).json({ error: 'শিক্ষার্থীর অ্যাকাউন্ট পাওয়া যায়নি।' });
      }

      if (banType === 'TEMPORARY') {
        if (!Number.isFinite(rawDays) || rawDays < 1 || rawDays > 3650) {
          return res.status(400).json({
            error: 'সাময়িক ব্যানের জন্য ১ থেকে ৩৬৫০ দিনের মধ্যে সঠিক দিন সংখ্যা দিন।',
          });
        }
      }

      const course = getCourseFromCatalog(cleanCourseId);
      const existingCheck = getEnrollmentByUserAndCourse(student.id, cleanCourseId);
      if (!course && !existingCheck) {
        return res.status(404).json({ error: 'কোর্সটি খুঁজে পাওয়া যায়নি।' });
      }

      const adminSession = (req as any).adminSession as
        | { email?: string; username?: string; name?: string }
        | undefined;
      const adminEmail = String(adminSession?.email || '').trim().toLowerCase();
      const durationDays = banType === 'TEMPORARY' ? Math.floor(rawDays) : null;
      const nowDate = new Date();
      const now = nowDate.toISOString();
      const bannedUntil =
        banType === 'TEMPORARY' && durationDays
          ? new Date(nowDate.getTime() + durationDays * 86400_000).toISOString()
          : null;
      const cleanReason =
        reasonInput ||
        (banType === 'PERMANENT'
          ? 'নীতিমালা ভঙ্গের কারণে এই কোর্স থেকে স্থায়ীভাবে ব্যান করা হয়েছে।'
          : `নীতিমালা ভঙ্গের কারণে ${durationDays} দিনের জন্য সাময়িকভাবে ব্যান করা হয়েছে।`);
      const courseTitle = course?.title || cleanCourseId;

      const outcome = await runAtomicTransaction((state) => {
        let enr = state.enrollments.find(
          (e) => e.userId === student.id && e.courseId === cleanCourseId
        );

        if (enr) {
          const prevStatus =
            enr.status === 'BANNED'
              ? enr.previousStatusBeforeBan || (enr.orderId ? 'ACTIVE' : 'NOT_ENROLLED')
              : enr.status;
          enr.previousStatusBeforeBan = prevStatus;
          enr.status = 'BANNED';
          enr.banType = banType;
          enr.bannedAt = now;
          enr.bannedUntil = bannedUntil;
          enr.banReason = cleanReason;
          enr.bannedByAdminEmail = adminEmail;
          enr.revokedAt = now;
          enr.revocationReason = cleanReason;
          enr.accessTokenVersion = (enr.accessTokenVersion || 1) + 1;
        } else {
          enr = {
            id: generateId('ban'),
            userId: student.id,
            courseId: cleanCourseId,
            orderId: null,
            enrolledAt: now,
            expiresAt: null,
            revokedAt: now,
            revocationReason: cleanReason,
            accessTokenVersion: 1,
            status: 'BANNED',
            banType,
            bannedAt: now,
            bannedUntil,
            banReason: cleanReason,
            bannedByAdminEmail: adminEmail,
            expelledNoRefund: false,
            previousStatusBeforeBan: 'NOT_ENROLLED',
          };
          state.enrollments.push(enr);
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: student.id,
          event: banType === 'PERMANENT' ? 'COURSE_STUDENT_BANNED_PERMANENT' : 'COURSE_STUDENT_BANNED_TEMPORARY',
          details: {
            courseId: cleanCourseId,
            courseTitle,
            banType,
            durationDays,
            bannedUntil,
            reason: cleanReason,
            bannedByAdminEmail: adminEmail,
          },
          createdAt: now,
        });

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title:
            banType === 'PERMANENT'
              ? `কোর্স থেকে স্থায়ী ব্যান: ${courseTitle}`
              : `কোর্স থেকে সাময়িক ব্যান (${durationDays} দিন): ${courseTitle}`,
          message:
            banType === 'PERMANENT'
              ? `${courseTitle} কোর্স থেকে আপনাকে স্থায়ীভাবে ব্যান করা হয়েছে। কারণ: ${cleanReason}`
              : `${courseTitle} কোর্স থেকে আপনাকে ${durationDays} দিনের জন্য সাময়িকভাবে ব্যান করা হয়েছে (${new Date(
                  bannedUntil!
                ).toLocaleDateString('bn-BD')} পর্যন্ত)। কারণ: ${cleanReason}`,
          courseId: cleanCourseId,
          courseTitle,
          targetUserId: student.id,
          link: `/dashboard/courses`,
          dedupeKey: `course-ban:${enr.id}:${now}`,
        });

        return enr;
      });

      await flushCloudSyncNow();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        banned: true,
        enrollment: enrichEnrollmentRecord(outcome),
      });
    } catch (err: any) {
      console.error('[Admin Course Ban Error]', err);
      return res.status(500).json({ error: err?.message || 'কোর্স ব্যান করা যায়নি।' });
    }
  });

  // 4a-2e. Admin: Unban / Restore student access on a course
  router.post('/admin/course-unban', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.body?.userId || '').trim();
      const cleanCourseId = String(req.body?.courseId || '').trim();
      if (!cleanUserId || !cleanCourseId) {
        return res.status(400).json({ error: 'userId এবং courseId প্রয়োজন।' });
      }

      const adminSession = (req as any).adminSession as
        | { email?: string }
        | undefined;
      const adminEmail = String(adminSession?.email || '').trim().toLowerCase();
      const course = getCourseFromCatalog(cleanCourseId);
      const courseTitle = course?.title || cleanCourseId;

      const outcome = await runAtomicTransaction((state) => {
        const idx = state.enrollments.findIndex(
          (e) => e.userId === cleanUserId && e.courseId === cleanCourseId
        );
        if (idx === -1) {
          return { error: 'এই কোর্সের কোনো ব্যান রেকর্ড পাওয়া যায়নি।', status: 404 as const };
        }
        const enr = state.enrollments[idx];
        if (enr.status !== 'BANNED') {
          return { error: 'শিক্ষার্থী বর্তমানে এই কোর্সে ব্যান অবস্থায় নেই।', status: 400 as const };
        }

        const now = new Date().toISOString();
        const prevStatus =
          enr.previousStatusBeforeBan || (enr.orderId ? 'ACTIVE' : 'NOT_ENROLLED');

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: cleanUserId,
          event: 'COURSE_STUDENT_UNBANNED',
          details: {
            courseId: cleanCourseId,
            courseTitle,
            restoredStatus: prevStatus,
            unbannedByAdminEmail: adminEmail,
          },
          createdAt: now,
        });

        if (prevStatus === 'NOT_ENROLLED') {
          state.enrollments.splice(idx, 1);
          broadcastNotification({
            type: 'ANNOUNCEMENT',
            title: `কোর্স ব্যান প্রত্যাহার: ${courseTitle}`,
            message: `${courseTitle} কোর্স থেকে আপনার ব্যান অ্যাডমিন কর্তৃক তুলে নেওয়া হয়েছে।`,
            courseId: cleanCourseId,
            courseTitle,
            targetUserId: cleanUserId,
            link: `/course/${encodeURIComponent(cleanCourseId)}`,
            dedupeKey: `course-unban:${cleanUserId}:${cleanCourseId}:${now}`,
          });
          return { ok: true as const, removedPlaceholder: true, enrollment: null };
        }

        const isExpiredNow =
          prevStatus === 'ACTIVE' &&
          enr.expiresAt !== null &&
          Date.now() >= new Date(enr.expiresAt).getTime();

        enr.status = isExpiredNow ? 'EXPIRED' : prevStatus;
        enr.banType = null;
        enr.bannedAt = null;
        enr.bannedUntil = null;
        enr.banReason = null;
        enr.bannedByAdminEmail = null;
        enr.previousStatusBeforeBan = null;
        if (enr.status === 'ACTIVE') {
          enr.revokedAt = null;
          enr.revocationReason = null;
          enr.expelledNoRefund = false;
        }
        enr.accessTokenVersion = (enr.accessTokenVersion || 1) + 1;

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `কোর্স ব্যান প্রত্যাহার: ${courseTitle}`,
          message: `${courseTitle} কোর্স থেকে আপনার নিষেধাজ্ঞা তুলে নেওয়া হয়েছে।`,
          courseId: cleanCourseId,
          courseTitle,
          targetUserId: cleanUserId,
          link: `/course/${encodeURIComponent(cleanCourseId)}`,
          dedupeKey: `course-unban:${enr.id}:${now}`,
        });

        return { ok: true as const, removedPlaceholder: false, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      await flushCloudSyncNow();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        unbanned: true,
        removedPlaceholder: outcome.removedPlaceholder,
        enrollment: outcome.enrollment ? enrichEnrollmentRecord(outcome.enrollment) : null,
      });
    } catch (err: any) {
      console.error('[Admin Course Unban Error]', err);
      return res.status(500).json({ error: err?.message || 'ব্যান প্রত্যাহার করা যায়নি।' });
    }
  });

  // 4a-2f. Admin: Expel / Remove Student from Enrolled Course WITHOUT Refund (Policy Violation)
  router.post('/admin/course-expel', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const cleanUserId = String(req.body?.userId || '').trim();
      const cleanCourseId = String(req.body?.courseId || '').trim();
      const alsoPermanentBan = Boolean(req.body?.alsoPermanentBan);
      const reasonInput =
        typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';

      if (!cleanUserId || !cleanCourseId) {
        return res.status(400).json({ error: 'শিক্ষার্থী এবং কোর্স নির্বাচন করুন।' });
      }

      const student = findStudentById(cleanUserId);
      if (!student) {
        return res.status(404).json({ error: 'শিক্ষার্থীর অ্যাকাউন্ট পাওয়া যায়নি।' });
      }

      const adminSession = (req as any).adminSession as
        | { email?: string }
        | undefined;
      const adminEmail = String(adminSession?.email || '').trim().toLowerCase();
      const course = getCourseFromCatalog(cleanCourseId);
      const courseTitle = course?.title || cleanCourseId;
      const cleanReason =
        reasonInput ||
        'প্রতিষ্ঠানের নীতিমালা ভঙ্গের কারণে কোনো রিফান্ড ছাড়াই কোর্স থেকে বহিষ্কার করা হয়েছে।';

      const outcome = await runAtomicTransaction((state) => {
        const enr = state.enrollments.find(
          (e) => e.userId === student.id && e.courseId === cleanCourseId
        );
        if (!enr) {
          return {
            error: 'এই কোর্সে শিক্ষার্থীর কোনো এনরোলমেন্ট পাওয়া যায়নি।',
            status: 404 as const,
          };
        }

        const now = new Date().toISOString();
        // IMPORTANT: PaymentOrder remains SUCCESS — NO refund & NO referral reversal!
        enr.expelledNoRefund = true;
        enr.revokedAt = now;
        enr.revocationReason = cleanReason;
        enr.bannedByAdminEmail = adminEmail;
        enr.accessTokenVersion = (enr.accessTokenVersion || 1) + 1;

        if (alsoPermanentBan) {
          enr.previousStatusBeforeBan = 'REVOKED';
          enr.status = 'BANNED';
          enr.banType = 'PERMANENT';
          enr.bannedAt = now;
          enr.bannedUntil = null;
          enr.banReason = cleanReason;
        } else {
          enr.status = 'REVOKED';
          enr.banType = null;
          enr.bannedAt = null;
          enr.bannedUntil = null;
          enr.banReason = null;
          enr.previousStatusBeforeBan = null;
        }

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: student.id,
          event: 'COURSE_STUDENT_EXPELLED_NO_REFUND',
          details: {
            courseId: cleanCourseId,
            courseTitle,
            alsoPermanentBan,
            refundIssued: false,
            reason: cleanReason,
            expelledByAdminEmail: adminEmail,
          },
          createdAt: now,
        });

        broadcastNotification({
          type: 'ANNOUNCEMENT',
          title: `কোর্স থেকে বহিষ্কার (No Refund): ${courseTitle}`,
          message: `নীতিমালা ভঙ্গের কারণে কোনো রিফান্ড ছাড়াই "${courseTitle}" কোর্স থেকে আপনার এনরোলমেন্ট বাতিল করা হয়েছে।${
            alsoPermanentBan ? ' একই সাথে আপনাকে স্থায়ীভাবে ব্যান করা হয়েছে।' : ''
          } কারণ: ${cleanReason}`,
          courseId: cleanCourseId,
          courseTitle,
          targetUserId: student.id,
          link: `/dashboard/courses`,
          dedupeKey: `course-expel:${enr.id}:${now}`,
        });

        return { ok: true as const, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      await flushCloudSyncNow();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        expelled: true,
        refundIssued: false,
        enrollment: enrichEnrollmentRecord(outcome.enrollment),
      });
    } catch (err: any) {
      console.error('[Admin Course Expel Error]', err);
      return res.status(500).json({ error: err?.message || 'কোর্স থেকে বহিষ্কার করা যায়নি।' });
    }
  });

  // 4a-3. Admin: Verify & Approve or Reject student group join OTP
  router.patch('/admin/group-verifications/:enrollmentId', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { enrollmentId } = req.params;
      const action = String(req.body?.action || '').toUpperCase();
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 200) : '';

      if (action !== 'APPROVE' && action !== 'REJECT') {
        return res.status(400).json({ error: 'action must be APPROVE or REJECT' });
      }

      const outcome = await runAtomicTransaction((state) => {
        const enr = state.enrollments.find((e) => e.id === enrollmentId);
        if (!enr) {
          return { error: 'Enrollment not found', status: 404 as const };
        }
        const now = new Date().toISOString();
        enr.groupVerificationStatus = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
        enr.groupReviewedAt = now;
        enr.groupReviewNote = note || (action === 'APPROVE' ? 'অ্যাডমিন কর্তৃক ভেরিফায়েড ও অ্যাপ্রুভড' : 'তথ্য মেলেনি, পুনরায় যাচাই করুন');

        state.auditLogs.push({
          id: generateId('aud'),
          orderId: enr.orderId,
          userId: enr.userId,
          event: action === 'APPROVE' ? 'GROUP_OTP_APPROVED' : 'GROUP_OTP_REJECTED',
          details: {
            enrollmentId: enr.id,
            courseId: enr.courseId,
            groupJoinCode: enr.groupJoinCode,
            note: enr.groupReviewNote,
          },
          createdAt: now,
        });

        return { ok: true as const, enrollment: enr };
      });

      if ('error' in outcome) {
        return res.status(outcome.status).json({ error: outcome.error });
      }

      const enriched = enrichEnrollmentRecord(outcome.enrollment);
      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title:
          action === 'APPROVE'
            ? `গ্রুপ ভেরিফিকেশন অনুমোদিত: ${enriched.courseTitle}`
            : `গ্রুপ ভেরিফিকেশন আপডেট: ${enriched.courseTitle}`,
        message:
          action === 'APPROVE'
            ? `${enriched.courseTitle} কোর্সের প্রাইভেট FB/Telegram গ্রুপ OTP (${enriched.groupJoinCode}) অ্যাডমিন কর্তৃক ভেরিফাই ও অ্যাপ্রুভ হয়েছে!`
            : `${enriched.courseTitle} কোর্সের গ্রুপ OTP ভেরিফিকেশন বাতিল হয়েছে। ${enriched.groupReviewNote || ''}`,
        courseId: enriched.courseId,
        courseTitle: enriched.courseTitle,
        targetUserId: enriched.userId,
        link: `/course/${encodeURIComponent(enriched.courseId)}`,
        dedupeKey: `group-review:${enriched.id}:${action}`,
      });

      return res.json({
        updated: true,
        item: enriched,
      });
    } catch (err) {
      console.error('[Admin Group Review Error]', err);
      return res.status(500).json({ error: 'Failed to update group verification status' });
    }
  });

  // 4b. Disabled PIN/OTP bypass endpoints (410 Gone — prevents unpaid course unlocks)
  const legacyBypassDisabled = (_req: Request, res: Response) =>
    res.status(410).json({
      error:
        'পিন-ভিত্তিক সরাসরি কোর্স আনলক বন্ধ করা হয়েছে। অনুগ্রহ করে SSLCommerz অফিসিয়াল পেমেন্ট গেটওয়ে অথবা ভেরিফায়েড Send Money (TrxID) ব্যবহার করুন।',
    });
  router.post('/gateway/initiate-challenge', legacyBypassDisabled);
  router.post('/gateway/resend-code', legacyBypassDisabled);
  router.post('/gateway/confirm-payment', legacyBypassDisabled);
  router.post('/instant-pay', legacyBypassDisabled);

  // 4c. Verified Manual Send Money Submission (bKash / Nagad / Rocket + TrxID)
  // Creates a PENDING order ONLY; course stays LOCKED until Admin verifies & approves.
  router.post('/manual/submit', async (req: Request, res: Response) => {
    try {
      const { userId, courseId, channel, senderNumber, transactionId, promoCode } = req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId এবং courseId প্রয়োজন।' });
      }

      const student = findStudentById(String(userId).trim());
      if (!student) {
        return res.status(404).json({
          error: 'শিক্ষার্থীর অ্যাকাউন্ট পাওয়া যায়নি। অনুগ্রহ করে পুনরায় লগইন করুন।',
        });
      }

      const cleanChannel = String(channel || '').trim().toUpperCase();
      if (cleanChannel !== 'BKASH' && cleanChannel !== 'NAGAD' && cleanChannel !== 'ROCKET') {
        return res.status(400).json({
          error: 'সঠিক ওয়ালেট (bKash, Nagad অথবা Rocket) নির্বাচন করুন।',
        });
      }

      const manualRecipients = loadManualRecipientNumbers();
      const recipientNumber = manualRecipients[cleanChannel];
      if (!recipientNumber) {
        return res.status(503).json({
          error: `এই মুহূর্তে ${cleanChannel} Send Money নম্বর অ্যাডমিন প্যানেলে সেট করা নেই।`,
        });
      }

      const rawSender = String(senderNumber || '').trim().replace(/[\s-]/g, '');
      const normalizedSender = rawSender.startsWith('+8801')
        ? rawSender.slice(3)
        : rawSender.startsWith('8801')
          ? rawSender.slice(2)
          : rawSender;
      if (!/^01[3-9]\d{8}$/.test(normalizedSender)) {
        return res.status(400).json({
          error: 'সঠিক ১১-সংখ্যার প্রেরক মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।',
        });
      }

      const cleanTrxId = String(transactionId || '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '');
      if (!/^[A-Z0-9]{6,32}$/.test(cleanTrxId)) {
        return res.status(400).json({
          error: 'সঠিক Transaction ID (TrxID) লিখুন (কমপক্ষে ৬ অক্ষরের অক্ষর/সংখ্যা)।',
        });
      }

      const course = getCourseFromCatalog(String(courseId).trim());
      if (!course) {
        return res.status(404).json({ error: 'কোর্সটি খুঁজে পাওয়া যায়নি।' });
      }

      const accessCheck = await verifyCourseAccess(student.id, course.id);
      if (
        accessCheck.reason === 'BANNED_TEMPORARY' ||
        accessCheck.reason === 'BANNED_PERMANENT'
      ) {
        return res.status(403).json({
          error: accessCheck.message,
          banned: true,
        });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(student.id, course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        const notExpired =
          !existingEnrollment.expiresAt ||
          new Date() < new Date(existingEnrollment.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
            alreadyEnrolled: true,
            courseSlug: course.slug,
          });
        }
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
      if (pricing.payableAmount <= 0) {
        return res.status(400).json({
          error: 'এই কোর্সটি ফ্রি; সরাসরি ফ্রি এনরোল ব্যবহার করুন।',
        });
      }

      const duplicateOrder = getOrderByTransactionId(cleanTrxId);
      if (duplicateOrder) {
        return res.status(409).json({
          error: `Transaction ID "${cleanTrxId}" ইতিমধ্যেই ব্যবহার করা হয়েছে। প্রতিটি পেমেন্টের জন্য সঠিক ও ইউনিক TrxID দিন।`,
        });
      }

      const now = new Date().toISOString();
      const orderId = generateId('man');
      const order: PaymentOrder = {
        id: orderId,
        userId: student.id,
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: pricing.payableAmount,
        gateway: cleanChannel,
        status: 'PENDING',
        gatewayTransactionId: cleanTrxId,
        bkashPaymentId: null,
        sslTranId: null,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
          manualVerification: true,
          manualStatus: 'PENDING_REVIEW',
          channel: cleanChannel,
          recipientNumber,
          senderNumber: normalizedSender,
          studentName: student.full_name,
          studentRoll: student.studentId,
          studentPhone: student.phone,
          submittedAt: now,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: student.id,
          event: 'MANUAL_PAYMENT_SUBMITTED',
          details: {
            channel: cleanChannel,
            recipientNumber,
            senderNumber: normalizedSender,
            transactionId: cleanTrxId,
            amount: pricing.payableAmount,
          },
          createdAt: now,
        });
      });

      await flushCloudSyncNow();

      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title: `পেমেন্ট যাচাইয়ের অপেক্ষায় (${cleanTrxId})`,
        message: `${course.title} (৳${pricing.payableAmount}) কোর্সের ${cleanChannel} Send Money তথ্য জমা হয়েছে। অ্যাডমিন টাকা যাচাই করে অ্যাপ্রুভ করলে আপনার কোর্স আনলক হবে।`,
        courseId: course.id,
        courseTitle: course.title,
        targetUserId: student.id,
        dedupeKey: `manual-submit:${order.id}`,
      });

      res.setHeader('Cache-Control', 'no-store, private');
      return res.status(201).json({
        submitted: true,
        pendingVerification: true,
        order,
        message:
          'আপনার পেমেন্ট তথ্য (TrxID) যাচাইয়ের জন্য জমা হয়েছে। অ্যাডমিন পেমেন্ট প্রাপ্তি নিশ্চিত করে অ্যাপ্রুভ করলে কোর্স আনলক হবে।',
      });
    } catch (err: any) {
      console.error('[Manual Payment Submit Error]', err);
      return res.status(500).json({
        error: err?.message || 'পেমেন্ট তথ্য জমা দিতে সমস্যা হয়েছে।',
      });
    }
  });

  // 4d. Admin Payment Gateway Configuration & Testing Endpoints
  router.get('/admin/gateway-config', requireFullAdminAuth, (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    return res.json({ config: getPublicGatewayConfigSummary() });
  });

  router.post('/admin/gateway-config', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      saveStoredPaymentGatewayConfig({
        sslStoreId: typeof body.sslStoreId === 'string' ? body.sslStoreId : undefined,
        sslStorePasswd: typeof body.sslStorePasswd === 'string' ? body.sslStorePasswd : undefined,
        sslIsSandbox: typeof body.sslIsSandbox === 'boolean' ? body.sslIsSandbox : undefined,
        clearSsl: Boolean(body.clearSsl),
        bkashAppKey: typeof body.bkashAppKey === 'string' ? body.bkashAppKey : undefined,
        bkashAppSecret: typeof body.bkashAppSecret === 'string' ? body.bkashAppSecret : undefined,
        bkashUsername: typeof body.bkashUsername === 'string' ? body.bkashUsername : undefined,
        bkashPassword: typeof body.bkashPassword === 'string' ? body.bkashPassword : undefined,
        bkashIsSandbox: typeof body.bkashIsSandbox === 'boolean' ? body.bkashIsSandbox : undefined,
        bkashBaseUrl: typeof body.bkashBaseUrl === 'string' ? body.bkashBaseUrl : undefined,
        clearBkash: Boolean(body.clearBkash),
      });
      await flushCloudSyncNow();
      res.setHeader('Cache-Control', 'no-store, private');
      return res.json({
        saved: true,
        config: getPublicGatewayConfigSummary(),
      });
    } catch (err: any) {
      return res.status(500).json({
        error: err?.message || 'গেটওয়ে কনফিগারেশন সংরক্ষণ করা যায়নি।',
      });
    }
  });

  router.post('/admin/gateway-test', requireFullAdminAuth, async (req: Request, res: Response) => {
    const gateway = String(req.body?.gateway || 'SSLCOMMERZ').toUpperCase();
    res.setHeader('Cache-Control', 'no-store, private');
    if (gateway === 'BKASH') {
      const cfg = getBkashConfig();
      if (!cfg.isConfigured) {
        return res.json({
          ok: false,
          mode: 'not_configured',
          message: 'bKash App Key, App Secret, Username ও Password সেট করা নেই।',
        });
      }
      try {
        const tok = await grantBkashToken(true);
        return res.json({
          ok: true,
          mode: tok.mode,
          message: `bKash ${tok.mode === 'sandbox-api' ? 'Sandbox' : 'Live'} টোকেন যাচাই সফল হয়েছে!`,
        });
      } catch (err: any) {
        return res.json({
          ok: false,
          mode: cfg.mode,
          message: `bKash সংযোগ ব্যর্থ: ${err?.message || 'Invalid credentials'}`,
        });
      }
    }

    const sslTest = await testSslCommerzConnection();
    return res.json(sslTest);
  });

  // 4e. Admin Review for Pending Manual Send Money Orders (APPROVE -> unlock / REJECT -> mark FAILED)
  router.post('/admin/manual-orders/:orderId/review', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const { orderId } = req.params;
      const action = String(req.body?.action || '').trim().toUpperCase();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : '';

      if (action !== 'APPROVE' && action !== 'REJECT') {
        return res.status(400).json({ error: 'action must be APPROVE or REJECT' });
      }

      const order = getOrderById(orderId);
      if (!order) {
        return res.status(404).json({ error: 'PaymentOrder not found' });
      }

      if (order.status !== 'PENDING') {
        return res.status(400).json({
          error: `এই অর্ডারটি ইতিমধ্যেই ${order.status} অবস্থায় আছে; পুনরায় রিভিউ করা যাবে না।`,
        });
      }

      const now = new Date().toISOString();

      if (action === 'APPROVE') {
        const source =
          order.gateway === 'NAGAD'
            ? ('MANUAL_NAGAD' as const)
            : order.gateway === 'ROCKET'
              ? ('MANUAL_ROCKET' as const)
              : ('MANUAL_BKASH' as const);

        const fulfillment = await fulfillEnrollment(order.id, {
          gatewayTransactionId: order.gatewayTransactionId || order.id,
          paidAmount: order.amount,
          currency: 'BDT',
          source,
          rawGatewayPayload: {
            approvedByAdmin: true,
            reviewedAt: now,
            reviewNote: reason || 'অ্যাডমিন কর্তৃক পেমেন্ট ও TrxID যাচাই সম্পন্ন',
            senderNumber: order.metadata?.senderNumber || '',
            recipientNumber: order.metadata?.recipientNumber || '',
          },
        });

        await runAtomicTransaction((state) => {
          const target = state.paymentOrders.find((o) => o.id === order.id);
          if (target) {
            target.metadata = {
              ...target.metadata,
              manualStatus: 'APPROVED',
              reviewedAt: now,
              reviewNote: reason || 'অ্যাডমিন কর্তৃক ভেরিফায়েড ও অ্যাপ্রুভড',
            };
          }
        });

        await flushCloudSyncNow();

        return res.json({
          approved: true,
          order: fulfillment.order,
          enrollment: enrichEnrollmentRecord(fulfillment.enrollment, [fulfillment.order]),
        });
      }

      const rejectedOrder = await runAtomicTransaction((state) => {
        const target = state.paymentOrders.find((o) => o.id === order.id);
        if (!target) return null;
        target.status = 'FAILED';
        target.updatedAt = now;
        target.metadata = {
          ...target.metadata,
          manualStatus: 'REJECTED',
          reviewedAt: now,
          reviewNote: reason || 'প্রদত্ত Transaction ID যাচাই করে পেমেন্ট পাওয়া যায়নি।',
        };
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: target.id,
          userId: target.userId,
          event: 'MANUAL_PAYMENT_REJECTED',
          details: {
            transactionId: target.gatewayTransactionId,
            reason: target.metadata.reviewNote,
          },
          createdAt: now,
        });
        return target;
      });

      await flushCloudSyncNow();

      broadcastNotification({
        type: 'ANNOUNCEMENT',
        title: `পেমেন্ট ভেরিফিকেশন বাতিল: ${order.courseTitle}`,
        message: `${order.courseTitle} কোর্সের জন্য প্রদত্ত TrxID (${order.gatewayTransactionId || 'N/A'}) যাচাই করে পেমেন্ট পাওয়া যায়নি। ${reason ? `কারণ: ${reason}` : 'সঠিক TrxID দিয়ে পুনরায় চেষ্টা করুন।'}`,
        courseId: order.courseId,
        courseTitle: order.courseTitle,
        targetUserId: order.userId,
        dedupeKey: `manual-reject:${order.id}`,
      });

      return res.json({
        rejected: true,
        order: rejectedOrder,
      });
    } catch (err: any) {
      console.error('[Manual Order Review Error]', err);
      return res.status(500).json({
        error: err?.message || 'অর্ডার রিভিউ সম্পন্ন করা যায়নি।',
      });
    }
  });

  // =========================================================================
  // bKash Tokenized Checkout API Endpoints (Admin/Live PGW Only)
  // =========================================================================

  // POST /api/payments/bkash/grant-token
  router.post('/bkash/grant-token', requireFullAdminAuth, async (req: Request, res: Response) => {
    try {
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const token = await grantBkashToken(forceRefresh);
      return res.json({
        tokenReady: true,
        expiresAt: token.expiresAt,
        mode: token.mode,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || 'Failed to acquire bKash token',
      });
    }
  });

  // POST /api/payments/bkash/create
  router.post('/bkash/create', async (req: Request, res: Response) => {
    try {
      const { userId, courseId, promoCode, payerReference } = req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const course = getCourseFromCatalog(String(courseId));

      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const accessCheck = await verifyCourseAccess(String(userId), course.id);
      if (
        accessCheck.reason === 'BANNED_TEMPORARY' ||
        accessCheck.reason === 'BANNED_PERMANENT'
      ) {
        return res.status(403).json({
          error: accessCheck.message,
          banned: true,
        });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(String(userId), course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        const notExpired =
          !existingEnrollment.expiresAt ||
          new Date() < new Date(existingEnrollment.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
            alreadyEnrolled: true,
            courseSlug: course.slug,
          });
        }
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);
      if (pricing.payableAmount > 0 && !getBkashConfig().isConfigured) {
        return res.status(503).json({
          error:
            'bKash Merchant API এখনো কনফিগার করা নেই। অনুগ্রহ করে SSLCommerz গেটওয়ে অথবা ভেরিফায়েড Send Money (TrxID) ব্যবহার করুন।',
        });
      }

      const now = new Date().toISOString();
      const orderId = generateId('ord');

      const order: PaymentOrder = {
        id: orderId,
        userId: String(userId),
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: pricing.payableAmount,
        gateway: 'BKASH',
        status: 'PENDING',
        gatewayTransactionId: null,
        bkashPaymentId: null,
        sslTranId: null,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'ORDER_CREATED',
          details: { gateway: 'BKASH', amount: order.amount },
          createdAt: now,
        });
      });

      // Edge case: 100% promo discount
      if (pricing.payableAmount <= 0) {
        await fulfillEnrollment(order.id, {
          gatewayTransactionId: `FREE_${order.id}`,
          paidAmount: 0,
          currency: 'BDT',
          source: 'FREE_COUPON',
        });
        await flushCloudSyncNow();
        return res.json({
          orderId: order.id,
          bkashURL: `/payment/success?orderId=${encodeURIComponent(order.id)}`,
          freeEnrollment: true,
        });
      }

      const origin = getAppOrigin(req);
      const callbackURL = `${origin}/api/payments/bkash/callback?orderId=${encodeURIComponent(
        order.id
      )}`;

      let bkashResult: Awaited<ReturnType<typeof createBkashPayment>>;
      try {
        bkashResult = await createBkashPayment({
          orderId: order.id,
          amount: pricing.payableAmount,
          payerReference: String(payerReference || userId),
          callbackURL,
          origin,
        });
      } catch (gatewayErr: any) {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          gatewayErr?.message || 'bKash payment session initialization failed'
        );
        await flushCloudSyncNow();
        return res.status(502).json({
          error: gatewayErr?.message || 'Failed to initiate bKash payment',
        });
      }

      await runAtomicTransaction((state) => {
        const stored = state.paymentOrders.find((o) => o.id === order.id);
        if (stored) {
          stored.bkashPaymentId = bkashResult.paymentID;
          stored.metadata = {
            ...stored.metadata,
            merchantInvoiceNumber: bkashResult.merchantInvoiceNumber,
            gatewayMode: bkashResult.mode,
          };
          stored.updatedAt = new Date().toISOString();
        }
      });

      await flushCloudSyncNow();

      return res.json({
        orderId: order.id,
        paymentID: bkashResult.paymentID,
        bkashURL: bkashResult.bkashURL,
        amount: pricing.payableAmount,
        mode: bkashResult.mode,
      });
    } catch (err: any) {
      console.error('[bKash Create Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to initiate bKash payment',
      });
    }
  });

  // POST /api/payments/bkash/execute
  router.post('/bkash/execute', async (req: Request, res: Response) => {
    try {
      if (!getBkashConfig().isConfigured) {
        return res.status(503).json({
          error: 'bKash Merchant Tokenized API কনফিগার করা নেই।',
        });
      }

      const { paymentID, orderId } = req.body || {};
      if (!paymentID) {
        return res.status(400).json({ error: 'paymentID is required' });
      }

      const order =
        (orderId ? getOrderById(String(orderId)) : null) ||
        getOrderByBkashPaymentId(String(paymentID));

      if (!order) {
        return res.status(404).json({ error: 'PaymentOrder not found' });
      }

      if (order.bkashPaymentId && order.bkashPaymentId !== String(paymentID)) {
        return res.status(400).json({ error: 'bKash paymentID mismatch' });
      }

      const execution = await executeBkashPayment(String(paymentID));
      if (
        execution.transactionStatus !== 'Completed' ||
        execution.currency.toUpperCase() !== 'BDT' ||
        Math.abs(execution.amount - order.amount) > 0.01
      ) {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          `bKash verification failed (${execution.transactionStatus}, ৳${execution.amount} ${execution.currency})`,
          execution.rawPayload
        );
        await flushCloudSyncNow();
        return res.status(400).json({ error: 'Payment validation failed or amount mismatch' });
      }

      const result = await fulfillEnrollment(order.id, {
        gatewayTransactionId: execution.trxID,
        paidAmount: execution.amount,
        currency: execution.currency,
        bkashPaymentId: execution.paymentID,
        source: 'BKASH_EXECUTE',
        rawGatewayPayload: execution.rawPayload,
      });

      await flushCloudSyncNow();

      return res.json(result);
    } catch (err: any) {
      console.error('[bKash Execute Error]', err);
      return res.status(500).json({
        error: err?.message || 'bKash execute failed',
      });
    }
  });

  // GET /api/payments/bkash/callback
  router.get('/bkash/callback', async (req: Request, res: Response) => {
    const paymentID = String(req.query.paymentID || '');
    const status = String(req.query.status || '').toLowerCase();
    const orderIdParam = String(req.query.orderId || '');

    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (paymentID ? getOrderByBkashPaymentId(paymentID) : null);

    if (!order) {
      return res.redirect('/payment/fail?reason=order_not_found');
    }

    if (status !== 'success') {
      const mappedStatus = status === 'cancel' ? 'CANCELLED' : 'FAILED';
      await markOrderFailedOrCancelled(
        order.id,
        mappedStatus,
        `bKash callback status: ${status || 'unknown'}`,
        { paymentID, status }
      );
      await flushCloudSyncNow();
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=${encodeURIComponent(
          status || 'failed'
        )}`
      );
    }

    try {
      if (!getBkashConfig().isConfigured) {
        return res.redirect(`/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=not_configured`);
      }

      const resolvedPaymentId = paymentID || order.bkashPaymentId || '';
      if (!resolvedPaymentId || (order.bkashPaymentId && resolvedPaymentId !== order.bkashPaymentId)) {
        return res.redirect(`/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=payment_id_mismatch`);
      }

      const execution = await executeBkashPayment(resolvedPaymentId);

      if (
        execution.transactionStatus !== 'Completed' ||
        execution.currency.toUpperCase() !== 'BDT' ||
        Math.abs(execution.amount - order.amount) > 0.01
      ) {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          `bKash status/amount check failed: ${execution.transactionStatus} (${execution.amount} ${execution.currency})`,
          execution.rawPayload
        );
        await flushCloudSyncNow();
        return res.redirect(
          `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=not_completed`
        );
      }

      await fulfillEnrollment(order.id, {
        gatewayTransactionId: execution.trxID,
        paidAmount: execution.amount,
        currency: execution.currency,
        bkashPaymentId: execution.paymentID,
        source: 'BKASH_CALLBACK',
        rawGatewayPayload: execution.rawPayload,
      });

      await flushCloudSyncNow();
      return res.redirect(`/payment/success?orderId=${encodeURIComponent(order.id)}`);
    } catch (err: any) {
      console.error('[bKash Callback Error]', err);
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        err?.message || 'Execution failed'
      );
      await flushCloudSyncNow();
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order.id)}&reason=execute_error`
      );
    }
  });

  // Disabled local demo bKash sandbox route
  router.get('/bkash/sandbox-checkout', (_req: Request, res: Response) => {
    return res
      .status(410)
      .json({ error: 'bKash local sandbox simulator disabled. Configure official bKash credentials or use SSLCommerz.' });
  });

  // =========================================================================
  // SSLCommerz Payment Gateway Endpoints
  // =========================================================================

  // POST /api/payments/sslcommerz/init
  router.post('/sslcommerz/init', async (req: Request, res: Response) => {
    try {
      const {
        userId,
        courseId,
        promoCode,
        customerName,
        customerEmail,
        customerPhone,
      } = req.body || {};

      if (!userId || !courseId) {
        return res.status(400).json({ error: 'userId and courseId are required' });
      }

      const course = getCourseFromCatalog(String(courseId));
      if (!course) {
        return res.status(404).json({ error: 'Course not found' });
      }

      const accessCheck = await verifyCourseAccess(String(userId), course.id);
      if (
        accessCheck.reason === 'BANNED_TEMPORARY' ||
        accessCheck.reason === 'BANNED_PERMANENT'
      ) {
        return res.status(403).json({
          error: accessCheck.message,
          banned: true,
        });
      }

      const existingEnrollment = getEnrollmentByUserAndCourse(String(userId), course.id);
      if (existingEnrollment && existingEnrollment.status === 'ACTIVE') {
        const notExpired =
          !existingEnrollment.expiresAt ||
          new Date() < new Date(existingEnrollment.expiresAt);
        if (notExpired) {
          return res.status(409).json({
            error: 'আপনি ইতিমধ্যেই এই কোর্সে এনরোল করা আছেন।',
            alreadyEnrolled: true,
            courseSlug: course.slug,
          });
        }
      }

      const pricing = calculatePromoPricing(course.priceBdt, promoCode, course.id);

      if (pricing.payableAmount > 0 && !getSslCommerzConfig().isConfigured) {
        return res.status(503).json({
          error:
            'SSLCommerz গেটওয়ে এখনো কনফিগার করা হয়নি। অ্যাডমিন প্যানেলে SSLCommerz Store ID & Password সেট করুন অথবা নিচের Send Money (TrxID) ব্যবহার করুন।',
        });
      }

      const now = new Date().toISOString();
      const orderId = generateId('ord');
      const tranId = `UOPSSL${Date.now()}${Math.floor(100 + Math.random() * 900)}`;

      const order: PaymentOrder = {
        id: orderId,
        userId: String(userId),
        courseId: course.id,
        courseSlug: course.slug,
        courseTitle: course.title,
        amount: pricing.payableAmount,
        gateway: 'SSLCOMMERZ',
        status: 'PENDING',
        gatewayTransactionId: null,
        bkashPaymentId: null,
        sslTranId: tranId,
        promoCodeDiscount: pricing.discountAmount,
        metadata: {
          originalPrice: course.priceBdt,
          promoCode: pricing.valid ? pricing.code : null,
        },
        createdAt: now,
        updatedAt: now,
      };

      await runAtomicTransaction((state) => {
        state.paymentOrders.push(order);
        state.auditLogs.push({
          id: generateId('aud'),
          orderId: order.id,
          userId: order.userId,
          event: 'ORDER_CREATED',
          details: { gateway: 'SSLCOMMERZ', tranId, amount: order.amount },
          createdAt: now,
        });
      });

      if (pricing.payableAmount <= 0) {
        await fulfillEnrollment(order.id, {
          gatewayTransactionId: `FREE_${order.id}`,
          paidAmount: 0,
          currency: 'BDT',
          source: 'FREE_COUPON',
        });
        await flushCloudSyncNow();
        return res.json({
          orderId: order.id,
          tranId,
          GatewayPageURL: `/payment/success?orderId=${encodeURIComponent(order.id)}`,
          freeEnrollment: true,
        });
      }

      const origin = getAppOrigin(req);
      const student = findStudentById(String(userId));
      let session: Awaited<ReturnType<typeof initSslCommerzSession>>;
      try {
        session = await initSslCommerzSession({
          orderId: order.id,
          tranId,
          amount: pricing.payableAmount,
          courseTitle: course.title,
          courseCategory: course.category,
          customerName: String(customerName || student?.full_name || 'Student'),
          customerEmail: String(customerEmail || student?.email || 'student@uop.edu'),
          customerPhone: String(customerPhone || student?.phone || '01700000000'),
          origin,
        });
      } catch (gatewayErr: any) {
        await markOrderFailedOrCancelled(
          order.id,
          'FAILED',
          gatewayErr?.message || 'SSLCommerz session initialization failed'
        );
        await flushCloudSyncNow();
        return res.status(502).json({
          error: gatewayErr?.message || 'Failed to initialize SSLCommerz payment',
        });
      }

      await flushCloudSyncNow();

      return res.json({
        orderId: order.id,
        tranId,
        GatewayPageURL: session.GatewayPageURL,
        amount: pricing.payableAmount,
        mode: session.mode,
      });
    } catch (err: any) {
      console.error('[SSLCommerz Init Error]', err);
      return res.status(500).json({
        error: err?.message || 'Failed to initialize SSLCommerz payment',
      });
    }
  });

  // Shared validation + fulfillment helper for SSLCommerz IPN & Success callback
  async function handleSslCommerzValidation(
    payload: Record<string, any>,
    source: 'SSLCZ_IPN' | 'SSLCZ_SUCCESS'
  ) {
    if (!getSslCommerzConfig().isConfigured) {
      throw new Error('SSLCommerz gateway is not configured');
    }

    const tranId = String(payload.tran_id || payload.tranId || '');
    const valId = String(payload.val_id || payload.valId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');

    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (!order) {
      throw new Error('Matching PaymentOrder not found');
    }

    if (!valId) {
      throw new Error('Missing SSLCommerz val_id');
    }

    const validation = await validateSslCommerzPayment(valId);

    if (!validation.valid) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        `SSLCommerz validation failed: ${validation.status}`,
        validation.rawPayload
      );
      await flushCloudSyncNow();
      throw new Error(`Invalid SSLCommerz status: ${validation.status}`);
    }

    if (!validation.tranId || !order.sslTranId || validation.tranId !== order.sslTranId) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        'SSLCommerz tran_id mismatch',
        validation.rawPayload
      );
      await flushCloudSyncNow();
      throw new Error('Transaction ID mismatch');
    }

    if (validation.currency.toUpperCase() !== 'BDT') {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        `SSLCommerz currency mismatch: ${validation.currency}`,
        validation.rawPayload
      );
      await flushCloudSyncNow();
      throw new Error('Invalid payment currency');
    }

    if (Math.abs(validation.amount - order.amount) > 0.01) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        `SSLCommerz amount mismatch: expected ৳${order.amount}, got ৳${validation.amount}`,
        validation.rawPayload
      );
      await flushCloudSyncNow();
      throw new Error('Paid amount mismatch');
    }

    const fulfillment = await fulfillEnrollment(order.id, {
      gatewayTransactionId: validation.bankTranId || validation.valId,
      paidAmount: validation.amount,
      currency: validation.currency,
      sslTranId: order.sslTranId || tranId,
      source,
      rawGatewayPayload: {
        ...validation.rawPayload,
        cardType: validation.cardType,
        cardIssuer: validation.cardIssuer,
        cardBrand: validation.cardBrand,
      },
    });

    await flushCloudSyncNow();
    return fulfillment;
  }

  // POST /api/payments/sslcommerz/ipn (Instant Payment Notification webhook)
  router.post('/sslcommerz/ipn', async (req: Request, res: Response) => {
    try {
      const result = await handleSslCommerzValidation(req.body || {}, 'SSLCZ_IPN');
      return res.status(200).json({
        received: true,
        alreadyFulfilled: result.alreadyFulfilled,
        orderId: result.order.id,
        enrollmentId: result.enrollment.id,
      });
    } catch (err: any) {
      console.error('[SSLCommerz IPN Error]', err);
      return res.status(400).json({ error: err?.message || 'IPN validation failed' });
    }
  });

  // POST or GET /api/payments/sslcommerz/success
  const sslSuccessHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    try {
      const result = await handleSslCommerzValidation(payload, 'SSLCZ_SUCCESS');
      return res.redirect(
        `/payment/success?orderId=${encodeURIComponent(result.order.id)}`
      );
    } catch (err: any) {
      console.error('[SSLCommerz Success Callback Error]', err);
      return res.redirect(
        `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=validation_failed`
      );
    }
  };
  router.post('/sslcommerz/success', sslSuccessHandler);
  router.get('/sslcommerz/success', sslSuccessHandler);

  // POST or GET /api/payments/sslcommerz/fail
  const sslFailHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (order) {
      await markOrderFailedOrCancelled(
        order.id,
        'FAILED',
        String(payload.error || 'SSLCommerz payment failed'),
        payload
      );
      await flushCloudSyncNow();
    }

    return res.redirect(
      `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=failed`
    );
  };
  router.post('/sslcommerz/fail', sslFailHandler);
  router.get('/sslcommerz/fail', sslFailHandler);

  // POST or GET /api/payments/sslcommerz/cancel
  const sslCancelHandler = async (req: Request, res: Response) => {
    const payload = { ...(req.query || {}), ...(req.body || {}) };
    const tranId = String(payload.tran_id || payload.tranId || '');
    const orderIdParam = String(payload.value_a || payload.orderId || '');
    const order =
      (orderIdParam ? getOrderById(orderIdParam) : null) ||
      (tranId ? getOrderBySslTranId(tranId) : null);

    if (order) {
      await markOrderFailedOrCancelled(
        order.id,
        'CANCELLED',
        'User cancelled payment on SSLCommerz',
        payload
      );
      await flushCloudSyncNow();
    }

    return res.redirect(
      `/payment/fail?orderId=${encodeURIComponent(order?.id || '')}&reason=cancelled`
    );
  };
  router.post('/sslcommerz/cancel', sslCancelHandler);
  router.get('/sslcommerz/cancel', sslCancelHandler);

  // Disabled local demo SSLCommerz sandbox route
  router.get('/sslcommerz/sandbox-checkout', (_req: Request, res: Response) => {
    return res
      .status(410)
      .json({ error: 'SSLCommerz local sandbox simulator disabled. Configure official SSLCommerz credentials.' });
  });

  return router;
}
