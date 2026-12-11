import React, { useState, useEffect, useCallback } from 'react';
import Navbar from '../components/layout/Navbar';
import Footer from '../components/layout/Footer';
import { 
  Plus, Trash2, Edit, Save, X, Loader2, ShieldAlert, LogIn, Image as ImageIcon, 
  User, PlayCircle, Layers, Award, Search, ExternalLink, BookOpen, 
  Settings, Users, CreditCard, CheckCircle2, XCircle, Camera, GraduationCap,
  Download, FileText, File, Mail, Phone, Tag, ShieldCheck, KeyRound, Power, Percent,
  CalendarDays, Eye, Upload, Building2, Briefcase, FolderOpen, ArrowUp, ArrowDown, FileSpreadsheet,
  QrCode, MapPin, FileCheck2, Send, Database, ShoppingBag, Clock, RefreshCw, Ban, UserX, RotateCcw
} from 'lucide-react';
import { useAuth, AdminRole, getLocalMaxStudentRoll } from '../components/auth/AuthProvider';
import { useNavigate } from 'react-router-dom';
import { MOCK_LESSONS } from '../data/mockData';
import { InvoiceTemplate, StudentCardTemplate } from '../components/profile/DocumentTemplates';
import {
  downloadAsPdf,
  downloadMultiPageCardsToPdf,
  escapePdfHtml,
  exportStructuredBlocksToA4Pdf,
  formatTimerSecondsLabel,
} from '../lib/pdfUtils';
import { generateQrDataUrl } from '../lib/qrUtils';
import CourseCurriculumModal from '../components/admin/CourseCurriculumModal';
import CourseExamManagerModal from '../components/admin/CourseExamManagerModal';
import AdminQrScannerPanel from '../components/admin/AdminQrScannerPanel';
import AdminShopManager from '../components/admin/AdminShopManager';
import CourseVideoPlayer from '../components/player/CourseVideoPlayer';
import {
  AboutUsMemberItem,
  BranchContactItem,
  DEFAULT_SITE_SETTINGS,
  GalleryImageItem,
  loadCoursesSynced,
  loadMentorsSynced,
  loadSettingsSynced,
  pushServerCatalog,
  safeJsonParse,
  safeSetLocal,
  sanitizeExternalUrl,
} from '../lib/catalogSync';
import {
  COURSE_CATEGORIES,
  CourseCategoryId,
  formatCourseCategoryBadge,
  getCourseDiscountMeta,
  getCourseFolderType,
  parseCoursePriceValue,
  resolveCourseCategoryId,
} from '../lib/courseClassification';

interface Course {
  id: string;
  title: string;
  category: string;
  duration: string;
  price: string;
  originalPrice?: string;
  discountPercent?: number | null;
  courseType?: 'FREE' | 'PAID';
  color: string;
  imageUrl?: string;
  description?: string;
  accessDurationDays?: number | null;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
  isRecentAnnounced?: boolean;
  createdAt?: string;
  instructorIds?: string[];
}

interface GroupVerificationRecord {
  id: string;
  userId: string;
  courseId: string;
  courseTitle: string;
  orderId: string;
  status: string;
  enrolledAt: string;
  groupJoinCode: string | null;
  groupVerificationStatus: 'PENDING' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  groupMemberHandle: string | null;
  groupPlatformSubmitted: 'FACEBOOK' | 'TELEGRAM' | null;
  groupSubmittedAt: string | null;
  groupReviewedAt: string | null;
  groupReviewNote: string | null;
  fbGroupUrl?: string;
  telegramGroupUrl?: string;
  studentName?: string;
  studentRoll?: string;
  studentEmail?: string;
  studentPhone?: string;
  amountPaidBdt?: number;
  gateway?: string;
  transactionId?: string;
  enrolledByAdminEmail?: string;
}

interface MentorDemoClass {
  id: string;
  title: string;
  subject: string;
  videoUrl: string;
  videoSource?: 'url' | 'upload';
  duration?: string;
  description?: string;
}

interface Mentor {
  id: string;
  name: string;
  role: string;
  bio: string;
  imageUrl?: string;
  specialties: string[];
  affiliation?: string;
  classes?: MentorDemoClass[];
}

interface MentorApplication {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  affiliation: string;
  specialties: string[];
  experience: string;
  bio: string;
  imageUrl?: string;
  classes?: MentorDemoClass[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  reviewedAt?: string;
}

interface PaymentRequest {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  courseId: string;
  courseTitle: string;
  price: string;
  method: string;
  transactionId: string;
  senderNumber: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  date: string;
}

interface CouponRule {
  id: string;
  code: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  maxDiscountBdt: number | null;
  appliesTo?: 'ALL' | 'COURSES' | 'BOOKS';
  label: string;
  courseIds?: string[];
  bookIds?: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RoutineRecord {
  id: string;
  title: string;
  category: 'CLASS_ROUTINE' | 'EXAM_ROUTINE' | 'GENERAL';
  courseId?: string;
  courseTitle?: string;
  description?: string;
  fileUrl: string;
  fileType: 'image' | 'pdf';
  fileName: string;
  createdAt: string;
}

export default function AdminDashboard() {
  const { user, isAdmin, adminRole, adminToken, setAdminAuthenticated, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const isQrOnlyAdmin = isAdmin && adminRole === 'QR_SCANNER';

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'courses' | 'exams' | 'mentors' | 'routines' | 'payments' | 'shop' | 'coupons' | 'students' | 'qr_scanner' | 'settings'>('courses');
  
  // Data States
  const [courses, setCourses] = useState<Course[]>([]);
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorApplications, setMentorApplications] = useState<MentorApplication[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  
  // UI States
  const [isAdding, setIsAdding] = useState(false);
  const [editingItem, setEditingItem] = useState<any>(null);

  // Settings State
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);

  // Coupon Manager State
  const [couponsEnabled, setCouponsEnabled] = useState(true);
  const [couponsList, setCouponsList] = useState<CouponRule[]>([]);
  const [loadingCoupons, setLoadingCoupons] = useState(false);
  const [togglingGlobalCoupons, setTogglingGlobalCoupons] = useState(false);
  const [savingCoupon, setSavingCoupon] = useState(false);
  const [togglingCouponId, setTogglingCouponId] = useState<string | null>(null);
  const [confirmDeleteCouponId, setConfirmDeleteCouponId] = useState<string | null>(null);
  const [deletingCouponId, setDeletingCouponId] = useState<string | null>(null);
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [editingCouponValue, setEditingCouponValue] = useState<string>('');
  const [couponForm, setCouponForm] = useState({
    code: '',
    discountType: 'PERCENT' as 'PERCENT' | 'FIXED',
    discountValue: '20',
    maxDiscountBdt: '',
    appliesTo: 'ALL' as 'ALL' | 'COURSES' | 'BOOKS',
    label: '',
    courseIds: [] as string[],
  });

  // Admin Login & Email / Phone 2FA Security State
  const [securityForm, setSecurityForm] = useState({
    adminUsername: '',
    adminEmail: '',
    adminPhone: '',
    emailVerificationEnabled: true,
    phoneVerificationEnabled: false,
    defaultOtpChannel: 'email' as 'email' | 'phone',
    smtpConfigured: false,
    smsConfigured: false,
    currentPassword: '',
    newPassword: '',
  });
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [securityError, setSecurityError] = useState<string | null>(null);
  const [otpSenderForm, setOtpSenderForm] = useState({
    senderEmail: '',
    senderName: 'Unknown Of Physics',
    senderPhone: '',
    emailProvider: 'SMTP' as 'SMTP' | 'APPS_SCRIPT' | 'BREVO_API' | 'RESEND_API',
    emailWebhookUrl: '',
    smtpHost: '',
    smtpPort: '587',
    smtpUser: '',
    smtpPass: '',
    hasSmtpPass: false,
    smtpConfigured: false,
    smtpSource: 'NONE' as 'NONE' | 'ADMIN_PANEL' | 'ENV',
    deliverabilityWarning: '' as string | null,
    smsProvider: 'WEBHOOK' as 'WEBHOOK' | 'BULKSMSBD' | 'GREENWEB' | 'TWILIO' | 'TEXTBEE',
    smsWebhookUrl: '',
    smsApiKey: '',
    hasSmsApiKey: false,
    smsSenderId: '',
    smsAccountSid: '',
    smsConfigured: false,
    smsSource: 'NONE' as 'NONE' | 'ADMIN_PANEL' | 'ENV',
  });
  const [savingOtpSender, setSavingOtpSender] = useState(false);
  const [otpSenderError, setOtpSenderError] = useState<string | null>(null);
  const [testOtpChannel, setTestOtpChannel] = useState<'email' | 'phone'>('email');
  const [testOtpTarget, setTestOtpTarget] = useState('');
  const [testingOtp, setTestingOtp] = useState(false);
  const [testOtpResult, setTestOtpResult] = useState<{
    ok: boolean;
    message: string;
    fromTarget?: string;
    previewCode?: string | null;
    errorDetail?: string | null;
  } | null>(null);
  const [cloudStorageStatus, setCloudStorageStatus] = useState<{
    configured: boolean;
    hydrated: boolean;
    providerLabel: string;
    lastSyncError: string | null;
  }>({
    configured: false,
    hydrated: false,
    providerLabel: 'Local Disk Storage',
    lastSyncError: null,
  });
  const [adminAccessControl, setAdminAccessControl] = useState<{
    primaryEmail: string;
    approvedEmails: string[];
    adminRoles: Record<string, AdminRole>;
    blockedEmails: string[];
    accessRequests: Array<{
      email: string;
      attemptedUsername: string;
      ip: string;
      reason: string;
      status: 'BLOCKED' | 'APPROVED';
      attempts: number;
      firstAttemptAt: string;
      lastAttemptAt: string;
    }>;
  }>({
    primaryEmail: '',
    approvedEmails: [],
    adminRoles: {},
    blockedEmails: [],
    accessRequests: [],
  });
  const [newApprovedEmail, setNewApprovedEmail] = useState('');
  const [newApprovedRole, setNewApprovedRole] = useState<AdminRole>('FULL_ADMIN');
  const [accessBusyEmail, setAccessBusyEmail] = useState<string | null>(null);

  // Routine Upload & Management State
  const [routinesList, setRoutinesList] = useState<RoutineRecord[]>([]);
  const [loadingRoutines, setLoadingRoutines] = useState(false);
  const [uploadingRoutineFile, setUploadingRoutineFile] = useState(false);
  const [savingRoutine, setSavingRoutine] = useState(false);
  const [confirmDeleteRoutineId, setConfirmDeleteRoutineId] = useState<string | null>(null);
  const [deletingRoutineId, setDeletingRoutineId] = useState<string | null>(null);
  const [routineForm, setRoutineForm] = useState({
    title: '',
    category: 'CLASS_ROUTINE' as 'CLASS_ROUTINE' | 'EXAM_ROUTINE' | 'GENERAL',
    courseId: '',
    description: '',
    fileUrl: '',
    fileType: 'image' as 'image' | 'pdf',
    fileName: '',
  });

  const [students, setStudents] = useState<any[]>([]);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [globalEnrollments, setGlobalEnrollments] = useState<any[]>([]);
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);
  const [studentExamResults, setStudentExamResults] = useState<Record<string, any[]>>({});
  const [loadingStudentResultsId, setLoadingStudentResultsId] = useState<string | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [savingStudentEdit, setSavingStudentEdit] = useState(false);
  const [studentEditForm, setStudentEditForm] = useState({
    full_name: '',
    fatherName: '',
    motherName: '',
    parentPhone: '',
    mobile: '',
    institute: '',
    gender: '',
    bloodGroup: '',
    studentClass: '',
    address: '',
    email: '',
  });
  const [downloadingStudentQrUrl, setDownloadingStudentQrUrl] = useState<string>('');
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [showCreateStudentForm, setShowCreateStudentForm] = useState(false);
  const [creatingStudent, setCreatingStudent] = useState(false);
  const [createStudentForm, setCreateStudentForm] = useState({
    fullName: '',
    phone: '',
    studentClass: '',
    institute: '',
    fatherName: '',
    motherName: '',
    parentPhone: '',
    email: '',
    address: '',
  });
  const [manualEnrollCourseId, setManualEnrollCourseId] = useState('');
  const [manualEnrollPaidAmount, setManualEnrollPaidAmount] = useState('');
  const [manualEnrollReceipt, setManualEnrollReceipt] = useState('');
  const [manualEnrollingUserId, setManualEnrollingUserId] = useState<string | null>(null);
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('');
  const [settingAdminStudentPassId, setSettingAdminStudentPassId] = useState<string | null>(null);
  const [moderationCourseId, setModerationCourseId] = useState('');
  const [moderationActionType, setModerationActionType] = useState<
    'TEMP_BAN' | 'PERM_BAN' | 'EXPEL_NO_REFUND'
  >('TEMP_BAN');
  const [moderationBanDays, setModerationBanDays] = useState('7');
  const [moderationReason, setModerationReason] = useState('');
  const [moderationAlsoPermBan, setModerationAlsoPermBan] = useState(false);
  const [moderatingStudentKey, setModeratingStudentKey] = useState<string | null>(null);
  const [curriculumCourse, setCurriculumCourse] = useState<Course | null>(null);
  const [examCourse, setExamCourse] = useState<Course | null>(null);
  const [lessonCounts, setLessonCounts] = useState<Record<string, number>>({});
  const [serverOrders, setServerOrders] = useState<any[]>([]);
  const [groupVerifications, setGroupVerifications] = useState<GroupVerificationRecord[]>([]);
  const [groupFilter, setGroupFilter] = useState<'ALL' | 'SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [processingGroupId, setProcessingGroupId] = useState<string | null>(null);
  const [uploadingGalleryImages, setUploadingGalleryImages] = useState(false);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [galleryCaptionInput, setGalleryCaptionInput] = useState('');
  const [pendingShopOrdersCount, setPendingShopOrdersCount] = useState(0);
  const [confirmRefundOrderId, setConfirmRefundOrderId] = useState<string | null>(null);
  const [refundingOrderId, setRefundingOrderId] = useState<string | null>(null);
  const [reviewingManualOrderId, setReviewingManualOrderId] = useState<string | null>(null);
  const [gatewayConfigSummary, setGatewayConfigSummary] = useState<{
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
    manualChannels: { BKASH: string; NAGAD: string; ROCKET: string };
    manualConfigured: boolean;
  } | null>(null);
  const [gatewayForm, setGatewayForm] = useState({
    sslStoreId: '',
    sslStorePasswd: '',
    sslIsSandbox: true,
    bkashAppKey: '',
    bkashAppSecret: '',
    bkashUsername: '',
    bkashPassword: '',
    bkashIsSandbox: true,
  });
  const [savingGatewayConfig, setSavingGatewayConfig] = useState(false);
  const [testingGateway, setTestingGateway] = useState<'SSLCOMMERZ' | 'BKASH' | null>(null);
  const [gatewayTestResult, setGatewayTestResult] = useState<{
    gateway: string;
    ok: boolean;
    message: string;
  } | null>(null);
  const [confirmDeleteCourseId, setConfirmDeleteCourseId] = useState<string | null>(null);
  const [confirmDeleteStudentId, setConfirmDeleteStudentId] = useState<string | null>(null);
  const [deletingStudentId, setDeletingStudentId] = useState<string | null>(null);
  const [confirmWipeStudents, setConfirmWipeStudents] = useState(false);
  const [wipingStudents, setWipingStudents] = useState(false);
  const [confirmDeleteMentorId, setConfirmDeleteMentorId] = useState<string | null>(null);
  const [confirmDeleteAppId, setConfirmDeleteAppId] = useState<string | null>(null);
  const [processingAppId, setProcessingAppId] = useState<string | null>(null);
  const [selectedMentorApp, setSelectedMentorApp] = useState<MentorApplication | null>(null);
  const [previewMentorClass, setPreviewMentorClass] = useState<{
    mentorName: string;
    cls: MentorDemoClass;
  } | null>(null);
  const [adminToast, setAdminToast] = useState<string | null>(null);
  const [adminCourseFolderFilter, setAdminCourseFolderFilter] = useState<'ALL' | 'FREE' | 'PAID'>('ALL');
  const [adminCourseCategoryFilter, setAdminCourseCategoryFilter] = useState<'ALL' | CourseCategoryId>('ALL');
  const [uploadingCategoryLogoId, setUploadingCategoryLogoId] = useState<CourseCategoryId | null>(null);
  const [showCategoryLogoModal, setShowCategoryLogoModal] = useState(false);
  const [adminExamsList, setAdminExamsList] = useState<
    Array<{
      id: string;
      courseId: string;
      title: string;
      mode: 'LIVE' | 'PRACTICE' | 'OFFLINE';
      durationMinutes: number;
      startAt: string | null;
      endAt: string | null;
      resultPublishAt: string | null;
      meritPublished: boolean;
      offlinePublished?: boolean;
      windowStatus: string;
      totalMarks: number;
      questionCount: number;
      submissionCount: number;
    }>
  >([]);
  const [loadingAdminExams, setLoadingAdminExams] = useState(false);
  const [exportingMeritExamId, setExportingMeritExamId] = useState<string | null>(null);
  const [adminExamCourseFilter, setAdminExamCourseFilter] = useState<string>('ALL');
  const [adminExamModeFilter, setAdminExamModeFilter] = useState<'ALL' | 'LIVE' | 'OFFLINE' | 'PRACTICE'>('ALL');
  const [examModalInitialMode, setExamModalInitialMode] = useState<'LIVE' | 'PRACTICE' | 'OFFLINE'>('LIVE');
  const [examModalOfflineTargetId, setExamModalOfflineTargetId] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setAdminToast(message);
    setTimeout(() => {
      setAdminToast((prev) => (prev === message ? null : prev));
    }, 4500);
  }, []);

  const refreshLessonCounts = useCallback(async () => {
    const counts: Record<string, number> = {};
    try {
      const raw = localStorage.getItem('restored_lessons');
      const storedLessons = raw ? JSON.parse(raw) : MOCK_LESSONS;
      if (Array.isArray(storedLessons)) {
        for (const l of storedLessons) {
          counts[l.course_id] = (counts[l.course_id] || 0) + 1;
        }
      }
    } catch {
      // ignore invalid localStorage
    }

    try {
      const res = await fetch('/api/courses/curriculum-counts');
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.counts === 'object' && data.counts) {
          for (const [cid, count] of Object.entries(data.counts)) {
            if (typeof count === 'number') {
              counts[cid] = count;
            }
          }
        }
      }
    } catch {
      // keep local counts if server unreachable
    }
    setLessonCounts(counts);
  }, []);

  const getAdminHeaders = useCallback(
    (withJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (withJson) headers['Content-Type'] = 'application/json';
      if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
      return headers;
    },
    [adminToken]
  );

  const refreshServerOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/orders', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setServerOrders(Array.isArray(data.orders) ? data.orders : []);
      }
    } catch {
      // ignore
    }
  }, [getAdminHeaders]);

  const refreshGatewayConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/admin/gateway-config', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        if (data.config) {
          setGatewayConfigSummary(data.config);
          setGatewayForm((prev) => ({
            ...prev,
            sslIsSandbox: Boolean(data.config.sslIsSandbox),
            bkashIsSandbox: Boolean(data.config.bkashIsSandbox),
          }));
        }
      }
    } catch {
      // ignore
    }
  }, [getAdminHeaders]);

  const refreshGroupVerifications = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/admin/group-verifications', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.verifications)
          ? data.verifications
          : Array.isArray(data.items)
            ? data.items
            : [];
        setGroupVerifications(list);
      }
    } catch {
      // ignore
    }
  }, [getAdminHeaders]);

  const refreshServerEnrollments = useCallback(async () => {
    const localGlobal = safeJsonParse<any[]>(localStorage.getItem('global_enrollments'), []);
    try {
      const res = await fetch('/api/payments/admin/enrollments', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        const serverList = Array.isArray(data.enrollments) ? data.enrollments : [];
        const mappedServer = serverList.map((e: any) => ({
          id: e.id,
          enrollment_id: e.id,
          user_id: e.userId,
          course_id: e.courseId,
          course_title: e.courseTitle || 'Course',
          course_name: e.courseTitle || 'Course',
          price: e.amountPaidBdt ?? 0,
          gateway: e.gateway || 'AUTO',
          transaction_id: e.transactionId || e.orderId || e.id,
          enrolledByAdminEmail: e.enrolledByAdminEmail || '',
          status: e.status || 'ACTIVE',
          banType: e.banType || null,
          bannedAt: e.bannedAt || null,
          bannedUntil: e.bannedUntil || null,
          banReason: e.banReason || null,
          bannedByAdminEmail: e.bannedByAdminEmail || null,
          expelledNoRefund: Boolean(e.expelledNoRefund),
          revocationReason: e.revocationReason || null,
          enrolled_at: e.enrolledAt,
          groupJoinCode: e.groupJoinCode || '',
          groupVerificationStatus: e.groupVerificationStatus || 'PENDING',
          fbGroupUrl: e.fbGroupUrl || '',
          telegramGroupUrl: e.telegramGroupUrl || '',
        }));
        const seenKeys = new Set(
          mappedServer.map((item: any) => `${item.user_id}::${item.course_id}`)
        );
        const merged = [
          ...mappedServer.map((m: any) => ({ ...m, fromServer: true })),
          ...(Array.isArray(localGlobal)
            ? localGlobal.filter(
                (l: any) =>
                  !l?.fromServer &&
                  l?.status !== 'BANNED' &&
                  !String(l?.id || '').startsWith('ban_') &&
                  !seenKeys.has(`${l?.user_id}::${l?.course_id}`)
              )
            : []),
        ];
        setGlobalEnrollments(merged);
        saveData('global_enrollments', merged);
        return;
      }
    } catch {
      // fallback to localGlobal
    }
    setGlobalEnrollments(Array.isArray(localGlobal) ? localGlobal : []);
  }, [getAdminHeaders]);

  const refreshMentorApplications = useCallback(async () => {
    try {
      const res = await fetch('/api/mentors/applications', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setMentorApplications(Array.isArray(data.applications) ? data.applications : []);
      }
    } catch {
      // ignore
    }
  }, [getAdminHeaders]);

  const refreshCoupons = useCallback(async () => {
    setLoadingCoupons(true);
    try {
      const res = await fetch('/api/payments/coupons', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setCouponsEnabled(Boolean(data.couponsEnabled));
        setCouponsList(Array.isArray(data.coupons) ? data.coupons : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingCoupons(false);
    }
  }, [getAdminHeaders]);

  const refreshAdminSecurity = useCallback(async () => {
    try {
      const [sessionRes, accessRes, senderRes] = await Promise.all([
        fetch('/api/admin/auth/session', {
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/admin/auth/access-control', {
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/admin/auth/otp-sender', {
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);

      if (sessionRes.ok) {
        const data = await sessionRes.json();
        if (data.admin) {
          setSecurityForm((prev) => ({
            ...prev,
            adminUsername: data.admin.username || prev.adminUsername,
            adminEmail: data.admin.email || prev.adminEmail,
            adminPhone: data.admin.adminPhone ?? prev.adminPhone,
            emailVerificationEnabled:
              typeof data.admin.emailVerificationEnabled === 'boolean'
                ? data.admin.emailVerificationEnabled
                : prev.emailVerificationEnabled,
            phoneVerificationEnabled:
              typeof data.admin.phoneVerificationEnabled === 'boolean'
                ? data.admin.phoneVerificationEnabled
                : prev.phoneVerificationEnabled,
            defaultOtpChannel:
              data.admin.defaultOtpChannel === 'phone' ? 'phone' : 'email',
            smtpConfigured: Boolean(data.admin.smtpConfigured),
            smsConfigured: Boolean(data.admin.smsConfigured),
          }));
        }
      }

      if (accessRes.ok) {
        const accessData = await accessRes.json();
        setAdminAccessControl({
          primaryEmail: accessData.primaryEmail || '',
          approvedEmails: Array.isArray(accessData.approvedEmails) ? accessData.approvedEmails : [],
          adminRoles:
            accessData.adminRoles && typeof accessData.adminRoles === 'object'
              ? accessData.adminRoles
              : {},
          blockedEmails: Array.isArray(accessData.blockedEmails) ? accessData.blockedEmails : [],
          accessRequests: Array.isArray(accessData.accessRequests) ? accessData.accessRequests : [],
        });
      }

      if (senderRes.ok) {
        const senderData = await senderRes.json();
        if (senderData.sender) {
          setOtpSenderForm((prev) => ({
            ...prev,
            senderEmail: senderData.sender.senderEmail || '',
            senderName: senderData.sender.senderName || 'Unknown Of Physics',
            senderPhone: senderData.sender.senderPhone || '',
            emailProvider: senderData.sender.emailProvider || 'SMTP',
            emailWebhookUrl: senderData.sender.emailWebhookUrl || '',
            smtpHost: senderData.sender.smtpHost || '',
            smtpPort: String(senderData.sender.smtpPort || 587),
            smtpUser: senderData.sender.smtpUser || '',
            smtpPass: '',
            hasSmtpPass: Boolean(senderData.sender.hasSmtpPass),
            smtpConfigured: Boolean(senderData.sender.smtpConfigured),
            smtpSource: senderData.sender.smtpSource || 'NONE',
            deliverabilityWarning: senderData.sender.deliverabilityWarning || null,
            smsProvider: senderData.sender.smsProvider || 'WEBHOOK',
            smsWebhookUrl: senderData.sender.smsWebhookUrl || '',
            smsApiKey: '',
            hasSmsApiKey: Boolean(senderData.sender.hasSmsApiKey),
            smsSenderId: senderData.sender.smsSenderId || '',
            smsAccountSid: senderData.sender.smsAccountSid || '',
            smsConfigured: Boolean(senderData.sender.smsConfigured),
            smsSource: senderData.sender.smsSource || 'NONE',
          }));
        }
        if (senderData.cloudStorage) {
          setCloudStorageStatus({
            configured: Boolean(senderData.cloudStorage.configured),
            hydrated: Boolean(senderData.cloudStorage.hydrated),
            providerLabel: senderData.cloudStorage.providerLabel || 'Supabase Cloud',
            lastSyncError: senderData.cloudStorage.lastSyncError || null,
          });
        }
      }
    } catch {
      // ignore
    }
  }, [getAdminHeaders]);

  const refreshRoutines = useCallback(async () => {
    setLoadingRoutines(true);
    try {
      const res = await fetch('/api/routines', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setRoutinesList(Array.isArray(data.routines) ? data.routines : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingRoutines(false);
    }
  }, []);

  const refreshAdminExams = useCallback(async () => {
    setLoadingAdminExams(true);
    try {
      const res = await fetch('/api/courses/admin/all-exams', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setAdminExamsList(Array.isArray(data.exams) ? data.exams : []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingAdminExams(false);
    }
  }, [getAdminHeaders]);

  const refreshServerStudents = useCallback(async () => {
    const localUsers = safeJsonParse<any[]>(localStorage.getItem('restored_users'), []);
    const activeStudent = safeJsonParse<any | null>(localStorage.getItem('restored_user'), null);
    const combinedLocal: any[] = [...(Array.isArray(localUsers) ? localUsers : [])];
    if (activeStudent?.id && !combinedLocal.some((u) => u?.id === activeStudent.id)) {
      combinedLocal.push(activeStudent);
    }

    try {
      const res = await fetch('/api/student/auth/admin/students', {
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        let serverList: any[] = Array.isArray(data.students) ? data.students : [];

        // Sync any verified legacy/localStorage students missing from the server DB so QR & Roll verification always works
        const serverIds = new Set(serverList.map((u: any) => String(u?.id || '').trim()).filter(Boolean));
        const serverRolls = new Set(
          serverList
            .map((u: any) => String(u?.user_metadata?.studentId || '').trim().toUpperCase())
            .filter(Boolean)
        );
        const missingLocal = combinedLocal.filter((u) => {
          const uid = String(u?.id || '').trim();
          const roll = String(u?.user_metadata?.studentId || '').trim().toUpperCase();
          if (!uid || !roll) return false;
          if (u?.user_metadata?.isVerified === false) return false;
          return !serverIds.has(uid) && !serverRolls.has(roll);
        });

        if (missingLocal.length > 0) {
          try {
            const syncRes = await fetch('/api/student/auth/admin/sync-legacy', {
              method: 'POST',
              headers: getAdminHeaders(true),
              credentials: 'same-origin',
              body: JSON.stringify({ students: missingLocal }),
            });
            if (syncRes.ok) {
              const syncData = await syncRes.json();
              if (Array.isArray(syncData.students) && syncData.students.length > 0) {
                serverList = syncData.students;
              }
            }
          } catch {
            // keep existing serverList
          }
        }

        const byId = new Map<string, any>();
        combinedLocal.forEach((u) => {
          if (u?.id) byId.set(u.id, u);
        });
        serverList.forEach((u: any) => {
          if (u?.id) byId.set(u.id, u);
        });
        const merged = Array.from(byId.values());
        setStudents(merged);
        saveData('restored_users', merged);
        return;
      }
    } catch {
      // fallback to localUsers
    }
    setStudents(combinedLocal);
  }, [getAdminHeaders]);

  useEffect(() => {
    if (isQrOnlyAdmin) {
      setActiveTab('qr_scanner');
    }
  }, [isQrOnlyAdmin]);

  useEffect(() => {
    if (!authLoading && (!user || !isAdmin)) return;
    let active = true;

    const loadData = async () => {
      if (isQrOnlyAdmin) {
        const syncedSettings = await loadSettingsSynced();
        if (!active) return;
        setSiteSettings(syncedSettings);
        setLoading(false);
        return;
      }

      const [syncedCourses, syncedMentors, syncedSettings] = await Promise.all([
        loadCoursesSynced(),
        loadMentorsSynced(),
        loadSettingsSynced(),
      ]);
      if (!active) return;

      setCourses(syncedCourses);
      setMentors(syncedMentors);
      setSiteSettings(syncedSettings);
      setPaymentRequests(safeJsonParse(localStorage.getItem('pending_payments_local'), []));
      setGlobalEnrollments(safeJsonParse(localStorage.getItem('global_enrollments'), []));
      refreshServerStudents();
      refreshLessonCounts();
      refreshServerOrders();
      refreshServerEnrollments();
      refreshGatewayConfig();
      refreshGroupVerifications();
      refreshMentorApplications();
      refreshCoupons();
      refreshAdminSecurity();
      refreshRoutines();
      refreshAdminExams();
      setLoading(false);
    };

    loadData();
    return () => {
      active = false;
    };
  }, [
    user,
    isAdmin,
    isQrOnlyAdmin,
    authLoading,
    refreshServerStudents,
    refreshLessonCounts,
    refreshServerOrders,
    refreshServerEnrollments,
    refreshGatewayConfig,
    refreshGroupVerifications,
    refreshMentorApplications,
    refreshCoupons,
    refreshAdminSecurity,
    refreshRoutines,
    refreshAdminExams,
  ]);

  const saveData = (key: string, data: any) => {
    safeSetLocal(key, data);
  };

  // --- Handlers (Direct Auto-Fit Image Upload — Zero Cropping Required) ---
  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });

  const handleDirectImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetType:
      | 'ENTITY'
      | 'FOUNDER'
      | 'DEVELOPER'
      | 'LOGO'
      | 'ID_CARD_BACK_LOGO'
      | 'FREE_FOLDER_LOGO'
      | 'PAID_FOLDER_LOGO' = 'ENTITY'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    let resolvedUrl = '';
    try {
      const res = await fetch('/api/courses/upload-gallery-image', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(false),
          'Content-Type': file.type || 'image/jpeg',
          'x-file-name': encodeURIComponent(file.name),
        },
        credentials: 'same-origin',
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.imageUrl || data.url)) {
        resolvedUrl = data.imageUrl || data.url;
      }
    } catch {
      // Fallback cleanly to data URL if direct server upload fails
    }

    if (!resolvedUrl) {
      resolvedUrl = await readFileAsDataUrl(file).catch(() => '');
    }
    if (!resolvedUrl) {
      showToast('ছবি পড়া বা আপলোড করা যায়নি।');
      return;
    }

    if (targetType === 'FOUNDER') {
      setSiteSettings((prev) => ({ ...prev, ownerImage: resolvedUrl }));
      showToast('Founder Photo অটো-ফিট সেট হয়েছে (Save Settings চাপুন)।');
    } else if (targetType === 'DEVELOPER') {
      setSiteSettings((prev) => ({ ...prev, developerImage: resolvedUrl }));
      showToast('Developer Photo অটো-ফিট সেট হয়েছে (Save Settings চাপুন)।');
    } else if (targetType === 'LOGO') {
      setSiteSettings((prev) => ({ ...prev, logoUrl: resolvedUrl }));
      showToast('Website Logo অটো-ফিট সেট হয়েছে (Save Settings চাপুন)।');
    } else if (targetType === 'ID_CARD_BACK_LOGO') {
      setSiteSettings((prev) => ({ ...prev, idCardBackLogoUrl: resolvedUrl }));
      showToast('ID Card Back Logo অটো-ফিট সেট হয়েছে (Save Settings চাপুন)।');
    } else if (targetType === 'FREE_FOLDER_LOGO') {
      setSiteSettings((prev) => {
        const nextSettings = { ...prev, freeFolderLogoUrl: resolvedUrl };
        saveData('restored_settings', nextSettings);
        pushServerCatalog({ settings: nextSettings });
        window.dispatchEvent(new Event('uop-settings-updated'));
        return nextSettings;
      });
      showToast('FREE COURSE Logo অটো-ফিট সেট ও সংরক্ষিত হয়েছে!');
    } else if (targetType === 'PAID_FOLDER_LOGO') {
      setSiteSettings((prev) => {
        const nextSettings = { ...prev, paidFolderLogoUrl: resolvedUrl };
        saveData('restored_settings', nextSettings);
        pushServerCatalog({ settings: nextSettings });
        window.dispatchEvent(new Event('uop-settings-updated'));
        return nextSettings;
      });
      showToast('PAID COURSE Logo অটো-ফিট সেট ও সংরক্ষিত হয়েছে!');
    } else if (editingItem) {
      setEditingItem((prev: any) => (prev ? { ...prev, imageUrl: resolvedUrl } : prev));
      showToast('ছবি অটো-ফিট হয়ে সেট হয়েছে!');
    }
  };

  const handleAboutUsMemberImageUpload = async (
    idx: number,
    file: File | undefined
  ) => {
    if (!file) return;
    let resolvedUrl = '';
    try {
      const res = await fetch('/api/courses/upload-gallery-image', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(false),
          'Content-Type': file.type || 'image/jpeg',
          'x-file-name': encodeURIComponent(file.name),
        },
        credentials: 'same-origin',
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && (data.imageUrl || data.url)) {
        resolvedUrl = data.imageUrl || data.url;
      }
    } catch {
      // Fallback cleanly to data URL
    }

    if (!resolvedUrl) {
      resolvedUrl = await readFileAsDataUrl(file).catch(() => '');
    }
    if (!resolvedUrl) {
      showToast('সদস্যের ছবি আপলোড করা যায়নি।');
      return;
    }

    setSiteSettings((prev) => {
      const list: AboutUsMemberItem[] = Array.isArray(prev.aboutUsMembers)
        ? [...prev.aboutUsMembers]
        : [];
      if (!list[idx]) return prev;
      list[idx] = { ...list[idx], imageUrl: resolvedUrl };
      return { ...prev, aboutUsMembers: list };
    });
    showToast('ABOUT US সদস্যের ছবি সেট হয়েছে (Save Configurations চাপুন)।');
  };

  const handleCategoryLogoFileUpload = async (
    catId: CourseCategoryId,
    file: File | undefined
  ) => {
    if (!file) return;
    setUploadingCategoryLogoId(catId);
    try {
      let finalLogoUrl = '';
      try {
        const res = await fetch('/api/courses/upload-gallery-image', {
          method: 'POST',
          headers: {
            ...getAdminHeaders(false),
            'Content-Type': file.type || 'image/png',
            'x-file-name': encodeURIComponent(file.name),
          },
          credentials: 'same-origin',
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && (data.imageUrl || data.url)) {
          finalLogoUrl = data.imageUrl || data.url;
        }
      } catch {
        // Fallback below
      }

      if (!finalLogoUrl) {
        finalLogoUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('File read failed'));
          reader.readAsDataURL(file);
        });
      }

      if (!finalLogoUrl) {
        showToast('লোগো আপলোড করা যায়নি।');
        return;
      }

      const nextLogos = {
        ...(siteSettings.categoryLogos || {}),
        [catId]: finalLogoUrl,
      };
      const nextSettings = {
        ...siteSettings,
        categoryLogos: nextLogos,
      };
      setSiteSettings(nextSettings);
      saveData('restored_settings', nextSettings);
      pushServerCatalog({ settings: nextSettings });
      window.dispatchEvent(new Event('uop-settings-updated'));
      const catMeta = COURSE_CATEGORIES.find((c) => c.id === catId);
      showToast(`${catMeta?.enLabel || 'Category'} (${catMeta?.bnLabel || ''}) লোগো সম্পূর্ণ সাইজে আপডেট হয়েছে!`);
    } catch {
      showToast('লোগো আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      setUploadingCategoryLogoId(null);
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = parseCoursePriceValue(editingItem.price);
    const resolvedFolderType: 'FREE' | 'PAID' =
      editingItem.courseType === 'FREE' || numericPrice === 0 ? 'FREE' : 'PAID';
    const normalizedPrice =
      resolvedFolderType === 'FREE'
        ? '0'
        : String(editingItem.price || '').trim() || '500';
    const finalCurrNum = parseCoursePriceValue(normalizedPrice);
    const origNum = parseCoursePriceValue(editingItem.originalPrice);
    const hasValidOriginal =
      resolvedFolderType === 'PAID' && origNum > finalCurrNum && finalCurrNum > 0;
    const computedDiscountPct = hasValidOriginal
      ? Math.round(((origNum - finalCurrNum) / origNum) * 100)
      : null;

    const normalizedCourse: Course = {
      ...editingItem,
      category: String(editingItem.category || '').trim() || 'SCIENCE',
      price: normalizedPrice,
      originalPrice: hasValidOriginal ? String(origNum) : '',
      discountPercent: computedDiscountPct,
      courseType: resolvedFolderType,
      accessDurationDays:
        editingItem.accessDurationDays && Number(editingItem.accessDurationDays) > 0
          ? Number(editingItem.accessDurationDays)
          : null,
      fbGroupUrl: sanitizeExternalUrl(editingItem.fbGroupUrl) || '',
      telegramGroupUrl: sanitizeExternalUrl(editingItem.telegramGroupUrl) || '',
      isRecentAnnounced: editingItem.isRecentAnnounced !== false,
      createdAt: editingItem.createdAt || new Date().toISOString(),
      instructorIds: Array.isArray(editingItem.instructorIds)
        ? Array.from(
            new Set(
              editingItem.instructorIds
                .map((id: any) => String(id || '').trim())
                .filter(Boolean)
            )
          )
        : [],
    };
    let updated: Course[];
    if (normalizedCourse.id) {
      updated = courses.map((c) => (c.id === normalizedCourse.id ? normalizedCourse : c));
    } else {
      updated = [{ ...normalizedCourse, id: `ct-${Date.now()}` }, ...courses];
    }
    setCourses(updated);
    saveData('restored_courses', updated);
    await pushServerCatalog({ courses: updated });
    window.dispatchEvent(new Event('uop-courses-updated'));
    setEditingItem(null);
    showToast('কোর্স ও গ্রুপ লিংক সফলভাবে সংরক্ষিত হয়েছে।');
  };

  const handleReviewGroupVerification = async (
    enrollmentId: string,
    action: 'APPROVE' | 'REJECT',
    note?: string
  ) => {
    setProcessingGroupId(enrollmentId);
    try {
      const res = await fetch(
        `/api/payments/admin/group-verifications/${encodeURIComponent(enrollmentId)}`,
        {
          method: 'PATCH',
          headers: getAdminHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({ action, note }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'ভেরিফিকেশন আপডেট করা যায়নি।');
        return;
      }
      await refreshGroupVerifications();
      showToast(
        action === 'APPROVE'
          ? 'শিক্ষার্থীর গ্রুপ OTP ভেরিফিকেশন অনুমোদিত হয়েছে!'
          : 'গ্রুপ রিকোয়েস্ট বাতিল করা হয়েছে।'
      );
    } finally {
      setProcessingGroupId(null);
    }
  };

  const persistGalleryImages = (nextImages: GalleryImageItem[]) => {
    const nextSettings = { ...siteSettings, galleryImages: nextImages };
    setSiteSettings(nextSettings);
    saveData('restored_settings', nextSettings);
    pushServerCatalog({ settings: nextSettings });
    window.dispatchEvent(new Event('uop-settings-updated'));
  };

  const handleGalleryFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadingGalleryImages(true);
    try {
      const uploadedItems: GalleryImageItem[] = [];
      for (const file of Array.from(files)) {
        const res = await fetch('/api/courses/upload-gallery-image', {
          method: 'POST',
          headers: {
            ...getAdminHeaders(false),
            'Content-Type': file.type || 'image/jpeg',
            'x-file-name': encodeURIComponent(file.name),
          },
          credentials: 'same-origin',
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        const uploadedUrl = data.imageUrl || data.url;
        if (res.ok && uploadedUrl) {
          uploadedItems.push({
            id: `gal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            url: uploadedUrl,
            caption: galleryCaptionInput.trim() || '',
            createdAt: new Date().toISOString(),
          });
        }
      }
      if (uploadedItems.length > 0) {
        const current = Array.isArray(siteSettings.galleryImages)
          ? siteSettings.galleryImages
          : [];
        persistGalleryImages([...uploadedItems, ...current]);
        setGalleryCaptionInput('');
        showToast(`${uploadedItems.length} টি ছবি হোমপেজ স্লাইডিং গ্যালারিতে যুক্ত হয়েছে!`);
      } else {
        showToast('ছবি আপলোড করা যায়নি।');
      }
    } finally {
      setUploadingGalleryImages(false);
    }
  };

  const handleAddGalleryUrl = () => {
    const clean = sanitizeExternalUrl(galleryUrlInput);
    if (!clean) {
      showToast('সঠিক ইমেজ URL লিখুন।');
      return;
    }
    const item: GalleryImageItem = {
      id: `gal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      url: clean,
      caption: galleryCaptionInput.trim() || '',
      createdAt: new Date().toISOString(),
    };
    const current = Array.isArray(siteSettings.galleryImages) ? siteSettings.galleryImages : [];
    persistGalleryImages([item, ...current]);
    setGalleryUrlInput('');
    setGalleryCaptionInput('');
    showToast('গ্যালারি ছবি যুক্ত হয়েছে!');
  };

  const handleDeleteGalleryImage = async (img: GalleryImageItem) => {
    if (img.url.startsWith('/api/courses/gallery-images/')) {
      const filename = img.url.split('/').pop() || '';
      if (filename) {
        await fetch(`/api/courses/gallery-images/${encodeURIComponent(filename)}`, {
          method: 'DELETE',
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
        }).catch(() => undefined);
      }
    }
    const current = Array.isArray(siteSettings.galleryImages) ? siteSettings.galleryImages : [];
    persistGalleryImages(current.filter((item) => item.id !== img.id));
    showToast('গ্যালারি থেকে ছবি মুছে ফেলা হয়েছে।');
  };

  const [downloadingStudent, setDownloadingStudent] = useState<any>(null);

  const handleExportSortedMeritPdf = async (exam: {
    id: string;
    courseId: string;
    title: string;
    mode: string;
    totalMarks: number;
    questionCount: number;
  }) => {
    setExportingMeritExamId(exam.id);
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(exam.courseId)}/admin-exams/${encodeURIComponent(
          exam.id
        )}/merit`,
        {
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        showToast('মেরিট লিস্ট লোড করা যায়নি।');
        return;
      }
      const data = await res.json();
      const meritList = Array.isArray(data.meritList) ? data.meritList : [];
      if (meritList.length === 0) {
        showToast('এই পরীক্ষায় এখনো কোনো শিক্ষার্থী অংশগ্রহণ করেনি।');
        return;
      }

      const courseTitle =
        courses.find((c) => c.id === exam.courseId)?.title || exam.courseId;
      const isOffline = exam.mode === 'OFFLINE';

      const headerHtml = `
        <div style="border-bottom:2px solid #0f172a;padding-bottom:12px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
            <div>
              <div style="font-size:10.5px;font-weight:800;letter-spacing:0.14em;color:${
                isOffline ? '#059669' : '#e11d48'
              };text-transform:uppercase;">Unknown Of Physics &middot; ${
                isOffline ? 'Official Offline Exam Merit List' : 'Official Sorted Merit List'
              }</div>
              <h1 style="font-size:20px;font-weight:900;color:#0f172a;margin:4px 0;">${escapePdfHtml(
                exam.title
              )}</h1>
              <div style="font-size:12px;font-weight:700;color:#334155;">কোর্স: ${escapePdfHtml(
                courseTitle
              )} &middot; মোট প্রশ্ন: ${exam.questionCount} &middot; পূর্ণমান: ${exam.totalMarks}</div>
            </div>
            <div style="text-align:right;font-size:11px;color:#475569;font-weight:700;">
              <div>মোট পরীক্ষার্থী: ${meritList.length} জন</div>
              <div>ডাউনলোড: ${escapePdfHtml(
                new Date().toLocaleString('bn-BD', { dateStyle: 'medium', timeStyle: 'short' })
              )}</div>
            </div>
          </div>
          <div style="margin-top:12px;display:grid;grid-template-columns:${
            isOffline ? '64px 1fr 115px 115px 90px' : '64px 1fr 110px 100px 90px 85px'
          };gap:8px;background:#0f172a;color:#ffffff;padding:8px 12px;border-radius:8px;font-size:11px;font-weight:800;">
            <div>মেরিট</div>
            <div>শিক্ষার্থীর নাম ও রোল</div>
            <div style="text-align:center;">প্রাপ্ত নম্বর</div>
            <div style="text-align:center;">সঠিক / ভুল</div>
            <div style="text-align:center;">নির্ভুলতা</div>
            ${isOffline ? '' : '<div style="text-align:right;">সময়</div>'}
          </div>
        </div>
      `;

      const blockHtmlList = meritList.map((entry: any) => {
        const bg = entry.rank <= 3 ? '#fffbeb' : '#ffffff';
        const border = entry.rank <= 3 ? '#fcd34d' : '#e2e8f0';
        return `
          <div style="display:grid;grid-template-columns:${
            isOffline ? '64px 1fr 115px 115px 90px' : '64px 1fr 110px 100px 90px 85px'
          };gap:8px;align-items:center;padding:8px 12px;border:1px solid ${border};border-radius:8px;background:${bg};font-size:11.5px;">
            <div style="font-weight:900;color:#0f172a;">#${entry.rank}</div>
            <div>
              <div style="font-weight:800;color:#0f172a;">${escapePdfHtml(entry.userName)}</div>
              ${
                entry.studentId
                  ? `<div style="font-size:10px;color:#64748b;font-weight:700;">রোল: ${escapePdfHtml(
                      entry.studentId
                    )}</div>`
                  : ''
              }
            </div>
            <div style="text-align:center;font-weight:900;color:#1d4ed8;">${entry.score} / ${
          entry.totalMarks
        }</div>
            <div style="text-align:center;font-weight:700;color:#334155;"><span style="color:#059669;">${
              entry.correctCount
            }</span> / <span style="color:#dc2626;">${entry.wrongCount}</span></div>
            <div style="text-align:center;font-weight:700;color:#475569;">${entry.accuracyPct}%</div>
            ${
              isOffline
                ? ''
                : `<div style="text-align:right;font-weight:800;color:#0f172a;">${escapePdfHtml(
                    formatTimerSecondsLabel(entry.timeTakenSeconds)
                  )}</div>`
            }
          </div>
        `;
      });

      await exportStructuredBlocksToA4Pdf({
        fileName: `Merit_List_${exam.title}`,
        headerHtml,
        blockHtmlList,
        footerNote: `${isOffline ? 'Sorted Merit List (Offline Exam)' : 'Sorted Merit List'} · ${
          exam.title
        } · Unknown Of Physics`,
      });
      showToast('মেরিট লিস্ট PDF সফলভাবে ডাউনলোড হয়েছে।');
    } catch {
      showToast('মেরিট লিস্ট PDF তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setExportingMeritExamId(null);
    }
  };

  const loadStudentExamResults = useCallback(
    async (userId: string) => {
      setLoadingStudentResultsId(userId);
      try {
        const res = await fetch(
          `/api/courses/admin/student-results/${encodeURIComponent(userId)}`,
          {
            headers: getAdminHeaders(false),
            credentials: 'same-origin',
            cache: 'no-store',
          }
        );
        if (res.ok) {
          const data = await res.json();
          setStudentExamResults((prev) => ({
            ...prev,
            [userId]: Array.isArray(data.results) ? data.results : [],
          }));
        }
      } catch {
        // ignore network issues
      } finally {
        setLoadingStudentResultsId((prev) => (prev === userId ? null : prev));
      }
    },
    [getAdminHeaders]
  );

  const openStudentEditor = (std: any) => {
    const meta = std.user_metadata || {};
    setEditingStudentId(std.id);
    setStudentEditForm({
      full_name: meta.full_name || '',
      fatherName: meta.fatherName || '',
      motherName: meta.motherName || '',
      parentPhone: meta.parentPhone || '',
      mobile: meta.mobile || '',
      institute: meta.institute || '',
      gender: meta.gender || '',
      bloodGroup: meta.bloodGroup || '',
      studentClass: meta.studentClass || '',
      address: meta.address || '',
      email: std.email || '',
    });
  };

  const handleSaveAdminStudentEdit = async (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    setSavingStudentEdit(true);
    try {
      const res = await fetch(
        `/api/student/auth/admin/students/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          headers: getAdminHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify(studentEditForm),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        showToast(data.error || 'শিক্ষার্থীর তথ্য আপডেট করা যায়নি।');
        return;
      }
      const nextStudents = students.map((s) => (s.id === userId ? data.user : s));
      setStudents(nextStudents);
      saveData('restored_users', nextStudents);
      setEditingStudentId(null);
      showToast('শিক্ষার্থীর প্রোফাইল ও লক করা তথ্য সফলভাবে আপডেট হয়েছে!');
    } catch {
      showToast('নেটওয়ার্ক ত্রুটির কারণে তথ্য সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingStudentEdit(false);
    }
  };

  const handleAdminCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createStudentForm.fullName.trim() || !createStudentForm.phone.trim()) {
      showToast('শিক্ষার্থীর পূর্ণ নাম এবং মোবাইল নম্বর লিখুন।');
      return;
    }
    setCreatingStudent(true);
    try {
      const res = await fetch('/api/student/auth/admin/create-student', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          ...createStudentForm,
          clientMaxRoll: getLocalMaxStudentRoll(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.user) {
        showToast(data.error || 'স্টুডেন্ট আইডি তৈরি করা যায়নি।');
        return;
      }

      const nextStudents = [data.user, ...students.filter((s) => s.id !== data.user.id)];
      setStudents(nextStudents);
      saveData('restored_users', nextStudents);
      setExpandedStudentId(data.user.id);
      setCreateStudentForm({
        fullName: '',
        phone: '',
        studentClass: '',
        institute: '',
        fatherName: '',
        motherName: '',
        parentPhone: '',
        email: '',
        address: '',
      });
      setShowCreateStudentForm(false);
      showToast(
        `স্টুডেন্ট আইডি (${data.user.user_metadata?.studentId || 'NEW'}) তৈরি হয়েছে! শিক্ষার্থী নাম ও নম্বর দিয়ে পাসওয়ার্ড সেট করতে পারবেন।`
      );
    } catch {
      showToast('নেটওয়ার্ক সমস্যার কারণে আইডি তৈরি করা যায়নি।');
    } finally {
      setCreatingStudent(false);
    }
  };

  const handleAdminManualEnroll = async (e: React.FormEvent, std: any) => {
    e.preventDefault();
    if (!manualEnrollCourseId) {
      showToast('অফলাইন এনরোলের জন্য একটি কোর্স নির্বাচন করুন।');
      return;
    }
    const chosenCourse = courses.find((c) => c.id === manualEnrollCourseId);
    if (!chosenCourse) {
      showToast('নির্বাচিত কোর্সটি পাওয়া যায়নি।');
      return;
    }

    setManualEnrollingUserId(std.id);
    try {
      const numericFee =
        manualEnrollPaidAmount.trim() !== ''
          ? Math.max(0, Math.round(Number(manualEnrollPaidAmount) || 0))
          : parseCoursePriceValue(chosenCourse.price);

      const res = await fetch('/api/payments/admin/manual-enroll', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          userId: std.id,
          courseId: chosenCourse.id,
          courseTitle: chosenCourse.title,
          paidAmountBdt: numericFee,
          offlineReceiptNo: manualEnrollReceipt.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.enrolled) {
        showToast(data.error || 'অফলাইন কোর্স এনরোল করা যায়নি।');
        return;
      }

      setManualEnrollCourseId('');
      setManualEnrollPaidAmount('');
      setManualEnrollReceipt('');
      await Promise.all([
        refreshServerEnrollments(),
        refreshGroupVerifications(),
        refreshServerOrders(),
      ]);
      showToast(
        `${std.user_metadata?.full_name || 'Student'}-কে "${chosenCourse.title}" কোর্সে এনরোল করা হয়েছে ও অটোমেটিক ইনভয়েস তৈরি হয়েছে!`
      );
    } catch {
      showToast('অফলাইন এনরোল করতে নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setManualEnrollingUserId(null);
    }
  };

  const handleAdminSetStudentPassword = async (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    if (adminNewPassword.length < 6) {
      showToast('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (adminNewPassword !== adminConfirmPassword) {
      showToast('পাসওয়ার্ড দুটি মিলছে না।');
      return;
    }

    setSettingAdminStudentPassId(userId);
    try {
      const res = await fetch(
        `/api/student/auth/admin/students/${encodeURIComponent(userId)}/set-password`,
        {
          method: 'POST',
          headers: getAdminHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({ newPassword: adminNewPassword }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.updated) {
        showToast(data.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
        return;
      }
      if (data.user) {
        const nextStudents = students.map((s) => (s.id === userId ? data.user : s));
        setStudents(nextStudents);
        saveData('restored_users', nextStudents);
      }
      setAdminNewPassword('');
      setAdminConfirmPassword('');
      showToast('OTP ছাড়াই শিক্ষার্থীর পাসওয়ার্ড সফলভাবে আপডেট হয়েছে!');
    } catch {
      showToast('পাসওয়ার্ড আপডেট করতে নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setSettingAdminStudentPassId(null);
    }
  };

  const handleAdminCourseModeration = async (e: React.FormEvent, std: any) => {
    e.preventDefault();
    if (!moderationCourseId) {
      showToast('অনুগ্রহ করে কোর্স নির্বাচন করুন।');
      return;
    }

    const chosenCourse = courses.find((c) => c.id === moderationCourseId);
    const courseTitle = chosenCourse?.title || moderationCourseId;
    const actionKey = `${std.id}:${moderationCourseId}`;
    setModeratingStudentKey(actionKey);

    try {
      if (moderationActionType === 'EXPEL_NO_REFUND') {
        const res = await fetch('/api/payments/admin/course-expel', {
          method: 'POST',
          headers: getAdminHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({
            userId: std.id,
            courseId: moderationCourseId,
            reason: moderationReason.trim(),
            alsoPermanentBan: moderationAlsoPermBan,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.expelled) {
          showToast(data.error || 'কোর্স থেকে বহিষ্কার করা যায়নি।');
          return;
        }
        showToast(
          `${std.user_metadata?.full_name || 'Student'}-কে "${courseTitle}" থেকে কোনো রিফান্ড ছাড়াই বহিষ্কার করা হয়েছে!`
        );
      } else {
        const isPerm = moderationActionType === 'PERM_BAN';
        const daysNum = Math.floor(Number(moderationBanDays) || 0);
        if (!isPerm && (!Number.isFinite(daysNum) || daysNum < 1 || daysNum > 3650)) {
          showToast('সাময়িক ব্যানের জন্য ১ থেকে ৩৬৫০ দিনের মধ্যে দিন লিখুন।');
          setModeratingStudentKey(null);
          return;
        }
        const res = await fetch('/api/payments/admin/course-ban', {
          method: 'POST',
          headers: getAdminHeaders(true),
          credentials: 'same-origin',
          body: JSON.stringify({
            userId: std.id,
            courseId: moderationCourseId,
            banType: isPerm ? 'PERMANENT' : 'TEMPORARY',
            durationDays: isPerm ? undefined : daysNum,
            reason: moderationReason.trim(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.banned) {
          showToast(data.error || 'কোর্স ব্যান প্রয়োগ করা যায়নি।');
          return;
        }
        showToast(
          isPerm
            ? `${std.user_metadata?.full_name || 'Student'}-কে "${courseTitle}" কোর্স থেকে স্থায়ীভাবে ব্যান করা হয়েছে।`
            : `${std.user_metadata?.full_name || 'Student'}-কে "${courseTitle}" কোর্স থেকে ${daysNum} দিনের জন্য ব্যান করা হয়েছে।`
        );
      }

      setModerationReason('');
      setModerationAlsoPermBan(false);
      await Promise.all([
        refreshServerEnrollments(),
        refreshGroupVerifications(),
      ]);
    } catch {
      showToast('অ্যাকশন সম্পন্ন করতে নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setModeratingStudentKey(null);
    }
  };

  const handleAdminQuickExpelNoRefund = async (std: any, en: any) => {
    const cId = en.course_id || en.courseId;
    if (!cId) return;
    const actionKey = `${std.id}:${cId}`;
    setModeratingStudentKey(actionKey);
    try {
      const res = await fetch('/api/payments/admin/course-expel', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          userId: std.id,
          courseId: cId,
          reason: 'নীতিমালা ভঙ্গের কারণে কোনো রিফান্ড ছাড়াই কোর্স থেকে বহিষ্কার করা হয়েছে।',
          alsoPermanentBan: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.expelled) {
        showToast(data.error || 'বহিষ্কার করা যায়নি।');
        return;
      }
      await Promise.all([refreshServerEnrollments(), refreshGroupVerifications()]);
      showToast(`${en.course_title || en.course_name || 'Course'} থেকে রিফান্ড ছাড়াই বহিষ্কার করা হয়েছে!`);
    } catch {
      showToast('নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setModeratingStudentKey(null);
    }
  };

  const handleAdminCourseUnban = async (std: any, courseId: string) => {
    const actionKey = `${std.id}:${courseId}`;
    setModeratingStudentKey(actionKey);
    try {
      const res = await fetch('/api/payments/admin/course-unban', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          userId: std.id,
          courseId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.unbanned) {
        showToast(data.error || 'ব্যান প্রত্যাহার করা যায়নি।');
        return;
      }
      await Promise.all([refreshServerEnrollments(), refreshGroupVerifications()]);
      showToast('শিক্ষার্থীর কোর্স ব্যান সফলভাবে তুলে নেওয়া হয়েছে!');
    } catch {
      showToast('ব্যান প্রত্যাহার করতে নেটওয়ার্ক সমস্যা হয়েছে।');
    } finally {
      setModeratingStudentKey(null);
    }
  };

  const handleDownloadIdCard = async (student: any) => {
    setDownloading(`id-${student.id}`);
    try {
      const qrPayload =
        student.user_metadata?.qrToken ||
        student.user_metadata?.studentId ||
        student.id ||
        'UOP-STUDENT';
      const qrImage = await generateQrDataUrl(qrPayload);
      setDownloadingStudentQrUrl(qrImage);
      setDownloadingStudent(student);

      setTimeout(async () => {
        try {
          const ok = await downloadMultiPageCardsToPdf(
            ['admin-student-id-card-front', 'admin-student-id-card-back'],
            `ID_CARD_${student.user_metadata?.studentId || 'STUDENT'}`
          );
          if (!ok) {
            showToast('ID Card ডাউনলোড করতে সমস্যা হয়েছে।');
          }
        } catch (err) {
          console.error('PDF Generation failed:', err);
          showToast('Failed to generate 2-page ID Card PDF. Please try again.');
        } finally {
          setDownloading(null);
          setDownloadingStudent(null);
          setDownloadingStudentQrUrl('');
        }
      }, 380);
    } catch {
      setDownloading(null);
      setDownloadingStudent(null);
      setDownloadingStudentQrUrl('');
      showToast('QR Code তৈরি করতে সমস্যা হয়েছে।');
    }
  };

  const handleDownloadInvoice = (enrollment: any, student: any) => {
    const id = enrollment.enrollment_id || enrollment.id || 'INV-000';
    setDownloading(`inv-${id}`);
    setDownloadingStudent({ ...student, currentEnrollment: enrollment });
    
    setTimeout(async () => {
      try {
        const ok = await downloadAsPdf('dynamic-invoice', `INVOICE_${id}`);
        if (!ok) {
          showToast('ইনভয়েস ডাউনলোড করতে সমস্যা হয়েছে।');
        }
      } catch (err) {
        console.error('PDF Generation failed:', err);
        showToast('Failed to generate Invoice PDF.');
      } finally {
        setDownloading(null);
        setDownloadingStudent(null);
      }
    }, 350);
  };

  const handleDeleteStudent = async (id: string) => {
    setDeletingStudentId(id);
    try {
      await Promise.all([
        fetch(`/api/payments/students/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
        }).catch(() => undefined),
        fetch(`/api/student/auth/admin/students/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: getAdminHeaders(false),
          credentials: 'same-origin',
        }).catch(() => undefined),
      ]);

      const updated = students.filter((s) => s.id !== id);
      const updatedEnrollments = globalEnrollments.filter((e) => e.user_id !== id);
      const updatedPaymentReqs = paymentRequests.filter((p) => p.userId !== id);

      setStudents(updated);
      setGlobalEnrollments(updatedEnrollments);
      setPaymentRequests(updatedPaymentReqs);

      saveData('restored_users', updated);
      saveData('global_enrollments', updatedEnrollments);
      saveData('pending_payments_local', updatedPaymentReqs);

      const storedEnrollments = safeJsonParse<any[]>(localStorage.getItem('restored_enrollments'), []);
      saveData(
        'restored_enrollments',
        storedEnrollments.filter((e) => e.user_id !== id)
      );

      const storedCerts = safeJsonParse<any[]>(localStorage.getItem('restored_certificates'), []);
      saveData(
        'restored_certificates',
        storedCerts.filter((c) => c.user_id !== id)
      );

      localStorage.removeItem(`restored_user_${id}`);
      localStorage.removeItem(`enrollments_${id}`);
      localStorage.removeItem(`certificates_${id}`);

      const progressPrefix = `progress_${id}_`;
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith(progressPrefix)) {
          localStorage.removeItem(key);
        }
      });

      const activeStudentRaw = localStorage.getItem('restored_user');
      if (activeStudentRaw) {
        try {
          const parsedActive = JSON.parse(activeStudentRaw);
          if (parsedActive?.id === id) {
            localStorage.removeItem('restored_user');
          }
        } catch {
          // ignore
        }
      }

      if (expandedStudentId === id) {
        setExpandedStudentId(null);
      }
      setConfirmDeleteStudentId(null);
      await refreshServerOrders();
      showToast('Student and all associated records deleted successfully.');
    } finally {
      setDeletingStudentId(null);
    }
  };

  const handleWipeAllStudents = async () => {
    setWipingStudents(true);
    try {
      await fetch('/api/payments/students/wipe-all', {
        method: 'POST',
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
      }).catch(() => undefined);

      // Keep admin session info if currently logged in
      const activeUser = localStorage.getItem('restored_user');
      let isAdminActive = false;
      if (activeUser) {
        try {
          const parsed = JSON.parse(activeUser);
          if (parsed.id === 'admin-01' || parsed.user_metadata?.isAdmin) {
            isAdminActive = true;
          }
        } catch {
          // ignore
        }
      }

      const allKeys = Object.keys(localStorage);
      allKeys.forEach((key) => {
        if (
          key.startsWith('restored_user_') ||
          key.startsWith('enrollments_') ||
          key.startsWith('progress_') ||
          key.startsWith('certificates_') ||
          key.startsWith('pending_payments_') ||
          [
            'restored_users',
            'global_enrollments',
            'restored_enrollments',
            'pending_payments_local',
            'restored_certificates',
            'restored_lessons_progress',
            'restored_user',
          ].includes(key)
        ) {
          if (key === 'restored_user' && isAdminActive) return;
          localStorage.removeItem(key);
        }
      });

      setStudents([]);
      setGlobalEnrollments([]);
      setPaymentRequests([]);
      setExpandedStudentId(null);
      setConfirmWipeStudents(false);
      await refreshServerOrders();
      showToast('All student data wiped. Next signup will start at UOP-00001.');
    } finally {
      setWipingStudents(false);
    }
  };

  const handleSaveMentor = (e: React.FormEvent) => {
    e.preventDefault();
    let updated;
    if (editingItem.id) {
      updated = mentors.map(m => m.id === editingItem.id ? editingItem : m);
    } else {
      updated = [{ ...editingItem, id: `m-${Date.now()}` }, ...mentors];
    }
    setMentors(updated);
    saveData('restored_mentors', updated);
    pushServerCatalog({ mentors: updated });
    setEditingItem(null);
    showToast('Mentor saved successfully.');
  };

  const handleDeleteMentor = async (id: string) => {
    const updated = mentors.filter(m => m.id !== id);
    setMentors(updated);
    saveData('restored_mentors', updated);
    await pushServerCatalog({ mentors: updated });
    setConfirmDeleteMentorId(null);
    showToast('Mentor removed successfully.');
  };

  const handleMoveMentor = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= mentors.length) return;
    const updated = [...mentors];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);
    setMentors(updated);
    saveData('restored_mentors', updated);
    pushServerCatalog({ mentors: updated });
    showToast(`Mentor serial updated (#${targetIndex + 1}).`);
  };

  const handleApproveMentorApplication = async (app: MentorApplication) => {
    setProcessingAppId(app.id);
    try {
      const res = await fetch(`/api/mentors/applications/${encodeURIComponent(app.id)}`, {
        method: 'PATCH',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ status: 'APPROVED' }),
      });
      if (res.ok) {
        const newMentor: Mentor = {
          id: `m-${Date.now()}`,
          name: app.name,
          role: app.role || 'Science Mentor',
          bio: app.bio,
          imageUrl: app.imageUrl || undefined,
          specialties: Array.isArray(app.specialties) ? app.specialties : [],
          affiliation: app.affiliation || '',
          classes: Array.isArray(app.classes) ? app.classes : [],
        };
        const nextMentors = [newMentor, ...mentors];
        setMentors(nextMentors);
        saveData('restored_mentors', nextMentors);
        pushServerCatalog({ mentors: nextMentors });
        await refreshMentorApplications();
        showToast(`${app.name} approved and published as a Mentor.`);
      }
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleRejectMentorApplication = async (id: string) => {
    setProcessingAppId(id);
    try {
      const res = await fetch(`/api/mentors/applications/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ status: 'REJECTED' }),
      });
      if (res.ok) {
        await refreshMentorApplications();
        showToast('Mentor application marked as rejected.');
      }
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleDeleteMentorApplication = async (id: string) => {
    setProcessingAppId(id);
    try {
      const res = await fetch(`/api/mentors/applications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
      });
      if (res.ok) {
        setConfirmDeleteAppId(null);
        await refreshMentorApplications();
        showToast('Mentor application deleted.');
      }
    } finally {
      setProcessingAppId(null);
    }
  };

  const handleApprovePayment = async (req: PaymentRequest) => {
    
    // Generate Student ID if not exists
    const users = safeJsonParse<any[]>(localStorage.getItem('restored_users'), []);
    const userIndex = users.findIndex((u: any) => u.id === req.userId || u.email === req.userEmail);
    
    let studentId = '';
    if (userIndex !== -1) {
      if (!users[userIndex].user_metadata?.studentId) {
        const existingIds = users
          .map((u: any) => u.user_metadata?.studentId)
          .filter((id: string) => typeof id === 'string' && id.startsWith('UOP-'))
          .map((id: string) => {
            const parts = id.split('-');
            return parts.length > 1 ? parseInt(parts[1], 10) : 0;
          })
          .filter((num: number) => !isNaN(num));
        
        const maxId = existingIds.length > 0 ? Math.max(...existingIds) : 0;
        studentId = `UOP-${(maxId + 1).toString().padStart(5, '0')}`;
        
        users[userIndex].user_metadata = {
          ...users[userIndex].user_metadata,
          studentId: studentId
        };
        safeSetLocal('restored_users', users);
        safeSetLocal(`restored_user_${req.userId}`, users[userIndex]);
        
        const sessionUser = safeJsonParse<any>(localStorage.getItem('restored_user'), null);
        if (sessionUser && sessionUser.id === req.userId) {
          const updated = { ...sessionUser, user_metadata: { ...sessionUser.user_metadata, studentId } };
          safeSetLocal('restored_user', updated);
        }
      } else {
        studentId = users[userIndex].user_metadata.studentId;
      }
    }

    // Activate enrollment on server so video curriculum unlocks on every browser/device
    try {
      const normalizedPrice = String(req.price || '0').replace(/[০-৯]/g, (d) =>
        String('০১২৩৪৫৬৭৮৯'.indexOf(d))
      );
      const numericPrice = parseInt(normalizedPrice.replace(/[^0-9]/g, ''), 10) || 0;
      await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          userId: req.userId,
          courseId: req.courseId,
          courseTitle: req.courseTitle,
          priceBdt: numericPrice,
          mode: 'ADMIN_MANUAL',
        }),
      });
    } catch {
      // Continue with local enrollment state if server call fails transiently
    }

    // Create Enrollment Record locally
    const enrollment = {
      id: `${req.userId}_${req.courseId}`,
      user_id: req.userId,
      user_email: req.userEmail,
      course_id: req.courseId,
      course_title: req.courseTitle,
      status: 'ACTIVE',
      enrolled_at: new Date().toISOString()
    };
    
    const enrollments = safeJsonParse<any[]>(localStorage.getItem('restored_enrollments'), []);
    safeSetLocal('restored_enrollments', [enrollment, ...enrollments]);
    
    const existingGlobal = safeJsonParse<any[]>(localStorage.getItem('global_enrollments'), []);
    const nextGlobal = [enrollment, ...existingGlobal];
    safeSetLocal('global_enrollments', nextGlobal);
    setGlobalEnrollments(nextGlobal);

    const existingUserEnr = safeJsonParse<string[]>(localStorage.getItem(`enrollments_${req.userId}`), []);
    if (!existingUserEnr.includes(req.courseId)) {
      safeSetLocal(`enrollments_${req.userId}`, [...existingUserEnr, req.courseId]);
    }

    // Update Request Status
    const updated = paymentRequests.map(p => p.id === req.id ? { ...p, status: 'APPROVED' } : p);
    setPaymentRequests(updated as any);
    saveData('pending_payments_local', updated);
  };

  const handleRefundOrder = async (orderId: string) => {
    setConfirmRefundOrderId(null);
    setRefundingOrderId(orderId);
    try {
      const res = await fetch(`/api/payments/orders/${encodeURIComponent(orderId)}/refund`, {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ reason: 'অ্যাডমিন কর্তৃক পেমেন্ট রিফান্ড করা হয়েছে' }),
      });
      if (res.ok) {
        setAdminToast(`Order ${orderId} refunded and course access immediately revoked.`);
        setTimeout(() => setAdminToast(null), 4000);
        await refreshServerOrders();
      }
    } catch {
      // ignore
    } finally {
      setRefundingOrderId(null);
    }
  };

  const handleRejectPayment = (id: string) => {
    const updated = paymentRequests.map(p => p.id === id ? { ...p, status: 'REJECTED' } : p);
    setPaymentRequests(updated as any);
    saveData('pending_payments_local', updated);
  };

  const handleReviewManualOrder = async (orderId: string, action: 'APPROVE' | 'REJECT') => {
    setReviewingManualOrderId(orderId);
    try {
      const res = await fetch(`/api/payments/admin/manual-orders/${encodeURIComponent(orderId)}/review`, {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'পেমেন্ট রিভিউ সম্পন্ন করা যায়নি।');
        return;
      }
      showToast(
        action === 'APPROVE'
          ? 'পেমেন্ট ভেরিফাই হয়েছে ও শিক্ষার্থীর কোর্স অ্যাক্সেস আনলক করা হয়েছে!'
          : 'পেমেন্ট রিকোয়েস্টটি বাতিল (Reject) করা হয়েছে।'
      );
      await Promise.all([refreshServerOrders(), refreshGroupVerifications()]);
    } catch {
      showToast('নেটওয়ার্ক ত্রুটি — অর্ডার রিভিউ করা যায়নি।');
    } finally {
      setReviewingManualOrderId(null);
    }
  };

  const handleSaveGatewayConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGatewayConfig(true);
    setGatewayTestResult(null);
    try {
      const payload: Record<string, unknown> = {
        sslIsSandbox: gatewayForm.sslIsSandbox,
        bkashIsSandbox: gatewayForm.bkashIsSandbox,
      };
      if (gatewayForm.sslStoreId.trim()) payload.sslStoreId = gatewayForm.sslStoreId.trim();
      if (gatewayForm.sslStorePasswd.trim()) payload.sslStorePasswd = gatewayForm.sslStorePasswd.trim();
      if (gatewayForm.bkashAppKey.trim()) payload.bkashAppKey = gatewayForm.bkashAppKey.trim();
      if (gatewayForm.bkashAppSecret.trim()) payload.bkashAppSecret = gatewayForm.bkashAppSecret.trim();
      if (gatewayForm.bkashUsername.trim()) payload.bkashUsername = gatewayForm.bkashUsername.trim();
      if (gatewayForm.bkashPassword.trim()) payload.bkashPassword = gatewayForm.bkashPassword.trim();

      const res = await fetch('/api/payments/admin/gateway-config', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'গেটওয়ে সেটিংস সংরক্ষণ করা যায়নি।');
        return;
      }
      if (data.config) {
        setGatewayConfigSummary(data.config);
      }
      setGatewayForm((prev) => ({
        ...prev,
        sslStoreId: '',
        sslStorePasswd: '',
        bkashAppKey: '',
        bkashAppSecret: '',
        bkashUsername: '',
        bkashPassword: '',
      }));
      showToast('Payment Gateway (SSLCommerz & bKash) কনফিগারেশন সংরক্ষিত হয়েছে!');
    } catch {
      showToast('নেটওয়ার্ক ত্রুটির কারণে গেটওয়ে কনফিগারেশন সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingGatewayConfig(false);
    }
  };

  const handleClearGatewayConfig = async (target: 'SSL' | 'BKASH') => {
    setSavingGatewayConfig(true);
    setGatewayTestResult(null);
    try {
      const res = await fetch('/api/payments/admin/gateway-config', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify(target === 'SSL' ? { clearSsl: true } : { clearBkash: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.config) {
        setGatewayConfigSummary(data.config);
        showToast(
          target === 'SSL'
            ? 'SSLCommerz Admin Credentials মুছে ফেলা হয়েছে।'
            : 'bKash Admin Credentials মুছে ফেলা হয়েছে।'
        );
      }
    } finally {
      setSavingGatewayConfig(false);
    }
  };

  const handleTestGatewayConnection = async (gateway: 'SSLCOMMERZ' | 'BKASH') => {
    setTestingGateway(gateway);
    setGatewayTestResult(null);
    try {
      const res = await fetch('/api/payments/admin/gateway-test', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ gateway }),
      });
      const data = await res.json().catch(() => ({}));
      setGatewayTestResult({
        gateway,
        ok: Boolean(data.ok),
        message: data.message || 'গেটওয়ে পরীক্ষা সম্পন্ন।',
      });
    } catch {
      setGatewayTestResult({
        gateway,
        ok: false,
        message: 'নেটওয়ার্ক ত্রুটির কারণে গেটওয়ে পরীক্ষা করা যায়নি।',
      });
    } finally {
      setTestingGateway(null);
    }
  };

  const handleToggleGlobalCoupons = async () => {
    setTogglingGlobalCoupons(true);
    try {
      const res = await fetch('/api/payments/coupons/global-toggle', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ enabled: !couponsEnabled }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'কুপন স্ট্যাটাস পরিবর্তন করা যায়নি।');
        return;
      }
      setCouponsEnabled(Boolean(data.couponsEnabled));
      if (Array.isArray(data.coupons)) setCouponsList(data.coupons);
      showToast(
        data.couponsEnabled
          ? 'কুপন সিস্টেম চালু (ON) করা হয়েছে।'
          : 'কুপন সিস্টেম বন্ধ (OFF) করা হয়েছে।'
      );
    } finally {
      setTogglingGlobalCoupons(false);
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = couponForm.code.trim().toUpperCase();
    const numericVal = Number(couponForm.discountValue);
    if (!cleanCode) {
      showToast('কুপন কোড লিখুন।');
      return;
    }
    if (!Number.isFinite(numericVal) || numericVal <= 0) {
      showToast('সঠিক ছাড়ের পরিমাণ (%) অথবা ৳ লিখুন।');
      return;
    }

    setSavingCoupon(true);
    try {
      const res = await fetch('/api/payments/coupons', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          code: cleanCode,
          discountType: couponForm.discountType,
          discountValue: numericVal,
          maxDiscountBdt:
            couponForm.discountType === 'PERCENT' && couponForm.maxDiscountBdt.trim() !== ''
              ? Number(couponForm.maxDiscountBdt)
              : null,
          appliesTo: couponForm.appliesTo,
          label: couponForm.label.trim() || undefined,
          courseIds: couponForm.courseIds,
          isActive: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'কুপন যোগ করা যায়নি।');
        return;
      }
      if (data.state?.coupons) {
        setCouponsList(data.state.coupons);
        setCouponsEnabled(Boolean(data.state.couponsEnabled));
      } else {
        await refreshCoupons();
      }
      setCouponForm({
        code: '',
        discountType: couponForm.discountType,
        discountValue: couponForm.discountType === 'PERCENT' ? '20' : '300',
        maxDiscountBdt: '',
        appliesTo: couponForm.appliesTo,
        label: '',
        courseIds: [],
      });
      showToast(`${cleanCode} কুপন সফলভাবে সংরক্ষণ করা হয়েছে।`);
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleIndividualCoupon = async (coupon: CouponRule) => {
    setTogglingCouponId(coupon.id);
    try {
      const res = await fetch(`/api/payments/coupons/${encodeURIComponent(coupon.id)}/toggle`, {
        method: 'PATCH',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ isActive: !coupon.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'কুপন আপডেট করা যায়নি।');
        return;
      }
      if (data.state?.coupons) {
        setCouponsList(data.state.coupons);
      } else {
        await refreshCoupons();
      }
      showToast(
        `${coupon.code} ${!coupon.isActive ? 'চালু (ON)' : 'বন্ধ (OFF)'} করা হয়েছে।`
      );
    } finally {
      setTogglingCouponId(null);
    }
  };

  const handleQuickUpdateCouponValue = async (coupon: CouponRule) => {
    const val = Number(editingCouponValue);
    if (!Number.isFinite(val) || val <= 0) {
      showToast('সঠিক ছাড়ের মান লিখুন।');
      return;
    }
    setTogglingCouponId(coupon.id);
    try {
      const res = await fetch(`/api/payments/coupons/${encodeURIComponent(coupon.id)}/toggle`, {
        method: 'PATCH',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ discountValue: val }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'ছাড় আপডেট করা যায়নি।');
        return;
      }
      if (data.state?.coupons) {
        setCouponsList(data.state.coupons);
      } else {
        await refreshCoupons();
      }
      setEditingCouponId(null);
      setEditingCouponValue('');
      showToast(`${coupon.code}-এর ডিসকাউন্ট আপডেট হয়েছে।`);
    } finally {
      setTogglingCouponId(null);
    }
  };

  const handleDeleteCoupon = async (coupon: CouponRule) => {
    setDeletingCouponId(coupon.id);
    try {
      const res = await fetch(`/api/payments/coupons/${encodeURIComponent(coupon.id)}`, {
        method: 'DELETE',
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'কুপন ডিলিট করা যায়নি।');
        return;
      }
      setConfirmDeleteCouponId(null);
      if (data.state?.coupons) {
        setCouponsList(data.state.coupons);
      } else {
        await refreshCoupons();
      }
      showToast(`${coupon.code} কুপন মুছে ফেলা হয়েছে।`);
    } finally {
      setDeletingCouponId(null);
    }
  };

  const handleSaveAdminSecurity = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityError(null);
    if (securityForm.newPassword.trim() && securityForm.newPassword.trim().length < 8) {
      setSecurityError('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');
      return;
    }
    setSavingSecurity(true);
    try {
      const res = await fetch('/api/admin/auth/update-security', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          newUsername: securityForm.adminUsername.trim() || undefined,
          adminEmail: securityForm.adminEmail.trim(),
          adminPhone: securityForm.adminPhone.trim(),
          emailVerificationEnabled: securityForm.emailVerificationEnabled,
          phoneVerificationEnabled: securityForm.phoneVerificationEnabled,
          defaultOtpChannel: securityForm.defaultOtpChannel,
          currentPassword: securityForm.currentPassword,
          newPassword: securityForm.newPassword.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSecurityError(data.error || 'অ্যাডমিন সিকিউরিটি আপডেট করা যায়নি।');
        return;
      }
      if (data.token && data.admin) {
        setAdminAuthenticated(data.token, data.admin);
      }
      setSecurityForm((prev) => ({
        ...prev,
        adminUsername: data.adminUsername || data.admin?.username || prev.adminUsername,
        adminEmail: data.adminEmail || prev.adminEmail,
        adminPhone: data.adminPhone ?? prev.adminPhone,
        emailVerificationEnabled: Boolean(data.emailVerificationEnabled),
        phoneVerificationEnabled: Boolean(data.phoneVerificationEnabled),
        defaultOtpChannel: data.defaultOtpChannel === 'phone' ? 'phone' : 'email',
        smtpConfigured: Boolean(data.smtpConfigured),
        smsConfigured: Boolean(data.smsConfigured),
        currentPassword: '',
        newPassword: '',
      }));
      showToast('অ্যাডমিন ID, পাসওয়ার্ড ও Email/Phone OTP সেটিংস সংরক্ষিত হয়েছে।');
      refreshAdminSecurity();
    } catch {
      setSecurityError('নেটওয়ার্ক ত্রুটির কারণে সেটিংস সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingSecurity(false);
    }
  };

  const handleSaveOtpSender = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpSenderError(null);
    setSavingOtpSender(true);
    try {
      const res = await fetch('/api/admin/auth/otp-sender', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          senderEmail: otpSenderForm.senderEmail.trim(),
          senderName: otpSenderForm.senderName.trim(),
          senderPhone: otpSenderForm.senderPhone.trim(),
          emailProvider: otpSenderForm.emailProvider,
          emailWebhookUrl: otpSenderForm.emailWebhookUrl.trim(),
          smtpHost: otpSenderForm.smtpHost.trim(),
          smtpPort: Number(otpSenderForm.smtpPort) || 587,
          smtpUser: otpSenderForm.smtpUser.trim(),
          smtpPass: otpSenderForm.smtpPass.trim() || undefined,
          smsProvider: otpSenderForm.smsProvider,
          smsWebhookUrl: otpSenderForm.smsWebhookUrl.trim(),
          smsApiKey: otpSenderForm.smsApiKey.trim() || undefined,
          smsSenderId: otpSenderForm.smsSenderId.trim(),
          smsAccountSid: otpSenderForm.smsAccountSid.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOtpSenderError(data.error || 'OTP সেন্ডার সেটিংস সংরক্ষণ করা যায়নি।');
        return;
      }
      if (data.sender) {
        setOtpSenderForm((prev) => ({
          ...prev,
          senderEmail: data.sender.senderEmail || '',
          senderName: data.sender.senderName || 'Unknown Of Physics',
          senderPhone: data.sender.senderPhone || '',
          emailProvider: data.sender.emailProvider || 'SMTP',
          emailWebhookUrl: data.sender.emailWebhookUrl || '',
          smtpHost: data.sender.smtpHost || '',
          smtpPort: String(data.sender.smtpPort || 587),
          smtpUser: data.sender.smtpUser || '',
          smtpPass: '',
          hasSmtpPass: Boolean(data.sender.hasSmtpPass),
          smtpConfigured: Boolean(data.sender.smtpConfigured),
          smtpSource: data.sender.smtpSource || 'NONE',
          smsProvider: data.sender.smsProvider || 'WEBHOOK',
          smsWebhookUrl: data.sender.smsWebhookUrl || '',
          smsApiKey: '',
          hasSmsApiKey: Boolean(data.sender.hasSmsApiKey),
          smsSenderId: data.sender.smsSenderId || '',
          smsAccountSid: data.sender.smsAccountSid || '',
          smsConfigured: Boolean(data.sender.smsConfigured),
          smsSource: data.sender.smsSource || 'NONE',
          deliverabilityWarning: data.sender.deliverabilityWarning || null,
        }));
      }
      if (data.cloudStorage) {
        setCloudStorageStatus({
          configured: Boolean(data.cloudStorage.configured),
          hydrated: Boolean(data.cloudStorage.hydrated),
          providerLabel: data.cloudStorage.providerLabel || 'Supabase Cloud',
          lastSyncError: data.cloudStorage.lastSyncError || null,
        });
      }
      showToast('Fixed OTP Sender (Email & Phone) সেটিংস ও গেটওয়ে সংরক্ষিত হয়েছে।');
      refreshAdminSecurity();
    } catch {
      setOtpSenderError('নেটওয়ার্ক ত্রুটির কারণে OTP সেন্ডার সেটিংস সংরক্ষণ করা যায়নি।');
    } finally {
      setSavingOtpSender(false);
    }
  };

  const handleSendTestOtp = async () => {
    setTestOtpResult(null);
    const target = testOtpTarget.trim();
    if (!target) {
      setTestOtpResult({
        ok: false,
        message:
          testOtpChannel === 'email'
            ? 'টেস্ট করার জন্য একটি ইমেইল ঠিকানা লিখুন।'
            : 'টেস্ট করার জন্য একটি মোবাইল নম্বর লিখুন (017XXXXXXXX)।',
      });
      return;
    }
    setTestingOtp(true);
    try {
      const res = await fetch('/api/admin/auth/otp-sender/test', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ channel: testOtpChannel, target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setTestOtpResult({
          ok: false,
          message: data.error || 'টেস্ট OTP পাঠানো যায়নি।',
          errorDetail: data.errorDetail || null,
        });
        return;
      }
      const viaLabel =
        data.deliveredVia === 'SMTP'
          ? 'Live SMTP Email'
          : data.deliveredVia === 'SMS_GATEWAY'
          ? 'Live SMS Gateway'
          : 'Preview Mode (Live Gateway সেট করা নেই)';
      setTestOtpResult({
        ok: true,
        fromTarget: data.fromTarget,
        previewCode: data.previewCode || null,
        errorDetail: data.errorDetail || null,
        message: `Test OTP প্রেরণ অবস্থা: ${viaLabel}`,
      });
    } catch {
      setTestOtpResult({ ok: false, message: 'নেটওয়ার্ক ত্রুটি — টেস্ট OTP পাঠানো যায়নি।' });
    } finally {
      setTestingOtp(false);
    }
  };

  const handleRoutineFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingRoutineFile(true);
    try {
      const res = await fetch('/api/routines/upload', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(false),
          'Content-Type': file.type || 'application/octet-stream',
          'x-file-name': encodeURIComponent(file.name),
        },
        credentials: 'same-origin',
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.fileUrl) {
        showToast(data.error || 'রুটিন ফাইল আপলোড করা যায়নি।');
        return;
      }
      setRoutineForm((prev) => ({
        ...prev,
        fileUrl: data.fileUrl,
        fileType: data.fileType === 'pdf' ? 'pdf' : 'image',
        fileName: data.fileName || file.name,
        title:
          prev.title.trim() ||
          file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
      }));
      showToast('রুটিন ফাইল আপলোড সম্পন্ন হয়েছে! এবার Publish Routine চাপুন।');
    } catch {
      showToast('রুটিন ফাইল আপলোডে নেটওয়ার্ক ত্রুটি হয়েছে।');
    } finally {
      setUploadingRoutineFile(false);
    }
  };

  const handleCreateRoutine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routineForm.title.trim() || !routineForm.fileUrl.trim()) {
      showToast('রুটিনের শিরোনাম লিখুন এবং ছবি বা PDF ফাইল আপলোড করুন।');
      return;
    }
    setSavingRoutine(true);
    try {
      const matchedCourse = courses.find((c) => c.id === routineForm.courseId);
      const res = await fetch('/api/routines', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          title: routineForm.title.trim(),
          category: routineForm.category,
          courseId: routineForm.courseId || undefined,
          courseTitle: matchedCourse?.title || undefined,
          description: routineForm.description.trim() || undefined,
          fileUrl: routineForm.fileUrl,
          fileType: routineForm.fileType,
          fileName: routineForm.fileName || 'routine',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.routine) {
        showToast(data.error || 'রুটিন প্রকাশ করা যায়নি।');
        return;
      }
      setRoutineForm({
        title: '',
        category: 'CLASS_ROUTINE',
        courseId: '',
        description: '',
        fileUrl: '',
        fileType: 'image',
        fileName: '',
      });
      await refreshRoutines();
      showToast('নতুন রুটিন প্রকাশিত হয়েছে এবং সকল শিক্ষার্থীর প্রোফাইলে নোটিফিকেশন পাঠানো হয়েছে!');
    } finally {
      setSavingRoutine(false);
    }
  };

  const handleDeleteRoutine = async (id: string) => {
    setDeletingRoutineId(id);
    try {
      const res = await fetch(`/api/routines/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
      });
      if (res.ok) {
        setConfirmDeleteRoutineId(null);
        await refreshRoutines();
        showToast('রুটিন মুছে ফেলা হয়েছে।');
      } else {
        showToast('রুটিন মুছতে সমস্যা হয়েছে।');
      }
    } finally {
      setDeletingRoutineId(null);
    }
  };

  const handleApproveAdminEmail = async (emailInput?: string, roleOverride?: AdminRole) => {
    const clean = (emailInput ?? newApprovedEmail).trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      showToast('সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }
    const roleToAssign = roleOverride || newApprovedRole;
    setAccessBusyEmail(clean);
    try {
      const res = await fetch('/api/admin/auth/approve-email', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ email: clean, role: roleToAssign }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'ইমেইল অনুমোদন করা যায়নি।');
        return;
      }
      setAdminAccessControl({
        primaryEmail: data.primaryEmail || adminAccessControl.primaryEmail,
        approvedEmails: Array.isArray(data.approvedEmails) ? data.approvedEmails : [],
        adminRoles: data.adminRoles && typeof data.adminRoles === 'object' ? data.adminRoles : {},
        blockedEmails: Array.isArray(data.blockedEmails) ? data.blockedEmails : [],
        accessRequests: Array.isArray(data.accessRequests) ? data.accessRequests : [],
      });
      if (!emailInput) setNewApprovedEmail('');
      showToast(
        `${clean} (${roleToAssign === 'QR_SCANNER' ? 'QR Scanner Only' : 'Full Admin'}) হিসেবে অনুমোদিত হয়েছে।`
      );
    } finally {
      setAccessBusyEmail(null);
    }
  };

  const handleChangeAdminRole = async (email: string, nextRole: AdminRole) => {
    const clean = email.trim().toLowerCase();
    setAccessBusyEmail(clean);
    try {
      const res = await fetch('/api/admin/auth/access-role', {
        method: 'PATCH',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ email: clean, role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'রোল পরিবর্তন করা যায়নি।');
        return;
      }
      setAdminAccessControl({
        primaryEmail: data.primaryEmail || adminAccessControl.primaryEmail,
        approvedEmails: Array.isArray(data.approvedEmails) ? data.approvedEmails : [],
        adminRoles: data.adminRoles && typeof data.adminRoles === 'object' ? data.adminRoles : {},
        blockedEmails: Array.isArray(data.blockedEmails) ? data.blockedEmails : [],
        accessRequests: Array.isArray(data.accessRequests) ? data.accessRequests : [],
      });
      showToast(
        `${clean}-এর পারমিশন "${nextRole === 'QR_SCANNER' ? 'QR Scanner Only' : 'Full Admin'}" সেট করা হয়েছে।`
      );
    } finally {
      setAccessBusyEmail(null);
    }
  };

  const handleBlockAdminEmail = async (email: string) => {
    const clean = email.trim().toLowerCase();
    setAccessBusyEmail(clean);
    try {
      const res = await fetch('/api/admin/auth/block-email', {
        method: 'POST',
        headers: getAdminHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({ email: clean }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'ইমেইল ব্লক করা যায়নি।');
        return;
      }
      setAdminAccessControl({
        primaryEmail: data.primaryEmail || adminAccessControl.primaryEmail,
        approvedEmails: Array.isArray(data.approvedEmails) ? data.approvedEmails : [],
        adminRoles: data.adminRoles && typeof data.adminRoles === 'object' ? data.adminRoles : {},
        blockedEmails: Array.isArray(data.blockedEmails) ? data.blockedEmails : [],
        accessRequests: Array.isArray(data.accessRequests) ? data.accessRequests : [],
      });
      showToast(`${clean} তাৎক্ষণিকভাবে ব্লক করা হয়েছে।`);
    } finally {
      setAccessBusyEmail(null);
    }
  };

  const handleRemoveAdminAccess = async (email: string) => {
    const clean = email.trim().toLowerCase();
    setAccessBusyEmail(clean);
    try {
      const res = await fetch(`/api/admin/auth/access-email?email=${encodeURIComponent(clean)}`, {
        method: 'DELETE',
        headers: getAdminHeaders(false),
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'এন্ট্রি রিমুভ করা যায়নি।');
        return;
      }
      setAdminAccessControl({
        primaryEmail: data.primaryEmail || adminAccessControl.primaryEmail,
        approvedEmails: Array.isArray(data.approvedEmails) ? data.approvedEmails : [],
        adminRoles: data.adminRoles && typeof data.adminRoles === 'object' ? data.adminRoles : {},
        blockedEmails: Array.isArray(data.blockedEmails) ? data.blockedEmails : [],
        accessRequests: Array.isArray(data.accessRequests) ? data.accessRequests : [],
      });
      showToast(`${clean} তালিকা থেকে সরানো হয়েছে।`);
    } finally {
      setAccessBusyEmail(null);
    }
  };

  if (authLoading) return <div className="flex items-center justify-center h-screen bg-slate-50 dark:bg-slate-950"><Loader2 className="w-10 h-10 text-blue-600 animate-spin" /></div>;

  if (!user || !isAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <Navbar />
        <main className="flex-1 flex flex-col items-center justify-center p-8">
           <div className="bg-white dark:bg-slate-900 p-10 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 text-center max-w-md w-full">
              <div className="w-16 h-16 bg-red-50 dark:bg-red-950/50 text-red-500 dark:text-red-400 rounded-2xl flex items-center justify-center mx-auto mb-6">
                 <ShieldAlert className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white mb-2 tracking-tight">Access Denied</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mb-6">Administrator authentication is required to enter this console.</p>
              <button onClick={() => navigate('/')} className="bg-blue-600 text-white w-full py-3.5 px-6 rounded-xl font-semibold hover:bg-blue-500 transition-all text-sm">Return Home</button>
           </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans">
      <Navbar />
      
      <main className="flex-1 max-w-7xl mx-auto w-full p-4 md:p-8">
        {/* Statistics Cards (Hidden for QR-Scanner-only staff) */}
        {!isQrOnlyAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 mb-8">
           <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-5 group hover:border-blue-600 transition-all">
              <div className="w-14 h-14 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                 <GraduationCap size={28} />
              </div>
              <div>
                 <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">{courses.length}</p>
                 <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mt-0.5">Total Courses</p>
              </div>
           </div>
           
           <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-5 group hover:border-purple-600 transition-all">
              <div className="w-14 h-14 bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                 <Users size={28} />
              </div>
              <div>
                 <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">{students.length}</p>
                 <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mt-0.5">Unique Students</p>
              </div>
           </div>
           
           <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-5 group hover:border-emerald-600 transition-all">
              <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-2xl flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                 <User size={28} />
              </div>
              <div>
                 <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums">{mentors.length}</p>
                 <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mt-0.5">Experts &amp; Mentors</p>
              </div>
           </div>
        </div>
        )}

        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
              {isQrOnlyAdmin ? 'Student ID QR Verification' : 'Admin Console'}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 font-semibold tracking-wider text-xs mt-1">
              {isQrOnlyAdmin
                ? 'Authorized QR Scanner Access Only'
                : 'Platform Management & Operations'}
            </p>
          </div>
          {!isQrOnlyAdmin && (
          <div className="flex gap-2">
            {activeTab === 'courses' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCategoryLogoModal(true)}
                  className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-4 py-3 rounded-xl font-bold hover:border-blue-500 transition-all text-xs tracking-wide whitespace-nowrap shrink-0"
                >
                  <ImageIcon size={15} className="text-blue-600 dark:text-blue-400" /> Folder &amp; Category Logos
                </button>
                <button
                  onClick={() =>
                    setEditingItem({
                      title: '',
                      category:
                        adminCourseCategoryFilter !== 'ALL'
                          ? adminCourseCategoryFilter
                          : 'HSC_SCIENCE',
                      price: adminCourseFolderFilter === 'PAID' ? '500' : '0',
                      originalPrice: '',
                      discountPercent: null,
                      courseType: adminCourseFolderFilter === 'PAID' ? 'PAID' : 'FREE',
                      duration: '0',
                      color: 'blue',
                      description: '',
                      imageUrl: '',
                      fbGroupUrl: '',
                      telegramGroupUrl: '',
                      isRecentAnnounced: true,
                      instructorIds: [],
                    })
                  }
                  className="flex items-center gap-2 bg-blue-600 text-white px-5 py-3 rounded-xl font-bold hover:bg-blue-700 transition-all text-xs tracking-wide whitespace-nowrap shrink-0"
                >
                  <Plus size={15} /> New Course
                </button>
              </div>
            )}
            {activeTab === 'mentors' && (
              <button onClick={() => setEditingItem({ name: '', role: '', bio: '', specialties: [], imageUrl: '' })} className="flex items-center gap-2 bg-slate-900 dark:bg-blue-600 text-white px-5 py-3 rounded-xl font-bold hover:bg-slate-800 dark:hover:bg-blue-700 transition-all text-xs tracking-wide whitespace-nowrap shrink-0">
                <Users size={15} /> New Mentor
              </button>
            )}
          </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex overflow-x-auto no-scrollbar gap-1.5 mb-6 bg-white/90 dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800">
           {(isQrOnlyAdmin
             ? [{ id: 'qr_scanner', icon: QrCode, label: 'QR Code Scanner' }]
             : [
                 { id: 'courses', icon: GraduationCap, label: 'Courses' },
                 {
                   id: 'exams',
                   icon: Award,
                   label: 'Exams & Merit',
                   badge: adminExamsList.length,
                 },
                 {
                   id: 'mentors',
                   icon: User,
                   label: 'Mentors',
                   badge: mentorApplications.filter((a) => a.status === 'PENDING').length,
                 },
                 {
                   id: 'routines',
                   icon: CalendarDays,
                   label: 'Routines',
                   badge: routinesList.length,
                 },
                 {
                   id: 'payments',
                   icon: CreditCard,
                   label: 'Payments',
                   badge: groupVerifications.filter((g) => g.groupVerificationStatus === 'SUBMITTED').length,
                 },
                 {
                   id: 'shop',
                   icon: ShoppingBag,
                   label: 'Book Shop',
                   badge: pendingShopOrdersCount,
                 },
                 {
                   id: 'coupons',
                   icon: Tag,
                   label: 'Coupons',
                   badge: couponsEnabled ? couponsList.filter((c) => c.isActive).length : 0,
                 },
                 { id: 'students', icon: Users, label: 'Students' },
                 { id: 'qr_scanner', icon: QrCode, label: 'QR Scanner' },
                 { id: 'settings', icon: Settings, label: 'Settings' },
               ]
           ).map((tab) => (
             <button 
               key={tab.id}
               onClick={() => {
                 setActiveTab(tab.id as any);
                 if (tab.id === 'exams') refreshAdminExams();
               }}
               className={`flex items-center gap-2.5 px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs tracking-wide transition-all whitespace-nowrap shrink-0 ${activeTab === tab.id ? 'bg-slate-900 dark:bg-blue-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
             >
               <tab.icon size={14} />
               {tab.label}
               {typeof tab.badge === 'number' && tab.badge > 0 && (
                 <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-bold leading-none tabular-nums">
                   {tab.badge}
                 </span>
               )}
             </button>
           ))}
        </div>

        {adminToast && (
          <div className="mb-6 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 px-5 py-3.5 rounded-2xl text-xs font-bold flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{adminToast}</span>
            </div>
            <button
              type="button"
              onClick={() => setAdminToast(null)}
              className="text-emerald-700 dark:text-emerald-300 hover:opacity-75"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Content Area */}
        <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden min-h-[500px]">
           {activeTab === 'qr_scanner' && (
             <AdminQrScannerPanel adminToken={adminToken} />
           )}

           {!isQrOnlyAdmin && activeTab === 'courses' && (() => {
             const freeCount = courses.filter((c) => getCourseFolderType(c) === 'FREE').length;
             const paidCount = courses.filter((c) => getCourseFolderType(c) === 'PAID').length;
             const visibleCourses = courses.filter((c) => {
               const matchesFolder =
                 adminCourseFolderFilter === 'ALL' ||
                 getCourseFolderType(c) === adminCourseFolderFilter;
               const matchesCategory =
                 adminCourseCategoryFilter === 'ALL' ||
                 resolveCourseCategoryId(c.category) === adminCourseCategoryFilter;
               return matchesFolder && matchesCategory;
             });

             return (
             <div>
                {/* Course Folders Filter Bar */}
                <div className="px-6 sm:px-8 py-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-2 text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      <FolderOpen size={15} className="text-blue-600 dark:text-blue-400" />
                      <span>Course Folders &amp; Categories:</span>
                    </div>
                    <select
                      value={adminCourseCategoryFilter}
                      onChange={(e) => setAdminCourseCategoryFilter(e.target.value as 'ALL' | CourseCategoryId)}
                      aria-label="Filter courses by class category"
                      className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-600"
                    >
                      <option value="ALL">All Class Categories</option>
                      {COURSE_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.enLabel} — {cat.bnLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: 'ALL' as const, label: `All Courses (${courses.length})` },
                      { id: 'FREE' as const, label: `FREE COURSE (${freeCount})` },
                      { id: 'PAID' as const, label: `PAID COURSE (${paidCount})` },
                    ].map((folderTab) => (
                      <button
                        key={folderTab.id}
                        type="button"
                        onClick={() => setAdminCourseFolderFilter(folderTab.id)}
                        className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                          adminCourseFolderFilter === folderTab.id
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {folderTab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {visibleCourses.length === 0 ? (
                  <div className="p-14 text-center">
                    <FolderOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                    <p className="text-sm font-bold text-slate-500 dark:text-slate-400">
                      এই ফোল্ডারে এখনো কোনো কোর্স যোগ করা হয়নি।
                    </p>
                  </div>
                ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleCourses.map(course => {
                  const folderType = getCourseFolderType(course);
                  const discount = getCourseDiscountMeta(course);
                  return (
                  <div key={course.id} className="p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors gap-6">
                     <div className="flex items-center gap-6 flex-1 min-w-0">
                        <div className="w-24 aspect-[16/10] bg-white dark:bg-slate-900 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 relative shrink-0 p-1.5 flex items-center justify-center">
                           {course.imageUrl ? <img src={course.imageUrl} alt={course.title} referrerPolicy="no-referrer" className="max-w-full max-h-full w-auto h-auto object-contain" /> : <ImageIcon className="w-6 h-6 text-slate-300" />}
                        </div>
                        <div className="min-w-0">
                           <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight truncate">{course.title}</h3>
                           <p className="text-[11px] font-bold text-slate-400 mt-1 tabular-nums flex flex-wrap items-center gap-x-1.5">
                             <span className={folderType === 'FREE' ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'}>
                               {folderType === 'FREE' ? 'FREE COURSE' : 'PAID COURSE'}
                             </span>
                             <span>·</span>
                             <span className="text-slate-600 dark:text-slate-300">{formatCourseCategoryBadge(course.category)}</span>
                             <span>·</span>
                             {folderType === 'FREE' ? (
                               <span>ফ্রি</span>
                             ) : (
                               <span className="inline-flex items-center gap-1.5">
                                 {discount.hasDiscount && discount.originalPrice > 0 && (
                                   <span className="line-through text-slate-400 dark:text-slate-500 font-semibold">
                                     ৳{discount.originalPrice}
                                   </span>
                                 )}
                                 <span className="text-slate-900 dark:text-white font-extrabold">
                                   ৳{course.price}
                                 </span>
                                 {discount.hasDiscount && discount.discountPercent > 0 && (
                                   <span className="text-rose-600 dark:text-rose-400 font-extrabold">
                                     ({discount.discountPercent}% OFF)
                                   </span>
                                 )}
                               </span>
                             )}
                             <span>·</span>
                             <span className="text-blue-600 dark:text-blue-400">
                               {lessonCounts[course.id] || 0} Classes
                             </span>
                           </p>
                        </div>
                     </div>
                     <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => setCurriculumCourse(course)}
                          className="flex items-center gap-2 px-4 py-3 bg-blue-600 text-white rounded-xl font-bold text-xs hover:bg-blue-700 transition-all whitespace-nowrap shrink-0"
                        >
                          <PlayCircle size={15} /> বিষয়, ক্লাস ও EXTRA ({lessonCounts[course.id] || 0})
                        </button>
                        <button
                          onClick={() => setExamCourse(course)}
                          className="flex items-center gap-2 px-4 py-3 bg-indigo-600 text-white rounded-xl font-bold text-xs hover:bg-indigo-700 transition-all whitespace-nowrap shrink-0"
                        >
                          <Award size={15} /> পরীক্ষা / MCQ
                        </button>
                        <button onClick={() => setEditingItem({ ...course, courseType: getCourseFolderType(course) })} className="p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-300 hover:text-blue-600 transition-all" title="Edit Course"><Edit size={16} /></button>
                        {confirmDeleteCourseId === course.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={async () => {
                                const nextCourses = courses.filter(c => c.id !== course.id);
                                setCourses(nextCourses);
                                saveData('restored_courses', nextCourses);
                                setConfirmDeleteCourseId(null);
                                try {
                                  const res = await fetch(
                                    `/api/courses/catalog/${encodeURIComponent(course.id)}`,
                                    {
                                      method: 'DELETE',
                                      headers: getAdminHeaders(true),
                                      credentials: 'same-origin',
                                      body: JSON.stringify({ remainingCourses: nextCourses }),
                                    }
                                  );
                                  if (res.ok) {
                                    const data = await res.json().catch(() => null);
                                    if (Array.isArray(data?.courses)) {
                                      setCourses(data.courses);
                                      saveData('restored_courses', data.courses);
                                    }
                                  } else {
                                    await pushServerCatalog({ courses: nextCourses });
                                  }
                                } catch {
                                  await pushServerCatalog({ courses: nextCourses });
                                }
                                window.dispatchEvent(new Event('uop-courses-updated'));
                                showToast('কোর্সটি স্থায়ীভাবে ডিলিট হয়েছে।');
                              }}
                              className="px-4 py-3 bg-red-600 text-white rounded-xl font-bold text-xs hover:bg-red-700"
                            >
                              Confirm Delete
                            </button>
                            <button
                              onClick={() => setConfirmDeleteCourseId(null)}
                              className="px-4 py-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteCourseId(course.id)}
                            className="p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-300 hover:text-red-500 transition-all"
                            title="Delete Course"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                     </div>
                  </div>
                  );
                })}
                </div>
                )}
             </div>
             );
           })()}

           {activeTab === 'exams' && (() => {
             const filteredExams = adminExamsList.filter((ex) => {
               const courseMatch =
                 adminExamCourseFilter === 'ALL' ? true : ex.courseId === adminExamCourseFilter;
               const modeMatch =
                 adminExamModeFilter === 'ALL' ? true : ex.mode === adminExamModeFilter;
               return courseMatch && modeMatch;
             });
             const selectedFilterCourse =
               adminExamCourseFilter !== 'ALL'
                 ? courses.find((c) => c.id === adminExamCourseFilter) || null
                 : null;

             return (
               <div>
                 <div className="px-6 sm:px-8 py-5 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 space-y-4">
                   <div className="flex flex-wrap items-center justify-between gap-4">
                     <div>
                       <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                         <Award size={18} className="text-indigo-600 dark:text-indigo-400" />
                         <span>Exams, Offline Result Upload &amp; Merit List PDF Export</span>
                       </h3>
                       <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                         সব কোর্সের Live, Offline ও Practice পরীক্ষার রেজাল্ট আপলোড, সাবমিশন সংখ্যা এবং Sorted Merit List PDF আকারে ডাউনলোড করুন।
                       </p>
                     </div>

                     <div className="flex flex-wrap items-center gap-2.5">
                       <select
                         value={adminExamCourseFilter}
                         onChange={(e) => setAdminExamCourseFilter(e.target.value)}
                         className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                         aria-label="Filter exams by course"
                       >
                         <option value="ALL">All Courses ({adminExamsList.length} Exams)</option>
                         {courses.map((c) => (
                           <option key={c.id} value={c.id}>
                             {c.title}
                           </option>
                         ))}
                       </select>

                       {courses.length > 0 && (
                         <button
                           type="button"
                           onClick={() => {
                             const targetCourse = selectedFilterCourse || courses[0];
                             setExamModalInitialMode('OFFLINE');
                             setExamModalOfflineTargetId(null);
                             setExamCourse(targetCourse);
                           }}
                           className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold transition-colors flex items-center gap-1.5"
                         >
                           <FileSpreadsheet size={14} /> + New Offline Exam
                         </button>
                       )}

                       {selectedFilterCourse && (
                         <button
                           type="button"
                           onClick={() => {
                             setExamModalInitialMode('LIVE');
                             setExamModalOfflineTargetId(null);
                             setExamCourse(selectedFilterCourse);
                           }}
                           className="px-4 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-colors flex items-center gap-1.5"
                         >
                           <Plus size={14} /> Manage / Add Exam
                         </button>
                       )}

                       <button
                         type="button"
                         onClick={refreshAdminExams}
                         disabled={loadingAdminExams}
                         className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 disabled:opacity-60"
                       >
                         {loadingAdminExams && <Loader2 size={13} className="animate-spin" />}
                         Refresh
                       </button>
                     </div>
                   </div>

                   {/* Mode Filter Pills */}
                   <div className="flex flex-wrap items-center gap-2">
                     {(
                       [
                         { id: 'ALL', label: 'All Exams' },
                         { id: 'OFFLINE', label: 'Offline Exam Results' },
                         { id: 'LIVE', label: 'Live Exams' },
                         { id: 'PRACTICE', label: 'Practice Exams' },
                       ] as const
                     ).map((tab) => {
                       const count =
                         tab.id === 'ALL'
                           ? adminExamsList.length
                           : adminExamsList.filter((e) => e.mode === tab.id).length;
                       return (
                         <button
                           key={tab.id}
                           type="button"
                           onClick={() => setAdminExamModeFilter(tab.id)}
                           className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                             adminExamModeFilter === tab.id
                               ? tab.id === 'OFFLINE'
                                 ? 'bg-emerald-600 text-white'
                                 : 'bg-slate-900 dark:bg-blue-600 text-white'
                               : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                           }`}
                         >
                           {tab.label} ({count})
                         </button>
                       );
                     })}
                   </div>
                 </div>

                 {loadingAdminExams && adminExamsList.length === 0 ? (
                   <div className="p-16 text-center">
                     <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mx-auto mb-3" />
                     <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                       পরীক্ষার তালিকা লোড হচ্ছে...
                     </p>
                   </div>
                 ) : filteredExams.length === 0 ? (
                   <div className="p-14 text-center">
                     <Award className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                     <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                       এই ফিল্টারে কোনো পরীক্ষা পাওয়া যায়নি।
                     </p>
                     <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                       Courses ট্যাব থেকে যেকোনো কোর্সের &ldquo;পরীক্ষা / MCQ&rdquo; বাটনে ক্লিক করে নতুন Live, Offline বা Practice পরীক্ষা তৈরি করুন।
                     </p>
                   </div>
                 ) : (
                   <div className="divide-y divide-slate-100 dark:divide-slate-800">
                     {filteredExams.map((ex) => {
                       const matchedCourse = courses.find((c) => c.id === ex.courseId);
                       const courseTitle = matchedCourse?.title || ex.courseId;
                       const isExporting = exportingMeritExamId === ex.id;

                       return (
                         <div
                           key={ex.id}
                           className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                         >
                           <div className="min-w-0 flex-1 space-y-2">
                             <div className="flex flex-wrap items-center gap-2">
                               <span
                                 className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                                   ex.mode === 'LIVE'
                                     ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                                     : ex.mode === 'OFFLINE'
                                     ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                     : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                                 }`}
                               >
                                 {ex.mode === 'LIVE'
                                   ? 'LIVE EXAM'
                                   : ex.mode === 'OFFLINE'
                                   ? 'OFFLINE EXAM'
                                   : 'PRACTICE'}
                               </span>
                               <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold truncate max-w-[260px]">
                                 {courseTitle}
                               </span>
                               {ex.mode === 'LIVE' && (
                                 <span
                                   className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold ${
                                     ex.meritPublished
                                       ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                       : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                   }`}
                                 >
                                   {ex.meritPublished ? 'Merit Published' : 'Result Locked Until Publish'}
                                 </span>
                               )}
                               {ex.mode === 'OFFLINE' && (
                                 <span
                                   className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold ${
                                     ex.offlinePublished || ex.submissionCount > 0
                                       ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                       : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                                   }`}
                                 >
                                   {ex.offlinePublished || ex.submissionCount > 0
                                     ? 'Offline Merit Published'
                                     : 'Pending Result Entry'}
                                 </span>
                               )}
                             </div>

                             <h4 className="text-base sm:text-lg font-black text-slate-900 dark:text-white tracking-tight">
                               {ex.title}
                             </h4>

                             <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                               <span>প্রশ্ন: {ex.questionCount} টি</span>
                               <span>·</span>
                               <span>পূর্ণমান: {ex.totalMarks}</span>
                               {ex.mode !== 'OFFLINE' && (
                                 <>
                                   <span>·</span>
                                   <span>সময়: {ex.durationMinutes} মিনিট</span>
                                 </>
                               )}
                               <span>·</span>
                               <span className="text-indigo-600 dark:text-indigo-400">
                                 অংশগ্রহণকারী: {ex.submissionCount} জন
                               </span>
                               {ex.resultPublishAt && (
                                 <>
                                   <span>·</span>
                                   <span>
                                     পাবলিশ:{' '}
                                     {new Date(ex.resultPublishAt).toLocaleString('bn-BD', {
                                       dateStyle: 'medium',
                                       timeStyle: 'short',
                                     })}
                                   </span>
                                 </>
                               )}
                             </div>
                           </div>

                           <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                             {ex.mode === 'OFFLINE' && (
                               <button
                                 type="button"
                                 onClick={() => {
                                   const targetCourseObj = matchedCourse || {
                                     id: ex.courseId,
                                     title: courseTitle,
                                     category: 'SCIENCE',
                                     duration: '',
                                     price: '0',
                                     color: 'blue',
                                   };
                                   setExamModalInitialMode('OFFLINE');
                                   setExamModalOfflineTargetId(ex.id);
                                   setExamCourse(targetCourseObj);
                                 }}
                                 className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition-colors whitespace-nowrap"
                               >
                                 <Upload size={14} /> Upload / Import Results
                               </button>
                             )}

                             <button
                               type="button"
                               onClick={() => handleExportSortedMeritPdf(ex)}
                               disabled={isExporting || ex.submissionCount === 0}
                               className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-blue-600 text-white text-xs font-extrabold hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                             >
                               {isExporting ? (
                                 <Loader2 size={14} className="animate-spin" />
                               ) : (
                                 <Download size={14} />
                               )}
                               {isExporting ? 'Generating PDF...' : 'Export Merit List PDF'}
                             </button>

                             <button
                               type="button"
                               onClick={() => {
                                 setExamModalInitialMode(ex.mode);
                                 setExamModalOfflineTargetId(null);
                                 if (matchedCourse) {
                                   setExamCourse(matchedCourse);
                                 } else {
                                   setExamCourse({
                                     id: ex.courseId,
                                     title: courseTitle,
                                     category: 'SCIENCE',
                                     duration: '',
                                     price: '0',
                                     color: 'blue',
                                   });
                                 }
                               }}
                               className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                             >
                               <Edit size={14} /> Manage Exam
                             </button>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 )}
               </div>
             );
           })()}

           {activeTab === 'mentors' && (
             <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {/* Incoming Mentor Applications */}
                <div className="p-6 md:p-8 bg-slate-50/70 dark:bg-slate-950/40">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <div>
                      <h3 className="text-lg font-black text-slate-900 dark:text-white uppercase italic tracking-tight">
                        Mentor Applications ({mentorApplications.length})
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Public &ldquo;Apply as Mentor&rdquo; submissions appear here for approval or review.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={refreshMentorApplications}
                      className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      Refresh
                    </button>
                  </div>

                  {mentorApplications.length === 0 ? (
                    <div className="text-center py-8 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-400">
                      No mentor applications submitted yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {mentorApplications.map((app) => (
                        <div
                          key={app.id}
                          className="p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="flex items-start gap-4 min-w-0">
                            <img
                              src={
                                app.imageUrl ||
                                `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                                  app.name
                                )}`
                              }
                              alt={app.name}
                              className="w-14 h-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="font-black text-slate-900 dark:text-white text-sm">
                                  {app.name}
                                </h4>
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                    app.status === 'APPROVED'
                                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                      : app.status === 'REJECTED'
                                      ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                  }`}
                                >
                                  {app.status}
                                </span>
                                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                                  {app.role}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300">
                                {app.email} · {app.phone} · {app.affiliation}
                                {app.experience ? ` · ${app.experience}` : ''}
                              </p>
                              {app.specialties?.length > 0 && (
                                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  Specialties: {app.specialties.join(', ')}
                                </p>
                              )}
                              <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                                {app.bio}
                              </p>
                              {Array.isArray(app.classes) && app.classes.length > 0 && (
                                <div className="pt-2 space-y-1.5">
                                  <p className="text-[11px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">
                                    Submitted Demo Classes ({app.classes.length})
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {app.classes.map((cls, cIdx) => (
                                      <button
                                        key={cls.id || cIdx}
                                        type="button"
                                        onClick={() =>
                                          setPreviewMentorClass({
                                            mentorName: app.name,
                                            cls,
                                          })
                                        }
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-blue-500 transition-colors"
                                      >
                                        <PlayCircle size={14} className="text-blue-600 dark:text-blue-400 shrink-0" />
                                        <span className="truncate max-w-[200px]">{cls.title}</span>
                                        {cls.subject && (
                                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                            ({cls.subject})
                                          </span>
                                        )}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setSelectedMentorApp(app)}
                              className="px-4 py-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 rounded-xl text-xs font-bold flex items-center gap-1.5 hover:bg-blue-600 hover:text-white transition-colors"
                            >
                              <Eye size={14} /> View Full Details
                            </button>
                            {app.status === 'PENDING' && (
                              <>
                                <button
                                  type="button"
                                  disabled={processingAppId === app.id}
                                  onClick={() => handleApproveMentorApplication(app)}
                                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
                                >
                                  <CheckCircle2 size={14} /> Approve &amp; Publish
                                </button>
                                <button
                                  type="button"
                                  disabled={processingAppId === app.id}
                                  onClick={() => handleRejectMentorApplication(app.id)}
                                  className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {confirmDeleteAppId === app.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={processingAppId === app.id}
                                  onClick={() => handleDeleteMentorApplication(app.id)}
                                  className="px-3.5 py-2.5 bg-red-600 text-white rounded-xl text-xs font-bold"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAppId(null)}
                                  className="px-3 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAppId(app.id)}
                                className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-400 hover:text-red-500"
                                title="Delete application"
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Published Mentors List (Serial Order Control) */}
                <div className="px-6 pt-5 pb-3 md:px-8 flex items-center justify-between gap-3">
                  <h3 className="text-xs font-extrabold text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                    Published Mentors ({mentors.length}) — সিরিয়াল পরিবর্তন করতে তীর (↑/↓) চাপুন
                  </h3>
                </div>
                {mentors.map((mentor, idx) => (
                  <div key={mentor.id} className="p-5 md:p-6 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors gap-4">
                     <div className="flex items-center gap-4 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <img src={mentor.imageUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${mentor.name}`} alt={mentor.name} className="w-12 h-12 md:w-14 md:h-14 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 object-cover object-top shrink-0" />
                        <div className="min-w-0">
                           <h4 className="font-bold text-slate-900 dark:text-white text-sm md:text-base leading-tight truncate">{mentor.name}</h4>
                           <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mt-0.5 truncate">
                             {mentor.role}
                             {mentor.affiliation && mentor.affiliation !== 'Unknown Of Physics Faculty' ? ` · ${mentor.affiliation}` : ''}
                             {Array.isArray(mentor.classes) && mentor.classes.length > 0
                               ? ` · ${mentor.classes.length} Demo Classes`
                               : ''}
                           </p>
                        </div>
                     </div>
                     <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveMentor(idx, 'up')}
                          className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-35 transition-all"
                          title="উপরে তুলুন (Move Up)"
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === mentors.length - 1}
                          onClick={() => handleMoveMentor(idx, 'down')}
                          className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-35 transition-all"
                          title="নিচে নামান (Move Down)"
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button type="button" onClick={() => setEditingItem(mentor)} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-all" title="Edit Mentor"><Edit size={15} /></button>
                        {confirmDeleteMentorId === mentor.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMentor(mentor.id)}
                              className="px-3.5 py-2.5 bg-red-600 text-white rounded-xl font-bold text-xs hover:bg-red-700"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMentorId(null)}
                              className="px-3 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setConfirmDeleteMentorId(mentor.id)} className="p-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-300 hover:text-red-500 transition-all" title="Delete Mentor"><Trash2 size={15} /></button>
                        )}
                     </div>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'routines' && (
              <div className="p-6 sm:p-10 space-y-8">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
                      <CalendarDays className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                      Class &amp; Exam Routine Manager
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                      ছবি (PNG/JPG/WebP) বা PDF রুটিন আপলোড করুন। আপলোড করার সাথে সাথে সকল শিক্ষার্থীর প্রোফাইলে নোটিফিকেশন চলে যাবে এবং <span className="font-bold text-blue-600 dark:text-blue-400">/routine</span> পেজে দেখা যাবে।
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={refreshRoutines}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 self-start sm:self-auto"
                  >
                    Refresh
                  </button>
                </div>

                {/* Upload New Routine Form */}
                <form
                  onSubmit={handleCreateRoutine}
                  className="p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-5"
                >
                  <h4 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Upload className="w-4 h-4 text-blue-600" />
                    নতুন রুটিন আপলোড করুন
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Routine Title *
                      </label>
                      <input
                        type="text"
                        required
                        value={routineForm.title}
                        onChange={(e) => setRoutineForm((p) => ({ ...p, title: e.target.value }))}
                        placeholder="e.g. HSC 26 Science Master Routine"
                        className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Category
                      </label>
                      <select
                        value={routineForm.category}
                        onChange={(e) =>
                          setRoutineForm((p) => ({
                            ...p,
                            category: e.target.value as RoutineRecord['category'],
                          }))
                        }
                        className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                      >
                        <option value="CLASS_ROUTINE">Class Routine</option>
                        <option value="EXAM_ROUTINE">Exam Routine</option>
                        <option value="GENERAL">Academic Schedule</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                        Course / Batch (Optional)
                      </label>
                      <select
                        value={routineForm.courseId}
                        onChange={(e) => setRoutineForm((p) => ({ ...p, courseId: e.target.value }))}
                        className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                      >
                        <option value="">All Students (General Routine)</option>
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                      Notes / Schedule Summary (Optional)
                    </label>
                    <input
                      type="text"
                      value={routineForm.description}
                      onChange={(e) => setRoutineForm((p) => ({ ...p, description: e.target.value }))}
                      placeholder="যেমন: প্রতি শনি, সোম ও বুধ রাত ৮:০০ টায় লাইভ ক্লাস..."
                      className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-blue-300 dark:border-blue-800">
                    <div className="min-w-0">
                      <p className="text-xs font-black text-slate-900 dark:text-white">
                        {routineForm.fileUrl
                          ? `✓ ফাইল প্রস্তুত: ${routineForm.fileName}`
                          : 'রুটিনের ছবি (PNG/JPG/WebP) অথবা PDF ফাইল আপলোড করুন *'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        সর্বোচ্চ ৫০ MB পর্যন্ত ছবি বা PDF আপলোড করা যাবে
                      </p>
                    </div>
                    <label className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider cursor-pointer flex items-center justify-center gap-2 shrink-0">
                      {uploadingRoutineFile ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Upload className="w-4 h-4" />
                      )}
                      <span>{uploadingRoutineFile ? 'Uploading...' : 'Select File'}</span>
                      <input
                        type="file"
                        accept="image/*,.pdf,application/pdf"
                        className="hidden"
                        disabled={uploadingRoutineFile}
                        onChange={(e) => {
                          const picked = e.target.files?.[0];
                          e.target.value = '';
                          handleRoutineFileUpload(picked);
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingRoutine || uploadingRoutineFile || !routineForm.fileUrl}
                      className="px-7 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider flex items-center gap-2 transition-colors"
                    >
                      {savingRoutine ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      Publish Routine &amp; Notify Students
                    </button>
                  </div>
                </form>

                {/* Existing Routines List */}
                <div className="space-y-3">
                  <h4 className="text-sm font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                    Published Routines ({routinesList.length})
                  </h4>
                  {loadingRoutines ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
                    </div>
                  ) : routinesList.length === 0 ? (
                    <div className="py-12 text-center rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-400">
                      এখনো কোনো রুটিন আপলোড করা হয়নি।
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {routinesList.map((rt) => (
                        <div
                          key={rt.id}
                          className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4"
                        >
                          <div className="flex items-start gap-3.5 min-w-0">
                            {rt.fileType === 'image' ? (
                              <img
                                src={rt.fileUrl}
                                alt={rt.title}
                                className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                <FileText className="w-7 h-7" />
                              </div>
                            )}
                            <div className="min-w-0 space-y-1">
                              <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-black uppercase text-blue-600 dark:text-blue-400">
                                {rt.category}
                              </span>
                              <h5 className="font-black text-slate-900 dark:text-white text-sm truncate">
                                {rt.title}
                              </h5>
                              {rt.courseTitle && (
                                <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 truncate">
                                  {rt.courseTitle}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                {String(rt.createdAt).slice(0, 10)} · {rt.fileName}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0">
                            {confirmDeleteRoutineId === rt.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingRoutineId === rt.id}
                                  onClick={() => handleDeleteRoutine(rt.id)}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-[10px] font-black"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteRoutineId(null)}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-black"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRoutineId(rt.id)}
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500"
                                title="Delete Routine"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'students' && (() => {
              const cleanSearch = studentSearchQuery.trim().toLowerCase();
              const filteredStudents = cleanSearch
                ? students.filter((std) => {
                    const meta = std.user_metadata || {};
                    return (
                      String(meta.full_name || '').toLowerCase().includes(cleanSearch) ||
                      String(meta.studentId || '').toLowerCase().includes(cleanSearch) ||
                      String(meta.mobile || '').toLowerCase().includes(cleanSearch) ||
                      String(meta.userId || '').toLowerCase().includes(cleanSearch) ||
                      String(std.email || '').toLowerCase().includes(cleanSearch)
                    );
                  })
                : students;

              return (
              <div className="p-8 space-y-6">
                 <div className="flex flex-wrap justify-between items-center gap-4">
                    <div>
                       <h3 className="text-xl font-black text-slate-900 dark:text-white uppercase italic tracking-tighter">Student Management</h3>
                       <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Manage all registered &amp; offline learners</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowCreateStudentForm((v) => !v)}
                        className="px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center gap-2 shadow-sm"
                      >
                        <Plus size={14} /> {showCreateStudentForm ? 'Close Form' : 'Create Student ID'}
                      </button>

                      {confirmWipeStudents ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={wipingStudents}
                            onClick={handleWipeAllStudents}
                            className="px-5 py-3 bg-red-600 text-white rounded-xl font-black text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all"
                          >
                            {wipingStudents ? 'Wiping...' : 'Confirm Wipe All'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmWipeStudents(false)}
                            className="px-4 py-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-black text-[10px] uppercase tracking-widest"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button 
                          type="button"
                          onClick={() => setConfirmWipeStudents(true)}
                          className="px-6 py-3 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 rounded-xl font-black text-[10px] uppercase tracking-widest border border-red-100 dark:border-red-900 hover:bg-red-600 hover:text-white transition-all flex items-center gap-2"
                        >
                          <Trash2 size={14} /> Wipe All Data
                        </button>
                      )}
                    </div>
                 </div>

                 {/* Search Bar */}
                 <div className="relative">
                   <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                   <input
                     type="text"
                     value={studentSearchQuery}
                     onChange={(e) => setStudentSearchQuery(e.target.value)}
                     placeholder="নাম, রোল (UOP-...), মোবাইল নম্বর অথবা ইউজার আইডি দিয়ে খুঁজুন..."
                     className="w-full pl-11 pr-4 py-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                   />
                 </div>

                 {/* Admin Create Student ID (No Email / OTP Needed) */}
                 {showCreateStudentForm && (
                   <form
                     onSubmit={handleAdminCreateStudent}
                     className="p-6 rounded-3xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 space-y-4"
                   >
                     <div className="flex flex-wrap items-center justify-between gap-2">
                       <div>
                         <h4 className="text-sm font-black uppercase text-slate-900 dark:text-white">
                           Create New Student ID (Name &amp; Mobile Number Only)
                         </h4>
                         <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
                           ইমেইল বা OTP ছাড়াই স্টুডেন্ট আইডি তৈরি হবে। শিক্ষার্থী প্রথমবার লগইন পেজে নাম ও নম্বর দিলেই নিজেই পাসওয়ার্ড সেট করতে পারবেন।
                         </p>
                       </div>
                       <button
                         type="button"
                         onClick={() => setShowCreateStudentForm(false)}
                         className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                       >
                         Close
                       </button>
                     </div>

                     <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Student Full Name *</label>
                         <input
                           type="text"
                           required
                           value={createStudentForm.fullName}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, fullName: e.target.value }))}
                           placeholder="e.g. Arifur Rahman"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Mobile Number *</label>
                         <input
                           type="tel"
                           required
                           value={createStudentForm.phone}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, phone: e.target.value }))}
                           placeholder="017XXXXXXXX"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Class / Batch (Optional)</label>
                         <input
                           type="text"
                           value={createStudentForm.studentClass}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, studentClass: e.target.value }))}
                           placeholder="HSC 26 / SSC / Admission"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">School / College (Optional)</label>
                         <input
                           type="text"
                           value={createStudentForm.institute}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, institute: e.target.value }))}
                           placeholder="College / School Name"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Father&apos;s Name (Optional)</label>
                         <input
                           type="text"
                           value={createStudentForm.fatherName}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, fatherName: e.target.value }))}
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Parent Phone (Optional)</label>
                         <input
                           type="tel"
                           value={createStudentForm.parentPhone}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, parentPhone: e.target.value }))}
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="text-[10px] font-black uppercase text-slate-500">Email (Optional)</label>
                         <input
                           type="email"
                           value={createStudentForm.email}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, email: e.target.value }))}
                           placeholder="ঐচ্ছিক"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                       <div className="space-y-1 sm:col-span-2">
                         <label className="text-[10px] font-black uppercase text-slate-500">Address (Optional)</label>
                         <input
                           type="text"
                           value={createStudentForm.address}
                           onChange={(e) => setCreateStudentForm((p) => ({ ...p, address: e.target.value }))}
                           placeholder="বর্তমান ঠিকানা"
                           className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                         />
                       </div>
                     </div>

                     <div className="flex justify-end">
                       <button
                         type="submit"
                         disabled={creatingStudent}
                         className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
                       >
                         {creatingStudent ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                         Create Student ID
                       </button>
                     </div>
                   </form>
                 )}

                 {filteredStudents.length === 0 ? (
                   <div className="text-center py-14 bg-slate-50 dark:bg-slate-950/40 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-400">
                     No matching students found.
                   </div>
                 ) : (
                 <div className="grid grid-cols-1 gap-6">
                    {filteredStudents.map(std => {
                      const studentEnrollments = globalEnrollments.filter(e => e.user_id === std.id);
                      const isExpanded = expandedStudentId === std.id;

                      return (
                        <div key={std.id} className={`bg-slate-50 dark:bg-slate-950/40 rounded-[2.5rem] border transition-all overflow-hidden ${isExpanded ? 'border-blue-200 dark:border-blue-800 shadow-xl shadow-blue-50 dark:shadow-none ring-4 ring-blue-50/50 dark:ring-blue-900/20' : 'border-slate-100 dark:border-slate-800'}`}>
                           <div 
                             onClick={() => {
                               const nextId = isExpanded ? null : std.id;
                               setExpandedStudentId(nextId);
                               setAdminNewPassword('');
                               setAdminConfirmPassword('');
                               setManualEnrollCourseId('');
                               setManualEnrollPaidAmount('');
                               setManualEnrollReceipt('');
                               if (nextId) {
                                 void loadStudentExamResults(nextId);
                               } else {
                                 setEditingStudentId(null);
                               }
                             }}
                             className="p-8 flex flex-col md:flex-row items-start md:items-center gap-8 group cursor-pointer hover:bg-slate-100/50 dark:hover:bg-slate-800/40 transition-colors"
                           >
                              <div className="flex items-center gap-6 flex-1">
                                 <div className="relative">
                                   <img src={std.user_metadata?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${std.email}`} className="w-20 h-20 rounded-[1.5rem] border-4 border-white dark:border-slate-800 shadow-xl" />
                                   <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-blue-600 text-white rounded-lg flex items-center justify-center font-black text-[10px] shadow-lg">
                                      {studentEnrollments.length}
                                   </div>
                                 </div>
                                 <div className="flex-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 mb-1">
                                      <p className="text-[10px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest tabular-nums">{std.user_metadata?.studentId || 'NO ID'}</p>
                                      {std.user_metadata?.userId && (
                                        <span className="px-2 py-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                                          @{std.user_metadata.userId}
                                        </span>
                                      )}
                                      {std.user_metadata?.bloodGroup && (
                                        <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/60 text-[10px] font-black text-rose-700 dark:text-rose-300">
                                          {std.user_metadata.bloodGroup}
                                        </span>
                                      )}
                                      {std.user_metadata?.studentClass && (
                                        <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950/60 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                          {std.user_metadata.studentClass}
                                        </span>
                                      )}
                                      {std.user_metadata?.lockedIdentity && (
                                        <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-[10px] font-black text-amber-800 dark:text-amber-300">
                                          ID Locked
                                        </span>
                                      )}
                                    </div>
                                    <h4 className="text-xl font-black text-slate-900 dark:text-white uppercase italic leading-none group-hover:text-blue-600 transition-colors">{std.user_metadata?.full_name || 'Student'}</h4>
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-400 font-bold">
                                      {std.email && (
                                        <span className="flex items-center gap-1.5"><Mail size={12} /> {std.email}</span>
                                      )}
                                      {std.user_metadata?.mobile && (
                                        <span className="flex items-center gap-1.5 tabular-nums"><Phone size={12} /> {std.user_metadata.mobile}</span>
                                      )}
                                      {std.user_metadata?.institute && (
                                        <span className="flex items-center gap-1.5"><Building2 size={12} /> {std.user_metadata.institute}</span>
                                      )}
                                    </div>
                                 </div>
                              </div>

                              <div className="flex flex-wrap gap-3 w-full md:w-auto mt-4 md:mt-0" onClick={(e) => e.stopPropagation()}>
                                 <button 
                                   type="button"
                                   onClick={(e) => { e.stopPropagation(); void handleDownloadIdCard(std); }}
                                   disabled={!!downloading}
                                   className="flex-1 md:flex-none flex items-center justify-center gap-2 px-5 py-4 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-2xl font-black text-[10px] uppercase tracking-widest border border-slate-200 dark:border-slate-700 hover:bg-slate-900 hover:text-white transition-all disabled:opacity-50 shadow-sm"
                                 >
                                   {downloading === `id-${std.id}` ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
                                   2-Page ID Card
                                 </button>

                                 <button
                                   type="button"
                                   onClick={(e) => {
                                     e.stopPropagation();
                                     setExpandedStudentId(std.id);
                                     openStudentEditor(std);
                                     void loadStudentExamResults(std.id);
                                   }}
                                   className="flex items-center justify-center gap-2 px-4 py-4 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 rounded-2xl font-black text-[10px] uppercase tracking-widest border border-blue-200 dark:border-blue-800 hover:bg-blue-600 hover:text-white transition-all shadow-sm"
                                   title="Edit Student Information (including locked identity)"
                                 >
                                   <Edit size={15} /> Edit
                                 </button>

                                 {confirmDeleteStudentId === std.id ? (
                                   <div className="flex items-center gap-1.5">
                                     <button
                                       type="button"
                                       disabled={deletingStudentId === std.id}
                                       onClick={(e) => {
                                         e.stopPropagation();
                                         handleDeleteStudent(std.id);
                                       }}
                                       className="px-4 py-4 bg-red-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-red-700 disabled:opacity-50"
                                     >
                                       {deletingStudentId === std.id ? 'Deleting...' : 'Confirm Delete'}
                                     </button>
                                     <button
                                       type="button"
                                       onClick={(e) => {
                                         e.stopPropagation();
                                         setConfirmDeleteStudentId(null);
                                       }}
                                       className="px-4 py-4 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl font-black text-[10px] uppercase tracking-widest"
                                     >
                                       Cancel
                                     </button>
                                   </div>
                                 ) : (
                                   <button 
                                     type="button"
                                     onClick={(e) => {
                                       e.stopPropagation();
                                       setConfirmDeleteStudentId(std.id);
                                     }}
                                     className="p-4 bg-white dark:bg-slate-800 text-red-500 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/40 transition-all"
                                     title="Delete Student"
                                   >
                                     <Trash2 size={20} />
                                   </button>
                                 )}
                               </div>
                            </div>
                        {/* Detailed Student Dossier, Admin Editor, Exam Performance & Enrollment View */}
                        {isExpanded && (
                         <div className="bg-white dark:bg-slate-900 border-t border-blue-50 dark:border-slate-800 p-8 space-y-8 animate-in slide-in-from-top-4 duration-300">
                            {editingStudentId === std.id ? (
                              <form
                                onSubmit={(e) => void handleSaveAdminStudentEdit(e, std.id)}
                                className="p-6 rounded-2xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 space-y-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <h5 className="text-sm font-black uppercase text-slate-900 dark:text-white">
                                      Admin Edit Student Profile (Override Locked Fields)
                                    </h5>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                      Name, Father Name, Mother Name ও Parents Phone শিক্ষার্থী পরিবর্তন করতে পারে না; শুধুমাত্র অ্যাডমিন আপডেট করতে পারবেন।
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setEditingStudentId(null)}
                                    className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                                  >
                                    Cancel
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Student Name (Locked for student)</label>
                                    <input
                                      required
                                      value={studentEditForm.full_name}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, full_name: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Father&apos;s Name (Locked)</label>
                                    <input
                                      value={studentEditForm.fatherName}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, fatherName: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Mother&apos;s Name (Locked)</label>
                                    <input
                                      value={studentEditForm.motherName}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, motherName: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Parents Phone Number (Locked)</label>
                                    <input
                                      value={studentEditForm.parentPhone}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, parentPhone: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Student Mobile Number</label>
                                    <input
                                      value={studentEditForm.mobile}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, mobile: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Institute</label>
                                    <input
                                      value={studentEditForm.institute}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, institute: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Gender</label>
                                    <select
                                      value={studentEditForm.gender}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, gender: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    >
                                      <option value="">Select</option>
                                      <option value="Male">Male</option>
                                      <option value="Female">Female</option>
                                      <option value="Other">Other</option>
                                    </select>
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Blood Group</label>
                                    <input
                                      value={studentEditForm.bloodGroup}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, bloodGroup: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Class / Batch</label>
                                    <input
                                      value={studentEditForm.studentClass}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, studentClass: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1 sm:col-span-2">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Address</label>
                                    <input
                                      value={studentEditForm.address}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, address: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-500">Email</label>
                                    <input
                                      type="email"
                                      value={studentEditForm.email}
                                      onChange={(e) => setStudentEditForm({ ...studentEditForm, email: e.target.value })}
                                      className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                    />
                                  </div>
                                </div>

                                <div className="flex justify-end gap-2 pt-2">
                                  <button
                                    type="submit"
                                    disabled={savingStudentEdit}
                                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
                                  >
                                    {savingStudentEdit ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                                    Save Student Changes
                                  </button>
                                </div>
                              </form>
                            ) : (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Student Identity &amp; Dossier</h5>
                                <button
                                  type="button"
                                  onClick={() => openStudentEditor(std)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-bold hover:bg-blue-600 hover:text-white transition-colors"
                                >
                                  <Edit size={12} /> Edit Info / Locked Fields
                                </button>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs">
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Father Name</span>
                                  <span className="font-bold text-slate-900 dark:text-white">{std.user_metadata?.fatherName || 'Not set'}</span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Mother Name</span>
                                  <span className="font-bold text-slate-900 dark:text-white">{std.user_metadata?.motherName || 'Not set'}</span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Parent&apos;s Phone</span>
                                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">{std.user_metadata?.parentPhone || 'Not set'}</span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Student Mobile</span>
                                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">{std.user_metadata?.mobile || 'Not set'}</span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Institute</span>
                                  <span className="font-bold text-slate-900 dark:text-white">{std.user_metadata?.institute || 'Not set'}</span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Gender &amp; Blood Group</span>
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    {std.user_metadata?.gender || 'Not set'} · {std.user_metadata?.bloodGroup || 'N/A'}
                                  </span>
                                </div>
                                <div>
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Class · SSC / HSC Year</span>
                                  <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                                    {std.user_metadata?.studentClass || 'N/A'} · SSC {std.user_metadata?.sscYear || '—'} · HSC {std.user_metadata?.hscYear || '—'}
                                  </span>
                                </div>
                                <div className="sm:col-span-2">
                                  <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">Address</span>
                                  <span className="font-bold text-slate-900 dark:text-white">{std.user_metadata?.address || 'Not set'}</span>
                                </div>
                              </div>
                            </div>
                            )}

                            {/* Individual Exam Performance History */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-3">
                                <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                  <Award size={13} className="text-amber-500" />
                                  Individual Exam Results ({(studentExamResults[std.id] || []).length})
                                </h5>
                                <div className="h-px flex-1 mx-4 bg-slate-100 dark:bg-slate-800"></div>
                                <button
                                  type="button"
                                  onClick={() => void loadStudentExamResults(std.id)}
                                  className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                  Refresh Results
                                </button>
                              </div>

                              {loadingStudentResultsId === std.id ? (
                                <div className="flex items-center justify-center py-6 text-slate-400 text-xs font-bold gap-2">
                                  <Loader2 size={15} className="animate-spin" /> Loading student exam records...
                                </div>
                              ) : (studentExamResults[std.id] || []).length === 0 ? (
                                <p className="text-center py-5 rounded-2xl bg-slate-50 dark:bg-slate-950/40 border border-dashed border-slate-200 dark:border-slate-800 text-slate-400 font-bold text-xs">
                                  এই শিক্ষার্থী এখনো কোনো পরীক্ষায় অংশগ্রহণ করেনি।
                                </p>
                              ) : (
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  {(studentExamResults[std.id] || []).map((resItem: any) => (
                                    <div
                                      key={resItem.examId}
                                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2"
                                    >
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                            {resItem.examTitle}
                                          </p>
                                          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                            {resItem.submittedAt ? String(resItem.submittedAt).slice(0, 10) : ''}
                                            {resItem.rank ? ` · Merit #${resItem.rank}/${resItem.totalParticipants}` : ''}
                                          </p>
                                        </div>
                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase shrink-0 ${
                                          resItem.mode === 'LIVE'
                                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                                            : resItem.mode === 'OFFLINE'
                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                            : 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                                        }`}>
                                          {resItem.mode}
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-4 gap-2 pt-1 text-center tabular-nums">
                                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                          <span className="block text-[9px] font-black uppercase text-slate-400">Score</span>
                                          <span className="text-xs font-black text-blue-600 dark:text-blue-400">
                                            {resItem.score}/{resItem.totalMarks}
                                          </span>
                                        </div>
                                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                          <span className="block text-[9px] font-black uppercase text-slate-400">Correct</span>
                                          <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                                            {resItem.correctCount}
                                          </span>
                                        </div>
                                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                          <span className="block text-[9px] font-black uppercase text-slate-400">Wrong</span>
                                          <span className="text-xs font-black text-red-600 dark:text-red-400">
                                            {resItem.wrongCount}
                                          </span>
                                        </div>
                                        <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800">
                                          <span className="block text-[9px] font-black uppercase text-slate-400">Skipped</span>
                                          <span className="text-xs font-black text-amber-600 dark:text-amber-400">
                                            {resItem.unansweredCount}
                                          </span>
                                        </div>
                                      </div>

                                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums pt-0.5">
                                        <span>Accuracy: {resItem.accuracyPct}%</span>
                                        {resItem.mode !== 'OFFLINE' && (
                                          <span>Time: {formatTimerSecondsLabel(resItem.timeTakenSeconds)}</span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Admin Controls: Offline Course Enrollment (Auto Invoice) & Password Change (No OTP) */}
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                              {/* Offline Manual Enrollment */}
                              <form
                                onSubmit={(e) => void handleAdminManualEnroll(e, std)}
                                className="p-5 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/70 space-y-3"
                              >
                                <div>
                                  <h5 className="text-xs font-black uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                                    <BookOpen size={14} /> Offline Course Enrollment (Auto Invoice)
                                  </h5>
                                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
                                    অফলাইন ভর্তির ক্ষেত্রে কোর্স অ্যাড করলে শিক্ষার্থীর আইডিতে স্বয়ংক্রিয়ভাবে অ্যাক্সেস ও ইনভয়েস তৈরি হবে।
                                  </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <select
                                    required
                                    value={manualEnrollCourseId}
                                    onChange={(e) => {
                                      const cid = e.target.value;
                                      setManualEnrollCourseId(cid);
                                      const found = courses.find((c) => c.id === cid);
                                      if (found) {
                                        setManualEnrollPaidAmount(String(parseCoursePriceValue(found.price)));
                                      }
                                    }}
                                    className="sm:col-span-2 w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                  >
                                    <option value="">-- কোর্স নির্বাচন করুন --</option>
                                    {courses.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.title} ({c.price})
                                      </option>
                                    ))}
                                  </select>

                                  <input
                                    type="number"
                                    min={0}
                                    value={manualEnrollPaidAmount}
                                    onChange={(e) => setManualEnrollPaidAmount(e.target.value)}
                                    placeholder="Paid Fee (৳ BDT)"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                                  />

                                  <input
                                    type="text"
                                    value={manualEnrollReceipt}
                                    onChange={(e) => setManualEnrollReceipt(e.target.value)}
                                    placeholder="Receipt / Memo (Optional)"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                  />
                                </div>

                                <button
                                  type="submit"
                                  disabled={manualEnrollingUserId === std.id}
                                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  {manualEnrollingUserId === std.id ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    <Plus size={14} />
                                  )}
                                  Enroll Course &amp; Generate Invoice
                                </button>
                              </form>

                              {/* Admin Password Change without OTP */}
                              <form
                                onSubmit={(e) => void handleAdminSetStudentPassword(e, std.id)}
                                className="p-5 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-800/70 space-y-3"
                              >
                                <div>
                                  <h5 className="text-xs font-black uppercase tracking-wider text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                                    <KeyRound size={14} /> Admin Set / Reset Password (No OTP)
                                  </h5>
                                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
                                    শিক্ষার্থী পাসওয়ার্ড ভুলে গেলে বা ইমেইল না থাকলে অ্যাডমিন কোনো OTP ছাড়াই নতুন পাসওয়ার্ড সেট করতে পারবেন।
                                  </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <input
                                    type="password"
                                    required
                                    minLength={6}
                                    value={adminNewPassword}
                                    onChange={(e) => setAdminNewPassword(e.target.value)}
                                    placeholder="New Password (min 6)"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                  />
                                  <input
                                    type="password"
                                    required
                                    minLength={6}
                                    value={adminConfirmPassword}
                                    onChange={(e) => setAdminConfirmPassword(e.target.value)}
                                    placeholder="Confirm Password"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                  />
                                </div>

                                <button
                                  type="submit"
                                  disabled={settingAdminStudentPassId === std.id}
                                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  {settingAdminStudentPassId === std.id ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    <KeyRound size={14} />
                                  )}
                                  Update Password Without OTP
                                </button>
                              </form>
                            </div>

                            {/* Course Ban (Temporary / Permanent) & Expel Without Refund */}
                            <form
                              onSubmit={(e) => void handleAdminCourseModeration(e, std)}
                              className="p-5 rounded-2xl bg-red-50/60 dark:bg-red-950/20 border border-red-200 dark:border-red-900/60 space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <h5 className="text-xs font-black uppercase tracking-wider text-red-700 dark:text-red-300 flex items-center gap-1.5">
                                    <Ban size={14} /> Course Ban &amp; Policy Expulsion (No Refund)
                                  </h5>
                                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mt-0.5">
                                    নীতিমালা না মানলে শিক্ষার্থীকে যেকোনো কোর্স থেকে সাময়িক/স্থায়ী ব্যান অথবা কোনো রিফান্ড ছাড়াই এনরোল করা কোর্স থেকে বের করে দিন।
                                  </p>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                <select
                                  required
                                  value={moderationCourseId}
                                  onChange={(e) => setModerationCourseId(e.target.value)}
                                  className="sm:col-span-2 w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                >
                                  <option value="">-- কোর্স নির্বাচন করুন --</option>
                                  {courses.map((c) => {
                                    const isEnrolledHere = studentEnrollments.some(
                                      (en) => (en.course_id || en.courseId) === c.id && en.status !== 'REVOKED'
                                    );
                                    return (
                                      <option key={c.id} value={c.id}>
                                        {c.title} {isEnrolledHere ? '(Enrolled)' : ''}
                                      </option>
                                    );
                                  })}
                                </select>

                                <select
                                  value={moderationActionType}
                                  onChange={(e) =>
                                    setModerationActionType(
                                      e.target.value as 'TEMP_BAN' | 'PERM_BAN' | 'EXPEL_NO_REFUND'
                                    )
                                  }
                                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                >
                                  <option value="TEMP_BAN">Temporary Ban (কয়েক দিন)</option>
                                  <option value="PERM_BAN">Permanent Ban (স্থায়ী ব্যান)</option>
                                  <option value="EXPEL_NO_REFUND">Expel from Course (No Refund)</option>
                                </select>

                                {moderationActionType === 'TEMP_BAN' ? (
                                  <input
                                    type="number"
                                    min={1}
                                    max={3650}
                                    required
                                    value={moderationBanDays}
                                    onChange={(e) => setModerationBanDays(e.target.value)}
                                    placeholder="কত দিনের জন্য (যেমন: 7)"
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    value={moderationReason}
                                    onChange={(e) => setModerationReason(e.target.value)}
                                    placeholder="নীতিমালা ভঙ্গের কারণ লিখুন..."
                                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                  />
                                )}
                              </div>

                              {moderationActionType === 'TEMP_BAN' && (
                                <input
                                  type="text"
                                  value={moderationReason}
                                  onChange={(e) => setModerationReason(e.target.value)}
                                  placeholder="সাময়িক ব্যানের কারণ লিখুন (ঐচ্ছিক)..."
                                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                                />
                              )}

                              {moderationActionType === 'EXPEL_NO_REFUND' && (
                                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={moderationAlsoPermBan}
                                    onChange={(e) => setModerationAlsoPermBan(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-red-600"
                                  />
                                  <span>বহিষ্কারের সাথে স্থায়ীভাবে ব্যান করুন (যাতে পুনরায় এনরোল করতে না পারে)</span>
                                </label>
                              )}

                              <button
                                type="submit"
                                disabled={moderatingStudentKey === `${std.id}:${moderationCourseId}`}
                                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
                              >
                                {moderatingStudentKey === `${std.id}:${moderationCourseId}` ? (
                                  <Loader2 size={14} className="animate-spin" />
                                ) : moderationActionType === 'EXPEL_NO_REFUND' ? (
                                  <UserX size={14} />
                                ) : (
                                  <Ban size={14} />
                                )}
                                {moderationActionType === 'TEMP_BAN'
                                  ? `Apply ${moderationBanDays || 0}-Day Course Ban`
                                  : moderationActionType === 'PERM_BAN'
                                  ? 'Apply Permanent Course Ban'
                                  : 'Expel from Course (No Refund)'}
                              </button>
                            </form>

                            <div className="flex items-center justify-between">
                               <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Enrolled &amp; Banned Courses ({studentEnrollments.length})</h5>
                               <div className="h-px flex-1 mx-6 bg-slate-50 dark:bg-slate-800"></div>
                            </div>
                            
                            {studentEnrollments.length > 0 ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                {studentEnrollments.map((en, enIdx) => {
                                  const enKey = en.enrollment_id || en.id || `${en.course_id || 'course'}-${enIdx}`;
                                  const courseIdVal = en.course_id || en.courseId;
                                  const isBannedEn = en.status === 'BANNED';
                                  const isExpelledEn = en.status === 'REVOKED' && Boolean(en.expelledNoRefund);
                                  const isModBusy = moderatingStudentKey === `${std.id}:${courseIdVal}`;
                                  return (
                                  <div
                                    key={enKey}
                                    className={`flex flex-col justify-between gap-3 p-4 rounded-[1.5rem] border bg-slate-50 dark:bg-slate-950/50 group/item ${
                                      isBannedEn || isExpelledEn
                                        ? 'border-red-200 dark:border-red-900/60'
                                        : 'border-slate-100 dark:border-slate-800'
                                    }`}
                                  >
                                     <div className="flex items-center justify-between gap-3">
                                       <div className="flex items-center gap-3 min-w-0">
                                          <div className={`w-11 h-11 bg-white dark:bg-slate-800 rounded-xl flex items-center justify-center shadow-sm shrink-0 ${isBannedEn || isExpelledEn ? 'text-red-500' : 'text-blue-600'}`}>
                                             <BookOpen size={22} />
                                          </div>
                                          <div className="min-w-0">
                                             <p className="font-black text-slate-900 dark:text-white uppercase italic text-sm truncate">{en.course_title || en.course_name || 'Course'}</p>
                                             <p className="text-[9px] font-bold text-slate-400 uppercase">
                                               {en.enrolled_at ? String(en.enrolled_at).split('T')[0] : 'N/A'}
                                               {en.gateway ? ` · ${en.gateway}` : ''}
                                             </p>
                                             {isBannedEn ? (
                                               <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/80 text-red-700 dark:text-red-300 text-[9px] font-black uppercase">
                                                 {en.banType === 'TEMPORARY' && en.bannedUntil
                                                   ? `TEMP BAN until ${String(en.bannedUntil).split('T')[0]}`
                                                   : 'PERMANENT BAN'}
                                               </span>
                                             ) : isExpelledEn ? (
                                               <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/80 text-red-700 dark:text-red-300 text-[9px] font-black uppercase">
                                                 EXPELLED (NO REFUND)
                                               </span>
                                             ) : null}
                                          </div>
                                       </div>
                                       <button 
                                         type="button"
                                         onClick={() => handleDownloadInvoice(en, std)}
                                         disabled={!!downloading}
                                         className="p-2.5 bg-white dark:bg-slate-800 text-slate-900 dark:text-white rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-900 hover:text-white transition-all disabled:opacity-50 shadow-sm shrink-0"
                                         title="Download Invoice"
                                       >
                                         {downloading === `inv-${enKey}` ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />}
                                       </button>
                                     </div>

                                     {(en.banReason || en.revocationReason) && (
                                       <p className="text-[10px] font-semibold text-red-600 dark:text-red-400">
                                         কারণ: {en.banReason || en.revocationReason}
                                       </p>
                                     )}

                                     <div className="flex flex-wrap items-center gap-2 pt-1">
                                       {isBannedEn ? (
                                         <button
                                           type="button"
                                           disabled={isModBusy}
                                           onClick={() => void handleAdminCourseUnban(std, courseIdVal)}
                                           className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1 disabled:opacity-50"
                                         >
                                           {isModBusy ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                                           Unban / Restore
                                         </button>
                                       ) : !isExpelledEn ? (
                                         <button
                                           type="button"
                                           disabled={isModBusy}
                                           onClick={() => void handleAdminQuickExpelNoRefund(std, en)}
                                           className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 hover:border-red-600 text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors disabled:opacity-50"
                                         >
                                           {isModBusy ? <Loader2 size={12} className="animate-spin" /> : <UserX size={12} />}
                                           Expel (No Refund)
                                         </button>
                                       ) : null}
                                     </div>
                                  </div>
                                  );
                                })}
                              </div>
                            ) : (
                              <p className="text-center py-8 text-slate-400 font-bold text-sm italic">No active enrollments for this student.</p>
                            )}
                         </div>
                       )}
                    </div>
                  );
                })}
             </div>
                 )}
          </div>
              );
            })()}

           {activeTab === 'payments' && (() => {
              const filteredGroups = groupVerifications.filter((g) => {
                if (groupFilter === 'ALL') return true;
                return g.groupVerificationStatus === groupFilter;
              });
              const submittedCount = groupVerifications.filter(
                (g) => g.groupVerificationStatus === 'SUBMITTED'
              ).length;

              return (
              <div className="p-6 sm:p-8 space-y-10">
                {/* Private Group OTP Verifications & Approvals */}
                <div className="space-y-4 pb-8 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                        <KeyRound className="w-5 h-5 text-blue-600" />
                        Private Group OTP Verifications &amp; Approvals ({groupVerifications.length})
                        {submittedCount > 0 && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[10px] font-black tabular-nums">
                            {submittedCount} Needs Review
                          </span>
                        )}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        কোর্সে এনরোল করার পর শিক্ষার্থী FB/Telegram গ্রুপে জয়েন করে অটো-জেনারেটেড OTP দিলে এখান থেকে যাচাই করে Approved করুন।
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={refreshGroupVerifications}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-colors self-start sm:self-auto"
                    >
                      Refresh
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'ALL' as const, label: `All (${groupVerifications.length})` },
                      { id: 'SUBMITTED' as const, label: `Submitted (${submittedCount})` },
                      {
                        id: 'PENDING' as const,
                        label: `Pending Join (${
                          groupVerifications.filter((g) => g.groupVerificationStatus === 'PENDING').length
                        })`,
                      },
                      {
                        id: 'APPROVED' as const,
                        label: `Approved (${
                          groupVerifications.filter((g) => g.groupVerificationStatus === 'APPROVED').length
                        })`,
                      },
                      {
                        id: 'REJECTED' as const,
                        label: `Rejected (${
                          groupVerifications.filter((g) => g.groupVerificationStatus === 'REJECTED').length
                        })`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setGroupFilter(f.id)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors tabular-nums ${
                          groupFilter === f.id
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  {filteredGroups.length === 0 ? (
                    <div className="text-center py-10 bg-slate-50 dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-sm font-semibold">
                      এই তালিকায় এখনো কোনো গ্রুপ OTP রেকর্ড নেই।
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredGroups.map((gv) => (
                        <div
                          key={gv.id}
                          className="p-5 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900 dark:text-white text-sm">
                                {gv.studentName || 'Student'}
                              </span>
                              {gv.studentRoll && (
                                <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                                  ({gv.studentRoll})
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                  gv.groupVerificationStatus === 'APPROVED'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : gv.groupVerificationStatus === 'SUBMITTED'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                                    : gv.groupVerificationStatus === 'REJECTED'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                }`}
                              >
                                {gv.groupVerificationStatus}
                              </span>
                            </div>

                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">
                              Course: {gv.courseTitle}
                            </p>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                Expected OTP:{' '}
                                <strong className="font-mono text-slate-900 dark:text-white">
                                  {gv.groupJoinCode || '------'}
                                </strong>
                              </span>
                              {gv.groupMemberHandle && (
                                <span>
                                  Submitted ({gv.groupPlatformSubmitted || 'GROUP'}):{' '}
                                  <strong className="text-slate-900 dark:text-white">
                                    {gv.groupMemberHandle}
                                  </strong>
                                </span>
                              )}
                              {(gv.studentPhone || gv.studentEmail) && (
                                <span>{gv.studentPhone || gv.studentEmail}</span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {gv.groupVerificationStatus !== 'APPROVED' && (
                              <button
                                type="button"
                                disabled={processingGroupId === gv.id}
                                onClick={() => handleReviewGroupVerification(gv.id, 'APPROVE')}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <CheckCircle2 size={14} />
                                Verify &amp; Approve
                              </button>
                            )}
                            {gv.groupVerificationStatus !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={processingGroupId === gv.id}
                                onClick={() => handleReviewGroupVerification(gv.id, 'REJECT')}
                                className="px-4 py-2 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <XCircle size={14} />
                                Reject
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Pending Manual Send Money Verification Queue */}
                {(() => {
                  const pendingManualOrders = serverOrders.filter(
                    (ord) => ord.status === 'PENDING' && ord.metadata?.manualVerification
                  );
                  return (
                    <div className="mb-8 p-5 sm:p-6 rounded-3xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                            <Clock className="w-5 h-5 text-amber-600" />
                            Pending Manual Send Money Verifications ({pendingManualOrders.length})
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            শিক্ষার্থীদের পাঠানো Send Money (TrxID) আপনার bKash/Nagad/Rocket অ্যাকাউন্টে যাচাই করে Approve করলেই কোর্স আনলক হবে।
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={refreshServerOrders}
                          className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5"
                        >
                          <RefreshCw size={13} />
                          Refresh
                        </button>
                      </div>

                      {pendingManualOrders.length === 0 ? (
                        <div className="py-6 text-center rounded-2xl bg-white/80 dark:bg-slate-900/60 border border-amber-200/60 dark:border-amber-800/40 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          বর্তমানে কোনো পেন্ডিং ম্যানুয়াল পেমেন্ট যাচাইয়ের অপেক্ষায় নেই।
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {pendingManualOrders.map((ord) => (
                            <div
                              key={ord.id}
                              className="p-4 sm:p-5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm"
                            >
                              <div className="space-y-1.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900 dark:text-white text-sm">
                                    {ord.metadata?.studentName || 'Student'}
                                  </span>
                                  {ord.metadata?.studentRoll && (
                                    <span className="text-xs font-mono font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                                      ({ord.metadata.studentRoll})
                                    </span>
                                  )}
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                                    {ord.gateway} · PENDING REVIEW
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                  {ord.courseTitle} · <span className="text-emerald-600 dark:text-emerald-400">৳{ord.amount}</span>
                                </p>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                                  <span>
                                    Sender: <strong className="font-mono text-slate-900 dark:text-white">{ord.metadata?.senderNumber || 'N/A'}</strong>
                                  </span>
                                  <span>
                                    TrxID: <strong className="font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300">{ord.gatewayTransactionId}</strong>
                                  </span>
                                  {ord.metadata?.recipientNumber && (
                                    <span>To: {ord.metadata.recipientNumber}</span>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={reviewingManualOrderId === ord.id}
                                  onClick={() => handleReviewManualOrder(ord.id, 'APPROVE')}
                                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <CheckCircle2 size={14} />
                                  Verify &amp; Approve Payment
                                </button>
                                <button
                                  type="button"
                                  disabled={reviewingManualOrderId === ord.id}
                                  onClick={() => handleReviewManualOrder(ord.id, 'REJECT')}
                                  className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <XCircle size={14} />
                                  Reject
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                        Server Payment Orders &amp; Refund Control ({serverOrders.length})
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Auto-enrolled &amp; gateway orders. Refunding an order immediately revokes course video &amp; PDF access.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={refreshServerOrders}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-colors"
                    >
                      Refresh
                    </button>
                  </div>

                  {serverOrders.length === 0 ? (
                    <div className="text-center py-12 bg-slate-50 dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-sm font-semibold">
                      No payment or auto-enroll orders recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {serverOrders.map((ord) => (
                        <div
                          key={ord.id}
                          className="p-5 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                {ord.id}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                  ord.status === 'SUCCESS'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                    : ord.status === 'PENDING'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                    : ord.status === 'REFUNDED' || ord.status === 'FAILED'
                                    ? 'bg-red-100 text-red-700 dark:bg-red-950/70 dark:text-red-300'
                                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {ord.status}
                              </span>
                              <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                                {ord.gateway}
                              </span>
                              {ord.gatewayTransactionId && (
                                <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                  Trx: {ord.gatewayTransactionId}
                                </span>
                              )}
                            </div>
                            <p className="font-bold text-slate-900 dark:text-white text-sm truncate tabular-nums">
                              {ord.courseTitle} · ৳{ord.amount}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              User: {ord.userId} · {String(ord.createdAt).split('T')[0]}
                            </p>
                          </div>

                          <div className="shrink-0">
                            {ord.status === 'SUCCESS' && (
                              confirmRefundOrderId === ord.id ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={refundingOrderId === ord.id}
                                    onClick={() => handleRefundOrder(ord.id)}
                                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold"
                                  >
                                    {refundingOrderId === ord.id ? 'Refunding...' : 'Confirm Refund & Revoke'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRefundOrderId(null)}
                                    className="px-3 py-2 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRefundOrderId(ord.id)}
                                  className="px-4 py-2 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl text-xs font-bold transition-colors"
                                >
                                  Refund &amp; Revoke Access
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {paymentRequests.filter(p => p.status === 'PENDING').length > 0 && (
                  <div className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                    <h4 className="text-sm font-extrabold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                      Legacy Manual Requests
                    </h4>
                    <div className="grid grid-cols-1 gap-4">
                      {paymentRequests.filter(p => p.status === 'PENDING').map(req => (
                        <div key={req.id} className="bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl flex flex-col lg:flex-row justify-between gap-5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 flex-1">
                            <div>
                              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">Student</p>
                              <p className="font-bold text-slate-900 dark:text-white">{req.userName}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">{req.userEmail}</p>
                            </div>
                            <div>
                              <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">Course</p>
                              <p className="font-bold text-blue-600 dark:text-blue-400">{req.courseTitle}</p>
                              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">৳{req.price} via {req.method}</p>
                            </div>
                          </div>
                          <div className="flex gap-2 shrink-0 items-center">
                            <button onClick={() => handleApprovePayment(req)} className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs">Activate</button>
                            <button onClick={() => handleRejectPayment(req.id)} className="px-5 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-red-500 dark:text-red-400 rounded-xl font-bold text-xs">Dismiss</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              );
            })()}

           {activeTab === 'shop' && (
             <AdminShopManager
               adminToken={adminToken}
               onShowToast={showToast}
               onOrdersCountChange={setPendingShopOrdersCount}
             />
           )}

           {activeTab === 'coupons' && (
             <div className="p-6 sm:p-10 space-y-8">
               {/* Global ON/OFF Master Control */}
               <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 p-6 sm:p-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50">
                 <div className="space-y-1.5">
                   <div className="flex flex-wrap items-center gap-2.5">
                     <h3 className="text-xl font-black text-slate-900 dark:text-white tracking-tight">
                       Coupon &amp; Discount Control
                     </h3>
                     <span
                       className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                         couponsEnabled
                           ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                           : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                       }`}
                     >
                       {couponsEnabled ? 'Global ON' : 'Global OFF'}
                     </span>
                   </div>
                   <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                     যেকোনো সময় পুরো কুপন সিস্টেম ON/OFF করতে পারবেন, অথবা প্রতিটি কুপনে ইচ্ছামতো % অফ সেট করতে পারবেন।
                   </p>
                 </div>

                 <div className="flex items-center gap-3 shrink-0">
                   <button
                     type="button"
                     disabled={togglingGlobalCoupons}
                     onClick={handleToggleGlobalCoupons}
                     className={`px-6 py-3.5 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-2 transition-all ${
                       couponsEnabled
                         ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                         : 'bg-slate-900 dark:bg-blue-600 hover:opacity-90 text-white'
                     } disabled:opacity-50`}
                   >
                     {togglingGlobalCoupons ? (
                       <Loader2 className="w-4 h-4 animate-spin" />
                     ) : (
                       <Power className="w-4 h-4" />
                     )}
                     {couponsEnabled ? 'Coupon System ON — Turn OFF' : 'Coupon System OFF — Turn ON'}
                   </button>
                 </div>
               </div>

               {/* Create Custom Coupon Form */}
               <form
                 onSubmit={handleCreateCoupon}
                 className="p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-6"
               >
                 <div className="flex flex-wrap items-center justify-between gap-3">
                   <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                     <Plus className="w-4 h-4 text-blue-600" />
                     নতুন কুপন তৈরি / আপডেট করুন (Custom %)
                   </h4>
                   <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-800">
                     <button
                       type="button"
                       onClick={() =>
                         setCouponForm((prev) => ({
                           ...prev,
                           discountType: 'PERCENT',
                           discountValue: prev.discountType === 'FIXED' ? '20' : prev.discountValue,
                         }))
                       }
                       className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                         couponForm.discountType === 'PERCENT'
                           ? 'bg-slate-900 dark:bg-blue-600 text-white'
                           : 'text-slate-600 dark:text-slate-300'
                       }`}
                     >
                       শতাংশ (% OFF)
                     </button>
                     <button
                       type="button"
                       onClick={() =>
                         setCouponForm((prev) => ({
                           ...prev,
                           discountType: 'FIXED',
                           discountValue: prev.discountType === 'PERCENT' ? '300' : prev.discountValue,
                           maxDiscountBdt: '',
                         }))
                       }
                       className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                         couponForm.discountType === 'FIXED'
                           ? 'bg-slate-900 dark:bg-blue-600 text-white'
                           : 'text-slate-600 dark:text-slate-300'
                       }`}
                     >
                       নির্দিষ্ট টাকা (৳ OFF)
                     </button>
                   </div>
                 </div>

                 {couponForm.discountType === 'PERCENT' && (
                   <div className="space-y-2">
                     <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                       Quick % Select (অথবা নিচে কাস্টম % লিখুন)
                     </p>
                     <div className="flex flex-wrap gap-2">
                       {[5, 10, 15, 20, 25, 30, 40, 50, 75, 100].map((pct) => {
                         const selected = Number(couponForm.discountValue) === pct;
                         return (
                           <button
                             key={pct}
                             type="button"
                             onClick={() =>
                               setCouponForm((prev) => ({ ...prev, discountValue: String(pct) }))
                             }
                             className={`px-3.5 py-2 rounded-xl text-xs font-extrabold tabular-nums border transition-colors ${
                               selected
                                 ? 'bg-blue-600 border-blue-600 text-white'
                                 : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500'
                             }`}
                           >
                             {pct}% OFF
                           </button>
                         );
                       })}
                     </div>
                   </div>
                 )}

                 <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                   <div className="space-y-1.5">
                     <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                       Coupon Code
                     </label>
                     <input
                       type="text"
                       required
                       placeholder="e.g. EID25"
                       value={couponForm.code}
                       onChange={(e) =>
                         setCouponForm((prev) => ({
                           ...prev,
                           code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                         }))
                       }
                       className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono font-bold text-sm text-slate-900 dark:text-white uppercase outline-none focus:border-blue-600"
                     />
                   </div>

                   <div className="space-y-1.5">
                     <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                       {couponForm.discountType === 'PERCENT' ? 'Custom Discount (%)' : 'Discount Amount (৳)'}
                     </label>
                     <input
                       type="number"
                       required
                       min={1}
                       max={couponForm.discountType === 'PERCENT' ? 100 : undefined}
                       value={couponForm.discountValue}
                       onChange={(e) =>
                         setCouponForm((prev) => ({ ...prev, discountValue: e.target.value }))
                       }
                       className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600"
                     />
                   </div>

                   <div className="space-y-1.5">
                     <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                       Max Cap ৳ (Optional)
                     </label>
                     <input
                       type="number"
                       min={0}
                       disabled={couponForm.discountType === 'FIXED'}
                       placeholder={couponForm.discountType === 'PERCENT' ? 'No limit' : 'N/A'}
                       value={couponForm.maxDiscountBdt}
                       onChange={(e) =>
                         setCouponForm((prev) => ({ ...prev, maxDiscountBdt: e.target.value }))
                       }
                       className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600 disabled:opacity-50"
                     />
                   </div>

                   <div className="space-y-1.5">
                     <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                       Label / Note
                     </label>
                     <input
                       type="text"
                       placeholder="e.g. HSC Special 25% OFF"
                       value={couponForm.label}
                       onChange={(e) =>
                         setCouponForm((prev) => ({ ...prev, label: e.target.value }))
                       }
                       className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                     />
                   </div>

                   <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                     <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                       Where This Coupon Applies (কোর্স নাকি বুক শপ)
                     </label>
                     <select
                       value={couponForm.appliesTo}
                       onChange={(e) =>
                         setCouponForm((prev) => ({
                           ...prev,
                           appliesTo: e.target.value as 'ALL' | 'COURSES' | 'BOOKS',
                         }))
                       }
                       className="w-full sm:max-w-sm px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                     >
                       <option value="ALL">Courses &amp; Book Shop (সব জায়গায়)</option>
                       <option value="COURSES">Only Courses (শুধু কোর্স)</option>
                       <option value="BOOKS">Only Book Shop (শুধু বই / E-Book)</option>
                     </select>
                   </div>
                 </div>

                 <div className="flex justify-end">
                   <button
                     type="submit"
                     disabled={savingCoupon}
                     className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-black text-xs uppercase tracking-wider flex items-center gap-2 transition-colors"
                   >
                     {savingCoupon ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                     Save Coupon
                   </button>
                 </div>
               </form>

               {/* Coupon Registry List */}
               <div className="space-y-3">
                 <div className="flex items-center justify-between">
                   <h4 className="text-sm font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                     All Coupons ({couponsList.length})
                   </h4>
                   <button
                     type="button"
                     onClick={refreshCoupons}
                     className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:opacity-80"
                   >
                     Refresh
                   </button>
                 </div>

                 {loadingCoupons ? (
                   <div className="py-12 flex justify-center">
                     <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
                   </div>
                 ) : couponsList.length === 0 ? (
                   <div className="py-12 text-center rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-400">
                     এখনো কোনো কুপন যোগ করা হয়নি।
                   </div>
                 ) : (
                   <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900">
                     {couponsList.map((cp) => {
                       const discountBadge =
                         cp.discountType === 'PERCENT'
                           ? `${cp.discountValue}% OFF`
                           : `৳${cp.discountValue} OFF`;
                       const isEditingThis = editingCouponId === cp.id;

                       return (
                         <div
                           key={cp.id}
                           className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                         >
                           <div className="space-y-1.5 min-w-0">
                             <div className="flex flex-wrap items-center gap-2.5">
                               <span className="font-mono text-base font-black text-slate-900 dark:text-white tracking-wider">
                                 {cp.code}
                               </span>
                               <span className="px-2.5 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-xs font-black tabular-nums">
                                 {discountBadge}
                               </span>
                               <span
                                 className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                   cp.isActive
                                     ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                     : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                 }`}
                               >
                                 {cp.isActive ? 'ON' : 'OFF'}
                               </span>
                               <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80">
                                 {cp.appliesTo === 'BOOKS'
                                   ? 'Book Shop Only'
                                   : cp.appliesTo === 'COURSES'
                                   ? 'Courses Only'
                                   : 'Courses + Books'}
                               </span>
                             </div>
                             <p className="text-xs text-slate-600 dark:text-slate-400">
                               {cp.label || `${discountBadge} কুপন`}
                               {cp.maxDiscountBdt ? ` · সর্বোচ্চ ছাড় ৳${cp.maxDiscountBdt}` : ''}
                             </p>
                           </div>

                           <div className="flex flex-wrap items-center gap-2 shrink-0">
                             {isEditingThis ? (
                               <div className="flex items-center gap-1.5">
                                 <input
                                   type="number"
                                   min={1}
                                   max={cp.discountType === 'PERCENT' ? 100 : undefined}
                                   value={editingCouponValue}
                                   onChange={(e) => setEditingCouponValue(e.target.value)}
                                   className="w-20 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white tabular-nums"
                                 />
                                 <button
                                   type="button"
                                   disabled={togglingCouponId === cp.id}
                                   onClick={() => handleQuickUpdateCouponValue(cp)}
                                   className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                                 >
                                   Apply
                                 </button>
                                 <button
                                   type="button"
                                   onClick={() => {
                                     setEditingCouponId(null);
                                     setEditingCouponValue('');
                                   }}
                                   className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
                                 >
                                   Cancel
                                 </button>
                               </div>
                             ) : (
                               <button
                                 type="button"
                                 onClick={() => {
                                   setEditingCouponId(cp.id);
                                   setEditingCouponValue(String(cp.discountValue));
                                 }}
                                 className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:border-blue-500"
                               >
                                 <Percent className="w-3.5 h-3.5" />
                                 Edit {cp.discountType === 'PERCENT' ? '%' : '৳'}
                               </button>
                             )}

                             <button
                               type="button"
                               disabled={togglingCouponId === cp.id}
                               onClick={() => handleToggleIndividualCoupon(cp)}
                               className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                                 cp.isActive
                                   ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
                                   : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                               } disabled:opacity-50`}
                             >
                               {cp.isActive ? 'Turn OFF' : 'Turn ON'}
                             </button>

                             {confirmDeleteCouponId === cp.id ? (
                               <div className="flex items-center gap-1.5">
                                 <button
                                   type="button"
                                   disabled={deletingCouponId === cp.id}
                                   onClick={() => handleDeleteCoupon(cp)}
                                   className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold"
                                 >
                                   {deletingCouponId === cp.id ? 'Deleting...' : 'Confirm'}
                                 </button>
                                 <button
                                   type="button"
                                   onClick={() => setConfirmDeleteCouponId(null)}
                                   className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
                                 >
                                   Cancel
                                 </button>
                               </div>
                             ) : (
                               <button
                                 type="button"
                                 onClick={() => setConfirmDeleteCouponId(cp.id)}
                                 className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500"
                                 title="Delete Coupon"
                               >
                                 <Trash2 className="w-4 h-4" />
                               </button>
                             )}
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 )}
               </div>
             </div>
           )}

           {activeTab === 'settings' && (
             <div className="p-6 sm:p-10 space-y-10">
                <section className="space-y-8">
                   <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                     <ImageIcon className="w-5 h-5 text-blue-600" /> Website Logo &amp; Brand Identity
                   </h3>

                   <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8">
                      <div className="flex flex-col items-center">
                         <div className="relative group">
                            <div className="w-32 aspect-square bg-slate-900 rounded-2xl overflow-hidden border-4 border-white dark:border-slate-800 shadow-lg p-2 flex items-center justify-center">
                               {siteSettings.logoUrl ? (
                                 <img src={siteSettings.logoUrl} alt="Website Logo" referrerPolicy="no-referrer" className="max-w-full max-h-full w-auto h-auto object-contain" />
                               ) : (
                                 <span className="text-2xl font-black text-white tracking-tight">UP</span>
                               )}
                            </div>
                            <label className="absolute -bottom-2 -right-2 p-2.5 bg-blue-600 text-white rounded-xl cursor-pointer shadow-lg hover:scale-105 transition-all border-4 border-white dark:border-slate-900 z-10">
                               <Camera size={16} />
                               <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'LOGO')} />
                            </label>
                         </div>
                         <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mt-3 tracking-widest">
                           Navbar &amp; Footer Logo
                         </p>
                      </div>

                      <div className="space-y-4">
                         <div className="space-y-2">
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Logo Image URL (অথবা ক্যামেরা আইকনে ক্লিক করে আপলোড করুন)
                            </label>
                            <input
                              type="text"
                              placeholder="https://... বা আপলোড করুন"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-sm outline-none text-slate-900 dark:text-white focus:border-blue-600"
                              value={siteSettings.logoUrl || ''}
                              onChange={(e) => setSiteSettings({ ...siteSettings, logoUrl: e.target.value })}
                            />
                         </div>
                         <div className="flex flex-wrap items-center gap-3">
                            <label className="px-4 py-2.5 bg-slate-900 dark:bg-blue-600 text-white rounded-xl text-xs font-bold cursor-pointer hover:opacity-90 transition-opacity">
                               নতুন লোগো আপলোড করুন
                               <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'LOGO')} />
                            </label>
                            {siteSettings.logoUrl && (
                              <button
                                type="button"
                                onClick={() => setSiteSettings({ ...siteSettings, logoUrl: '' })}
                                className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                              >
                                Reset Default Logo
                              </button>
                            )}
                         </div>
                      </div>
                   </div>

                   {/* 2-Page Student ID Card Back Customization */}
                   <div className="space-y-4">
                      <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                        <CreditCard className="w-5 h-5 text-cyan-600" /> Student ID Card Back Page Customization
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8">
                        <div className="flex flex-col items-center">
                          <div className="relative group">
                            <div className="w-32 h-32 bg-slate-900 rounded-2xl overflow-hidden border-4 border-white dark:border-slate-800 shadow-lg flex items-center justify-center">
                              {siteSettings.idCardBackLogoUrl || siteSettings.logoUrl ? (
                                <img
                                  src={siteSettings.idCardBackLogoUrl || siteSettings.logoUrl}
                                  alt="ID Card Back Logo"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-2xl font-black text-white tracking-tight">UP</span>
                              )}
                            </div>
                            <label className="absolute -bottom-2 -right-2 p-2.5 bg-cyan-600 text-white rounded-xl cursor-pointer shadow-lg hover:scale-105 transition-all border-4 border-white dark:border-slate-900 z-10">
                              <Camera size={16} />
                              <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'ID_CARD_BACK_LOGO')} />
                            </label>
                          </div>
                          <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mt-3 tracking-widest">
                            ID Card Back Center Logo
                          </p>
                        </div>

                        <div className="space-y-4">
                          <div className="space-y-2">
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Back Page Logo URL (খালি রাখলে Website Logo দেখাবে)
                            </label>
                            <input
                              type="text"
                              placeholder="https://... বা আপলোড করুন"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-sm outline-none text-slate-900 dark:text-white focus:border-cyan-600"
                              value={siteSettings.idCardBackLogoUrl || ''}
                              onChange={(e) => setSiteSettings({ ...siteSettings, idCardBackLogoUrl: e.target.value })}
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Back Page Note Under Logo (Optional)
                            </label>
                            <input
                              type="text"
                              placeholder="যেমন: Physics Academic & Admission Care · Dhaka"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-sm outline-none text-slate-900 dark:text-white focus:border-cyan-600"
                              value={siteSettings.idCardBackText || ''}
                              onChange={(e) => setSiteSettings({ ...siteSettings, idCardBackText: e.target.value })}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="px-4 py-2.5 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl text-xs font-bold cursor-pointer transition-colors">
                              Back Logo আপলোড করুন
                              <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'ID_CARD_BACK_LOGO')} />
                            </label>
                            {siteSettings.idCardBackLogoUrl && (
                              <button
                                type="button"
                                onClick={() => setSiteSettings({ ...siteSettings, idCardBackLogoUrl: '' })}
                                className="px-4 py-2.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                              >
                                Use Default Logo
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                   </div>

                   {/* Course Folder Logos (FREE COURSE & PAID COURSE) */}
                   <div className="space-y-4">
                      <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                        <FolderOpen className="w-5 h-5 text-indigo-600" /> Course Folder Logos (FREE COURSE &amp; PAID COURSE)
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* FREE COURSE Folder Logo */}
                        <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center overflow-hidden shrink-0 p-1">
                              {siteSettings.freeFolderLogoUrl ? (
                                <img src={siteSettings.freeFolderLogoUrl} alt="FREE COURSE Logo" className="w-full h-full object-contain" />
                              ) : (
                                <FolderOpen className="w-7 h-7 text-emerald-600 dark:text-emerald-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-900 dark:text-white">FREE COURSE Logo</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">ফ্রি কোর্স ফোল্ডারের জন্য কাস্টম লোগো সেট করুন।</p>
                            </div>
                          </div>
                          <input
                            type="text"
                            placeholder="https://... বা আপলোড করুন"
                            className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-emerald-600"
                            value={siteSettings.freeFolderLogoUrl || ''}
                            onChange={(e) => setSiteSettings({ ...siteSettings, freeFolderLogoUrl: e.target.value })}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                              <Upload size={13} /> Upload Logo
                              <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'FREE_FOLDER_LOGO')} />
                            </label>
                            {siteSettings.freeFolderLogoUrl && (
                              <button
                                type="button"
                                onClick={() => setSiteSettings({ ...siteSettings, freeFolderLogoUrl: '' })}
                                className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>

                        {/* PAID COURSE Folder Logo */}
                        <div className="p-6 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex items-center gap-4">
                            <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center overflow-hidden shrink-0 p-1">
                              {siteSettings.paidFolderLogoUrl ? (
                                <img src={siteSettings.paidFolderLogoUrl} alt="PAID COURSE Logo" className="w-full h-full object-contain" />
                              ) : (
                                <FolderOpen className="w-7 h-7 text-indigo-600 dark:text-indigo-400" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-900 dark:text-white">PAID COURSE Logo</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">পেইড কোর্স ফোল্ডারের জন্য কাস্টম লোগো সেট করুন।</p>
                            </div>
                          </div>
                          <input
                            type="text"
                            placeholder="https://... বা আপলোড করুন"
                            className="w-full px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-indigo-600"
                            value={siteSettings.paidFolderLogoUrl || ''}
                            onChange={(e) => setSiteSettings({ ...siteSettings, paidFolderLogoUrl: e.target.value })}
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <label className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                              <Upload size={13} /> Upload Logo
                              <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'PAID_FOLDER_LOGO')} />
                            </label>
                            {siteSettings.paidFolderLogoUrl && (
                              <button
                                type="button"
                                onClick={() => setSiteSettings({ ...siteSettings, paidFolderLogoUrl: '' })}
                                className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 5 Class Category Folder Logos (Class Six - HSC Science) */}
                      <div className="pt-4 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                              Course Category Logos (Class Six – HSC Science)
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              হোমপেজ ও কোর্স পেজের স্কয়ার শ্রেণি ফোল্ডারগুলোর লোগো এখান থেকে আপলোড বা URL দিয়ে আপডেট করুন।
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          {COURSE_CATEGORIES.map((cat) => {
                            const currentUrl = siteSettings.categoryLogos?.[cat.id] || '';
                            return (
                              <div
                                key={cat.id}
                                className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-3"
                              >
                                <div className="flex items-center gap-3">
                                  <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                                    {currentUrl ? (
                                      <img
                                        src={currentUrl}
                                        alt={cat.enLabel}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-contain"
                                      />
                                    ) : (
                                      <FolderOpen className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                                      {cat.enLabel}
                                    </p>
                                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                                      {cat.bnLabel}
                                    </p>
                                  </div>
                                </div>

                                <input
                                  type="text"
                                  placeholder="Logo URL (https://...)"
                                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-blue-600"
                                  value={currentUrl}
                                  onChange={(e) => {
                                    const nextLogos = {
                                      ...(siteSettings.categoryLogos || {}),
                                      [cat.id]: e.target.value,
                                    };
                                    setSiteSettings({ ...siteSettings, categoryLogos: nextLogos });
                                  }}
                                />

                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5">
                                    {uploadingCategoryLogoId === cat.id ? (
                                      <Loader2 size={12} className="animate-spin" />
                                    ) : (
                                      <Upload size={12} />
                                    )}
                                    {uploadingCategoryLogoId === cat.id
                                      ? 'Uploading...'
                                      : 'Upload Logo (Free Size)'}
                                    <input
                                      type="file"
                                      className="hidden"
                                      accept="image/*"
                                      onChange={(e) => {
                                        void handleCategoryLogoFileUpload(
                                          cat.id,
                                          e.target.files?.[0]
                                        );
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                  {currentUrl && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextLogos = {
                                          ...(siteSettings.categoryLogos || {}),
                                          [cat.id]: '',
                                        };
                                        const nextSettings = {
                                          ...siteSettings,
                                          categoryLogos: nextLogos,
                                        };
                                        setSiteSettings(nextSettings);
                                        saveData('restored_settings', nextSettings);
                                        pushServerCatalog({ settings: nextSettings });
                                        window.dispatchEvent(new Event('uop-settings-updated'));
                                      }}
                                      className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-[11px] font-bold hover:text-red-500"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                     <Mail className="w-5 h-5 text-emerald-600" /> Official Contact Info (Footer Above &copy;)
                   </h3>

                   <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Official Email</label>
                         <input
                           type="email"
                           placeholder="contact@unknownofphysics.com"
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white"
                           value={siteSettings.officialEmail || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialEmail: e.target.value })}
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Head Branch Location</label>
                         <input
                           type="text"
                           placeholder="Dhaka, Bangladesh"
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white"
                           value={siteSettings.officialLocation || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialLocation: e.target.value })}
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Official Phone Number</label>
                         <input
                           type="text"
                           placeholder="+880 1XXX-XXXXXX"
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white tabular-nums"
                           value={siteSettings.officialPhone || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialPhone: e.target.value })}
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2 flex items-center gap-1.5">
                           <FileCheck2 className="w-3.5 h-3.5 text-purple-600" />
                           Trade License
                         </label>
                         <input
                           type="text"
                           placeholder="TRAD/DSCC/XXXXXX"
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white tabular-nums"
                           value={siteSettings.tradeLicense || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, tradeLicense: e.target.value })}
                         />
                      </div>
                   </div>

                   {/* Other Branch Locations & Numbers */}
                   <div className="p-6 rounded-3xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-4">
                     <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                       <div>
                         <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                           <Building2 className="w-4 h-4 text-cyan-600" /> Other Branch Locations &amp; Numbers
                         </h4>
                         <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                           একাধিক শাখার ঠিকানা ও ফোন নম্বর যোগ করুন — ফুটারে Head Branch-এর নিচে প্রদর্শিত হবে।
                         </p>
                       </div>
                       <button
                         type="button"
                         onClick={() => {
                           const current: BranchContactItem[] = Array.isArray(siteSettings.otherBranches)
                             ? siteSettings.otherBranches
                             : [];
                           setSiteSettings({
                             ...siteSettings,
                             otherBranches: [
                               ...current,
                               { id: `br-${Date.now()}`, branchName: '', location: '', phone: '' },
                             ],
                           });
                         }}
                         className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                       >
                         <Plus className="w-4 h-4" /> Add Branch
                       </button>
                     </div>

                     {Array.isArray(siteSettings.otherBranches) && siteSettings.otherBranches.length > 0 ? (
                       <div className="space-y-3">
                         {siteSettings.otherBranches.map((br: BranchContactItem, idx: number) => (
                           <div
                             key={br.id || idx}
                             className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 items-center"
                           >
                             <div className="md:col-span-3 space-y-1">
                               <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                 Branch Name
                               </label>
                               <input
                                 type="text"
                                 placeholder="e.g. Mirpur Branch"
                                 className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                 value={br.branchName || ''}
                                 onChange={(e) => {
                                   const next = [...(siteSettings.otherBranches || [])];
                                   next[idx] = { ...br, branchName: e.target.value };
                                   setSiteSettings({ ...siteSettings, otherBranches: next });
                                 }}
                               />
                             </div>
                             <div className="md:col-span-4 space-y-1">
                               <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1 flex items-center gap-1">
                                 <MapPin className="w-3 h-3 text-emerald-500" /> Branch Location
                               </label>
                               <input
                                 type="text"
                                 placeholder="Road / House / Area"
                                 className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                 value={br.location || ''}
                                 onChange={(e) => {
                                   const next = [...(siteSettings.otherBranches || [])];
                                   next[idx] = { ...br, location: e.target.value };
                                   setSiteSettings({ ...siteSettings, otherBranches: next });
                                 }}
                               />
                             </div>
                             <div className="md:col-span-4 space-y-1">
                               <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1 flex items-center gap-1">
                                 <Phone className="w-3 h-3 text-amber-500" /> Branch Phone Number
                               </label>
                               <input
                                 type="text"
                                 placeholder="+880 1XXX-XXXXXX"
                                 className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600"
                                 value={br.phone || ''}
                                 onChange={(e) => {
                                   const next = [...(siteSettings.otherBranches || [])];
                                   next[idx] = { ...br, phone: e.target.value };
                                   setSiteSettings({ ...siteSettings, otherBranches: next });
                                 }}
                               />
                             </div>
                             <div className="md:col-span-1 flex justify-end pt-4 md:pt-5">
                               <button
                                 type="button"
                                 aria-label="Remove branch"
                                 onClick={() => {
                                   const next = (siteSettings.otherBranches || []).filter(
                                     (_: BranchContactItem, i: number) => i !== idx
                                   );
                                   setSiteSettings({ ...siteSettings, otherBranches: next });
                                 }}
                                 className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 transition-colors"
                               >
                                 <Trash2 className="w-4 h-4" />
                               </button>
                             </div>
                           </div>
                         ))}
                       </div>
                     ) : (
                       <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-3">
                         এখনো কোনো অতিরিক্ত ব্রাঞ্চ যোগ করা হয়নি। উপরে &ldquo;Add Branch&rdquo; বাটনে ক্লিক করে নতুন ব্রাঞ্চ ও নম্বর যোগ করুন এবং নিচে &ldquo;Save All Site Configurations&rdquo; চাপুন।
                       </p>
                     )}
                   </div>

                   {/* About Page Team Manager (Founder, Developer, Incharge, Shareholder & Custom Roles - /about) */}
                   <div className="p-6 rounded-3xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-5">
                     <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                       <div>
                         <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                           <Users className="w-5 h-5 text-indigo-600" /> About Page Team Members (Founder, Developer, Incharge, Shareholder &amp; Others)
                         </h4>
                         <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                           হেডার ও ফুটারের &ldquo;About&rdquo; পেজে (/about) Founder, Developer, Incharge, Shareholder সহ যেকোনো টিম সদস্যের নাম, ছবি, পেশা ও বায়ো যোগ করুন।
                         </p>
                       </div>
                       <div className="flex flex-wrap items-center gap-2 shrink-0">
                         <button
                           type="button"
                           onClick={() => {
                             const current: AboutUsMemberItem[] = Array.isArray(siteSettings.aboutUsMembers)
                               ? siteSettings.aboutUsMembers
                               : [];
                             setSiteSettings({
                               ...siteSettings,
                               aboutUsMembers: [
                                 ...current,
                                 {
                                   id: `about-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                   role: 'Incharge',
                                   name: '',
                                   profession: '',
                                   bio: '',
                                   imageUrl: '',
                                 },
                               ],
                             });
                           }}
                           className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                         >
                           <Plus className="w-4 h-4" /> Add Member
                         </button>
                       </div>
                     </div>

                     {Array.isArray(siteSettings.aboutUsMembers) && siteSettings.aboutUsMembers.length > 0 ? (
                       <div className="space-y-4">
                         {siteSettings.aboutUsMembers.map((member: AboutUsMemberItem, idx: number) => (
                           <div
                             key={member.id || idx}
                             className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-4"
                           >
                             <div className="flex flex-wrap items-center justify-between gap-3">
                               <div className="flex flex-wrap items-center gap-1.5">
                                 {['Founder', 'Developer', 'Incharge', 'Shareholder'].map((preset) => (
                                   <button
                                     key={preset}
                                     type="button"
                                     onClick={() => {
                                       const next = [...(siteSettings.aboutUsMembers || [])];
                                       next[idx] = { ...member, role: preset };
                                       setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                     }}
                                     className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-colors ${
                                       (member.role || '').trim().toLowerCase() === preset.toLowerCase()
                                         ? 'bg-indigo-600 border-indigo-600 text-white'
                                         : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-indigo-400'
                                     }`}
                                   >
                                     {preset}
                                   </button>
                                 ))}
                               </div>

                               <div className="flex items-center gap-1.5">
                                 <button
                                   type="button"
                                   disabled={idx === 0}
                                   aria-label="Move member up"
                                   onClick={() => {
                                     if (idx === 0) return;
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                   className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                                 >
                                   <ArrowUp className="w-3.5 h-3.5" />
                                 </button>
                                 <button
                                   type="button"
                                   disabled={idx === (siteSettings.aboutUsMembers || []).length - 1}
                                   aria-label="Move member down"
                                   onClick={() => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     if (idx >= next.length - 1) return;
                                     [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                   className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 disabled:opacity-40"
                                 >
                                   <ArrowDown className="w-3.5 h-3.5" />
                                 </button>
                                 <button
                                   type="button"
                                   aria-label="Delete member"
                                   onClick={() => {
                                     const next = (siteSettings.aboutUsMembers || []).filter(
                                       (_: AboutUsMemberItem, i: number) => i !== idx
                                     );
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                   className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100"
                                 >
                                   <Trash2 className="w-3.5 h-3.5" />
                                 </button>
                               </div>
                             </div>

                             <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                               <div className="md:col-span-3 flex items-center gap-3">
                                 <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                                   {member.imageUrl ? (
                                     <img
                                       src={member.imageUrl}
                                       alt={member.name || 'Member'}
                                       referrerPolicy="no-referrer"
                                       className="w-full h-full object-cover"
                                     />
                                   ) : (
                                     <User className="w-6 h-6 text-slate-400" />
                                   )}
                                 </div>
                                 <label className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:opacity-90 text-white text-[11px] font-bold cursor-pointer inline-flex items-center gap-1.5">
                                   <Camera className="w-3.5 h-3.5" />
                                   <span>Photo</span>
                                   <input
                                     type="file"
                                     accept="image/*"
                                     className="hidden"
                                     onChange={(e) => {
                                       const file = e.target.files?.[0];
                                       e.target.value = '';
                                       handleAboutUsMemberImageUpload(idx, file);
                                     }}
                                   />
                                 </label>
                               </div>

                               <div className="md:col-span-3 space-y-1">
                                 <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                   Role / Title (Custom)
                                 </label>
                                 <input
                                   type="text"
                                   placeholder="Founder / Developer / Incharge / Shareholder"
                                   className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-600"
                                   value={member.role || ''}
                                   onChange={(e) => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     next[idx] = { ...member, role: e.target.value };
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                 />
                               </div>

                               <div className="md:col-span-3 space-y-1">
                                 <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                   Member Name *
                                 </label>
                                 <input
                                   type="text"
                                   placeholder="Full Name"
                                   className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-600"
                                   value={member.name || ''}
                                   onChange={(e) => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     next[idx] = { ...member, name: e.target.value };
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                 />
                               </div>

                               <div className="md:col-span-3 space-y-1">
                                 <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                   Profession / Designation
                                 </label>
                                 <input
                                   type="text"
                                   placeholder="e.g. Senior Physics Lecturer, DU"
                                   className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-600"
                                   value={member.profession || ''}
                                   onChange={(e) => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     next[idx] = { ...member, profession: e.target.value };
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                 />
                               </div>
                             </div>

                             <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                               <div className="space-y-1">
                                 <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                   Bio / Quote (About Page Card)
                                 </label>
                                 <textarea
                                   rows={2}
                                   placeholder="সদস্যের সম্পর্কে সংক্ষিপ্ত বায়ো বা বার্তা লিখুন..."
                                   className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-600"
                                   value={member.bio || ''}
                                   onChange={(e) => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     next[idx] = { ...member, bio: e.target.value };
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                 />
                               </div>

                               <div className="space-y-1">
                                 <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">
                                   Or Image URL (Optional)
                                 </label>
                                 <input
                                   type="text"
                                   placeholder="https://..."
                                   className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-indigo-600"
                                   value={member.imageUrl || ''}
                                   onChange={(e) => {
                                     const next = [...(siteSettings.aboutUsMembers || [])];
                                     next[idx] = { ...member, imageUrl: e.target.value };
                                     setSiteSettings({ ...siteSettings, aboutUsMembers: next });
                                   }}
                                 />
                               </div>
                             </div>
                           </div>
                         ))}
                       </div>
                     ) : (
                       <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-3">
                         এখনো কোনো কাস্টম সদস্য যোগ করা হয়নি। উপরে &ldquo;Add Member&rdquo; বাটনে ক্লিক করে Founder, Developer, Incharge, Shareholder বা কাস্টম পদবির সদস্য যোগ করুন।
                       </p>
                     )}
                   </div>

                   {/* OUR POLICY Editor (Highlighted Multicolor Card in Footer) */}
                   <div className="p-6 rounded-3xl bg-gradient-to-br from-rose-50/70 via-amber-50/60 to-cyan-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-slate-900 border-2 border-indigo-200/80 dark:border-indigo-700/60 space-y-4">
                     <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                       <div>
                         <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                           <FileText className="w-5 h-5 text-rose-600" /> OUR POLICY (Website Policy &amp; Rules)
                         </h4>
                         <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                           ওয়েবসাইটের সকল নীতিমালা (যেমন: অফেরতযোগ্য কোর্স ফি, প্রাইভেট গ্রুপ ও ব্যবহারের নিয়মাবলি) এখানে লিখে রাখুন। ফুটারে রঙিন হাইলাইট বক্সে সবাই দেখতে পাবে।
                         </p>
                       </div>
                       <button
                         type="button"
                         onClick={() => {
                           saveData('restored_settings', siteSettings);
                           pushServerCatalog({ settings: siteSettings });
                           window.dispatchEvent(new Event('uop-settings-updated'));
                           showToast('ABOUT US এবং OUR POLICY সংরক্ষিত হয়েছে!');
                         }}
                         className="px-4 py-2.5 bg-slate-900 dark:bg-blue-600 hover:opacity-95 text-white rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0"
                       >
                         <Save className="w-3.5 h-3.5" /> Save Policy &amp; About Us
                       </button>
                     </div>

                     <div className="space-y-3">
                       <div className="space-y-1">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                           Section Title
                         </label>
                         <input
                           type="text"
                           placeholder="OUR POLICY"
                           className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-black text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                           value={siteSettings.ourPolicyTitle ?? 'OUR POLICY'}
                           onChange={(e) => setSiteSettings({ ...siteSettings, ourPolicyTitle: e.target.value })}
                         />
                       </div>
                       <div className="space-y-1">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                           Website Policy Details (Each line displays as a highlighted point)
                         </label>
                         <textarea
                           rows={5}
                           placeholder="১. কোর্স ফি অফেরতযোগ্য (Non-Refundable)..."
                           className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600 leading-relaxed"
                           value={siteSettings.ourPolicyText ?? ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, ourPolicyText: e.target.value })}
                         />
                       </div>
                     </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                     <Users className="w-5 h-5 text-blue-600" /> Official Community Channels (Home Page Links)
                   </h3>
                   <p className="text-xs text-slate-500 dark:text-slate-400">
                     হোমপেজের Official Group, Telegram Group এবং Official WhatsApp Number সেকশনের লিংক ও নম্বর এখান থেকে পরিবর্তন করুন। সেটিংস Save করলে সাথে সাথে হোমপেজে আপডেট হবে।
                   </p>

                   <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Official Group (Facebook Link)</label>
                         <input
                           type="url"
                           placeholder="https://facebook.com/groups/..."
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white"
                           value={siteSettings.officialFbGroupUrl || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialFbGroupUrl: e.target.value })}
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Telegram Group Link</label>
                         <input
                           type="url"
                           placeholder="https://t.me/..."
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white"
                           value={siteSettings.officialTelegramGroupUrl || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialTelegramGroupUrl: e.target.value })}
                         />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-2">Official WhatsApp Number</label>
                         <input
                           type="text"
                           placeholder="+880 1XXX-XXXXXX"
                           className="w-full px-5 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 transition-all outline-none text-slate-900 dark:text-white tabular-nums"
                           value={siteSettings.officialWhatsappNumber || ''}
                           onChange={(e) => setSiteSettings({ ...siteSettings, officialWhatsappNumber: e.target.value })}
                         />
                      </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <div className="space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                         <div>
                            <h3 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                              <ImageIcon className="w-5 h-5 text-indigo-600" /> Home Sliding Photo Showcase ({(siteSettings.galleryImages || []).length} Photos)
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              এখানে অসংখ্য ছবি আপলোড বা লিংক যুক্ত করতে পারবেন। ছবিগুলো হোমপেজে ২/৩ সারিতে প্রিমিয়াম স্টাইলে ক্রমাগত স্লাইড হতে থাকবে।
                            </p>
                         </div>
                         <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                            <label className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer shadow-lg shadow-indigo-600/20 transition-all">
                               {uploadingGalleryImages ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                               {uploadingGalleryImages ? 'Uploading...' : 'Upload Any Size (Auto-Fit)'}
                               <input
                                 type="file"
                                 multiple
                                 accept="image/*"
                                 disabled={uploadingGalleryImages}
                                 className="hidden"
                                 onChange={(e) => {
                                   handleGalleryFileUpload(e.target.files);
                                   e.target.value = '';
                                 }}
                               />
                            </label>
                         </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                         <div className="md:col-span-5">
                            <input
                              type="url"
                              placeholder="Optional external image URL (https://...)"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                              value={galleryUrlInput}
                              onChange={(e) => setGalleryUrlInput(e.target.value)}
                            />
                         </div>
                         <div className="md:col-span-4">
                            <input
                              type="text"
                              placeholder="Optional caption / batch label"
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold text-xs text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                              value={galleryCaptionInput}
                              onChange={(e) => setGalleryCaptionInput(e.target.value)}
                            />
                         </div>
                         <div className="md:col-span-3">
                            <button
                              type="button"
                              onClick={handleAddGalleryUrl}
                              className="w-full h-full min-h-[42px] px-4 py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all"
                            >
                              <Plus className="w-4 h-4" /> Add Image URL
                            </button>
                         </div>
                      </div>

                      {(siteSettings.galleryImages || []).length === 0 ? (
                        <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-center bg-slate-50/50 dark:bg-slate-900/40">
                           <ImageIcon className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                           <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                             এখনো কোনো গ্যালারি ছবি যোগ করা হয়নি। উপরে “Upload Photos” বাটনে ক্লিক করে একসাথে অনেকগুলো ছবি আপলোড করুন।
                           </p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                           {(siteSettings.galleryImages || []).map((img) => (
                             <div
                               key={img.id}
                               className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-700 shadow-sm"
                             >
                               <img
                                 src={img.url}
                                 alt={img.caption || 'Gallery showcase item'}
                                 referrerPolicy="no-referrer"
                                 className="w-full h-full object-cover"
                               />
                               {img.caption && (
                                 <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-slate-950/75 text-white text-[10px] font-semibold truncate">
                                   {img.caption}
                                 </div>
                               )}
                               <button
                                 type="button"
                                 onClick={() => handleDeleteGalleryImage(img)}
                                 aria-label="Delete gallery image"
                                 className="absolute top-2 right-2 p-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white shadow-md opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                               >
                                 <Trash2 className="w-3.5 h-3.5" />
                               </button>
                             </div>
                           ))}
                        </div>
                      )}
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                     <Layers className="text-blue-600" /> Branding &amp; Ownership
                   </h3>
                   
                   <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-6">
                         <div className="flex flex-col items-center p-8 bg-slate-50 dark:bg-slate-950/50 rounded-[3rem] border border-slate-100 dark:border-slate-800 shadow-inner">
                            <div className="relative group">
                               <div className="w-40 h-40 bg-white dark:bg-slate-900 rounded-[2.5rem] overflow-hidden border-4 border-white dark:border-slate-800 shadow-xl">
                                  {siteSettings.ownerImage ? <img src={siteSettings.ownerImage} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center bg-slate-100 font-black text-slate-300 uppercase text-[10px]">No Photo</div>}
                               </div>
                               <label className="absolute -bottom-2 -right-2 p-3 bg-blue-600 text-white rounded-2xl cursor-pointer shadow-xl hover:scale-110 transition-all border-4 border-white dark:border-slate-900 z-10">
                                  <Camera size={20} />
                                  <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'FOUNDER')} />
                               </label>
                            </div>
                            <p className="text-[10px] font-black text-slate-400 uppercase mt-4 tracking-[0.2em]">Founder Photo</p>
                         </div>
                      </div>
                      
                      <div className="space-y-6 flex flex-col justify-center">
                         <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Founder Name</label>
                            <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.ownerName} onChange={e => setSiteSettings({...siteSettings, ownerName: e.target.value})} />
                         </div>
                         <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Founder Title</label>
                            <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.ownerTitle} onChange={e => setSiteSettings({...siteSettings, ownerTitle: e.target.value})} />
                         </div>
                         <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Organization</label>
                            <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.ownerOrganization} onChange={e => setSiteSettings({...siteSettings, ownerOrganization: e.target.value})} />
                         </div>
                      </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                     <Layers className="text-purple-600" /> Technical Developer Info
                   </h3>

                   <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-6">
                         <div className="flex flex-col items-center p-8 bg-slate-50 dark:bg-slate-950/50 rounded-[3rem] border border-slate-100 dark:border-slate-800 shadow-inner">
                            <div className="relative group">
                               <div className="w-40 h-40 bg-white dark:bg-slate-900 rounded-[2.5rem] overflow-hidden border-4 border-white dark:border-slate-800 shadow-xl">
                                  {siteSettings.developerImage ? <img src={siteSettings.developerImage} className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center bg-slate-100 font-black text-slate-300 uppercase text-[10px]">No Photo</div>}
                               </div>
                               <label className="absolute -bottom-2 -right-2 p-3 bg-purple-600 text-white rounded-2xl cursor-pointer shadow-xl hover:scale-110 transition-all border-4 border-white dark:border-slate-900 z-10">
                                  <Camera size={20} />
                                  <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'DEVELOPER')} />
                               </label>
                            </div>
                            <p className="text-[10px] font-black text-slate-400 uppercase mt-4 tracking-[0.2em]">Developer Photo</p>
                         </div>
                      </div>
                      
                      <div className="space-y-6 flex flex-col justify-center">
                         <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Developer Name</label>
                            <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.developerName} onChange={e => setSiteSettings({...siteSettings, developerName: e.target.value})} />
                         </div>
                         <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Developer Title</label>
                            <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.developerTitle} onChange={e => setSiteSettings({...siteSettings, developerTitle: e.target.value})} />
                         </div>
                      </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                     <PlayCircle className="text-red-600" /> Social Links &amp; Platforms
                   </h3>

                   <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Facebook Page/Profile URL</label>
                         <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.facebookUrl} onChange={e => setSiteSettings({...siteSettings, facebookUrl: e.target.value})} />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">YouTube Channel URL</label>
                         <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.youtubeUrl} onChange={e => setSiteSettings({...siteSettings, youtubeUrl: e.target.value})} />
                      </div>
                   </div>

                   <hr className="border-slate-100 dark:border-slate-800" />

                   <div className="flex flex-wrap items-center justify-between gap-3">
                     <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                       <CreditCard className="text-emerald-600" /> Payment Recipient Numbers (Manual Send Money + TrxID)
                     </h3>
                     <button
                       type="button"
                       onClick={async () => {
                         saveData('restored_settings', siteSettings);
                         await pushServerCatalog({ settings: siteSettings });
                         window.dispatchEvent(new Event('uop-settings-updated'));
                         await refreshGatewayConfig();
                         showToast('Payment Recipient Numbers সংরক্ষিত হয়েছে!');
                       }}
                       className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold"
                     >
                       Save Numbers
                     </button>
                   </div>

                   <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">bKash Personal</label>
                         <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.bkashNumber} onChange={e => setSiteSettings({...siteSettings, bkashNumber: e.target.value})} placeholder="017XXXXXXXX" />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Nagad Personal</label>
                         <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.nagadNumber} onChange={e => setSiteSettings({...siteSettings, nagadNumber: e.target.value})} placeholder="017XXXXXXXX" />
                      </div>
                      <div className="space-y-2">
                         <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest px-2">Rocket Personal</label>
                         <input className="w-full px-6 py-4 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl font-black focus:bg-white dark:focus:bg-slate-900 transition-all outline-none text-slate-900 dark:text-white" value={siteSettings.rocketNumber} onChange={e => setSiteSettings({...siteSettings, rocketNumber: e.target.value})} placeholder="017XXXXXXXX" />
                      </div>
                   </div>

                   {/* Automated Payment Gateway Setup (SSLCommerz & Direct bKash PGW) */}
                   <div className="pt-8 mt-8 border-t border-slate-100 dark:border-slate-800 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                            <ShieldCheck className="text-emerald-600" /> Automated Payment Gateway (SSLCommerz &amp; bKash PGW)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            SSLCommerz যুক্ত করলে bKash, Nagad, Rocket, VISA/Mastercard ও Net Banking-এ অটোমেটিক টাকা কেটে কোর্স আনলক হবে। কীগুলো সার্ভারে সুরক্ষিত থাকে।
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                              gatewayConfigSummary?.sslConfigured
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            SSLCommerz: {gatewayConfigSummary?.sslConfigured ? (gatewayConfigSummary.sslIsSandbox ? 'Sandbox API' : 'Live') : 'Not Set'}
                          </span>
                          <span
                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                              gatewayConfigSummary?.bkashConfigured
                                ? 'bg-pink-100 text-pink-700 dark:bg-pink-950/60 dark:text-pink-300'
                                : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            bKash PGW: {gatewayConfigSummary?.bkashConfigured ? (gatewayConfigSummary.bkashIsSandbox ? 'Sandbox' : 'Live') : 'Optional'}
                          </span>
                        </div>
                      </div>

                      <form
                        onSubmit={handleSaveGatewayConfig}
                        className="p-6 sm:p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-6"
                      >
                        {/* SSLCommerz Credentials */}
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                              1. SSLCommerz Credentials (bKash + Nagad + Rocket + Cards + Bank)
                            </h4>
                            {gatewayConfigSummary?.sslSource === 'ADMIN_PANEL' && (
                              <button
                                type="button"
                                onClick={() => handleClearGatewayConfig('SSL')}
                                className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
                              >
                                Clear Saved SSL Keys
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-1.5">
                              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                SSLCommerz Store ID {gatewayConfigSummary?.sslStoreIdMasked ? `(${gatewayConfigSummary.sslStoreIdMasked})` : ''}
                              </label>
                              <input
                                type="text"
                                placeholder={gatewayConfigSummary?.sslStoreIdMasked || 'যেমন: unknown67abc...'}
                                value={gatewayForm.sslStoreId}
                                onChange={(e) => setGatewayForm((p) => ({ ...p, sslStoreId: e.target.value }))}
                                className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                Store Password {gatewayConfigSummary?.hasSslStorePasswd ? '(Saved — পরিবর্তন করতে নতুন দিন)' : ''}
                              </label>
                              <input
                                type="password"
                                autoComplete="new-password"
                                placeholder={gatewayConfigSummary?.hasSslStorePasswd ? '••••••••••' : 'SSLCommerz Store Password'}
                                value={gatewayForm.sslStorePasswd}
                                onChange={(e) => setGatewayForm((p) => ({ ...p, sslStorePasswd: e.target.value }))}
                                className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                              />
                            </div>

                            <div className="space-y-1.5">
                              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest px-1">
                                Environment Mode
                              </label>
                              <select
                                value={gatewayForm.sslIsSandbox ? 'sandbox' : 'live'}
                                onChange={(e) =>
                                  setGatewayForm((p) => ({ ...p, sslIsSandbox: e.target.value === 'sandbox' }))
                                }
                                className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                              >
                                <option value="sandbox">Sandbox Test Mode (sandbox.sslcommerz.com)</option>
                                <option value="live">Live Production (securepay.sslcommerz.com)</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        <hr className="border-slate-200 dark:border-slate-800" />

                        {/* Optional Direct bKash Tokenized PGW */}
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                              2. Direct bKash Merchant API (Optional — SSLCommerz ছাড়া সরাসরি bKash PGW চাইলে)
                            </h4>
                            {gatewayConfigSummary?.bkashSource === 'ADMIN_PANEL' && (
                              <button
                                type="button"
                                onClick={() => handleClearGatewayConfig('BKASH')}
                                className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline"
                              >
                                Clear Saved bKash Keys
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <input
                              type="text"
                              placeholder={gatewayConfigSummary?.bkashAppKeyMasked ? `App Key (${gatewayConfigSummary.bkashAppKeyMasked})` : 'bKash App Key'}
                              value={gatewayForm.bkashAppKey}
                              onChange={(e) => setGatewayForm((p) => ({ ...p, bkashAppKey: e.target.value }))}
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder={gatewayConfigSummary?.hasBkashAppSecret ? 'App Secret (Saved)' : 'bKash App Secret'}
                              value={gatewayForm.bkashAppSecret}
                              onChange={(e) => setGatewayForm((p) => ({ ...p, bkashAppSecret: e.target.value }))}
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <input
                              type="text"
                              placeholder={gatewayConfigSummary?.bkashUsernameMasked ? `Username (${gatewayConfigSummary.bkashUsernameMasked})` : 'bKash Merchant Username'}
                              value={gatewayForm.bkashUsername}
                              onChange={(e) => setGatewayForm((p) => ({ ...p, bkashUsername: e.target.value }))}
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder={gatewayConfigSummary?.hasBkashPassword ? 'Password (Saved)' : 'bKash Merchant Password'}
                              value={gatewayForm.bkashPassword}
                              onChange={(e) => setGatewayForm((p) => ({ ...p, bkashPassword: e.target.value }))}
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <select
                              value={gatewayForm.bkashIsSandbox ? 'sandbox' : 'live'}
                              onChange={(e) =>
                                setGatewayForm((p) => ({ ...p, bkashIsSandbox: e.target.value === 'sandbox' }))
                              }
                              className="w-full px-4 py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            >
                              <option value="sandbox">bKash Sandbox Mode</option>
                              <option value="live">bKash Live Production</option>
                            </select>
                          </div>
                        </div>

                        {gatewayTestResult && (
                          <div
                            className={`p-3.5 rounded-2xl border text-xs font-bold ${
                              gatewayTestResult.ok
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            [{gatewayTestResult.gateway}] {gatewayTestResult.message}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={testingGateway !== null}
                              onClick={() => handleTestGatewayConnection('SSLCOMMERZ')}
                              className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              {testingGateway === 'SSLCOMMERZ' ? 'Testing SSLCommerz...' : 'Test SSLCommerz'}
                            </button>
                            <button
                              type="button"
                              disabled={testingGateway !== null}
                              onClick={() => handleTestGatewayConnection('BKASH')}
                              className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              {testingGateway === 'BKASH' ? 'Testing bKash...' : 'Test bKash PGW'}
                            </button>
                          </div>

                          <button
                            type="submit"
                            disabled={savingGatewayConfig}
                            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
                          >
                            {savingGatewayConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                            Save Gateway Keys
                          </button>
                        </div>
                      </form>
                   </div>

                   <div className="pt-10 mt-10 border-t border-slate-100 dark:border-slate-800 space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="text-xl font-black uppercase italic tracking-tighter text-slate-900 dark:text-white flex items-center gap-3">
                          <ShieldCheck className="text-blue-600" /> Admin Login &amp; 2-Step Verification (Email &amp; Number OTP)
                        </h3>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                              securityForm.smtpConfigured
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {securityForm.smtpConfigured ? 'SMTP Email Active' : 'Email Preview Mode'}
                          </span>
                          <span
                            className={`px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-wider ${
                              securityForm.smsConfigured
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {securityForm.smsConfigured ? 'SMS OTP Active' : 'SMS Preview Mode'}
                          </span>
                        </div>
                      </div>

                      <form
                        onSubmit={handleSaveAdminSecurity}
                        className="p-6 sm:p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-6"
                      >
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div>
                              <p className="text-sm font-black text-slate-900 dark:text-white">
                                Email OTP 2FA
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                অ্যাডমিন লগইনে ৬-সংখ্যার ইমেইল ভেরিফিকেশন কোড।
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSecurityForm((prev) => ({
                                  ...prev,
                                  emailVerificationEnabled: !prev.emailVerificationEnabled,
                                }))
                              }
                              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition-colors ${
                                securityForm.emailVerificationEnabled
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {securityForm.emailVerificationEnabled ? 'ON' : 'OFF'}
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                            <div>
                              <p className="text-sm font-black text-slate-900 dark:text-white">
                                Number (Phone) OTP 2FA
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                অ্যাডমিন লগইনে মোবাইল নম্বরে ৬-সংখ্যার SMS OTP।
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSecurityForm((prev) => ({
                                  ...prev,
                                  phoneVerificationEnabled: !prev.phoneVerificationEnabled,
                                }))
                              }
                              className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider shrink-0 transition-colors ${
                                securityForm.phoneVerificationEnabled
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {securityForm.phoneVerificationEnabled ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Admin Login ID (Username)
                            </label>
                            <input
                              type="text"
                              required
                              minLength={3}
                              placeholder="e.g. admin_uop"
                              value={securityForm.adminUsername}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({
                                  ...prev,
                                  adminUsername: e.target.value.replace(/[^a-zA-Z0-9_.-]/g, ''),
                                }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-mono font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Registered Admin Verification Email
                            </label>
                            <input
                              type="email"
                              required
                              placeholder="admin@example.com"
                              value={securityForm.adminEmail}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({ ...prev, adminEmail: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Registered Admin Verification Phone (Number OTP)
                            </label>
                            <input
                              type="tel"
                              placeholder="017XXXXXXXX"
                              value={securityForm.adminPhone}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({ ...prev, adminPhone: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Default Admin Login OTP Channel
                            </label>
                            <select
                              value={securityForm.defaultOtpChannel}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({
                                  ...prev,
                                  defaultOtpChannel: e.target.value === 'phone' ? 'phone' : 'email',
                                }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            >
                              <option value="email">Email OTP</option>
                              <option value="phone">Number (SMS) OTP</option>
                            </select>
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Current Password (Only to Change Password)
                            </label>
                            <input
                              type="password"
                              autoComplete="current-password"
                              placeholder="••••••••"
                              value={securityForm.currentPassword}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({
                                  ...prev,
                                  currentPassword: e.target.value,
                                }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              New Password (Min 8 Chars, Optional)
                            </label>
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder="Leave empty to keep current"
                              value={securityForm.newPassword}
                              onChange={(e) =>
                                setSecurityForm((prev) => ({ ...prev, newPassword: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>
                        </div>

                        {securityError && (
                          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                            {securityError}
                          </div>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={savingSecurity}
                            className="px-6 py-3.5 bg-slate-900 dark:bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
                          >
                            {savingSecurity ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <KeyRound className="w-4 h-4" />
                            )}
                            Save Admin Security Settings
                          </button>
                        </div>
                      </form>

                      {/* Fixed Email & Number OTP Sender + Gateway Configuration (Persisted in Supabase) */}
                      <form
                        onSubmit={handleSaveOtpSender}
                        className="p-6 sm:p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-6"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                              <Send className="w-5 h-5 text-blue-600" /> Fixed OTP Sender &amp; Gateway Settings (Email &amp; Number OTP)
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                              এখানে যে Fixed Email এবং Fixed Phone Number সেভ করবেন, লাইভ ওয়েবসাইটে Admin ও Student লগইনের সময় অটোমেটিক সেই ইমেইল ও নম্বর থেকেই OTP যাবে এবং যেকোনো সময় এখান থেকে পরিবর্তন করা যাবে।
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-[10px] font-black uppercase tracking-wider shrink-0 ${
                              cloudStorageStatus.configured
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            <Database className="w-3.5 h-3.5" />
                            {cloudStorageStatus.configured
                              ? cloudStorageStatus.hydrated
                                ? `${cloudStorageStatus.providerLabel} Active`
                                : `${cloudStorageStatus.providerLabel} Connecting...`
                              : 'Local Storage (Connect Supabase in .env)'}
                          </span>
                        </div>

                        {cloudStorageStatus.lastSyncError && (
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300">
                            Cloud Storage Sync Notice: {cloudStorageStatus.lastSyncError}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Fixed Sender Email (OTP From Email) *
                            </label>
                            <input
                              type="email"
                              required
                              placeholder="noreply@yourdomain.com"
                              value={otpSenderForm.senderEmail}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, senderEmail: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Sender Brand Name
                            </label>
                            <input
                              type="text"
                              placeholder="Unknown Of Physics"
                              value={otpSenderForm.senderName}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, senderName: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>

                          <div className="space-y-2">
                            <label className="block text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest px-1">
                              Fixed Sender Number (OTP From Number)
                            </label>
                            <input
                              type="tel"
                              placeholder="017XXXXXXXX"
                              value={otpSenderForm.senderPhone}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, senderPhone: e.target.value }))
                              }
                              className="w-full px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
                              <Mail className="w-4 h-4 text-blue-600" /> Email OTP Delivery Gateway (HTTPS / SMTP)
                            </p>
                            <span className="text-[10px] font-bold text-slate-400">
                              Source: {otpSenderForm.smtpSource === 'ADMIN_PANEL' ? 'Admin Panel' : otpSenderForm.smtpSource === 'ENV' ? 'Server .env' : 'Not Configured'}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
                            <select
                              value={otpSenderForm.emailProvider}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({
                                  ...prev,
                                  emailProvider: e.target.value as 'SMTP' | 'APPS_SCRIPT' | 'BREVO_API' | 'RESEND_API',
                                }))
                              }
                              className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            >
                              <option value="APPS_SCRIPT">Google Apps Script (Free Gmail HTTPS)</option>
                              <option value="BREVO_API">Brevo HTTPS API (Free 300/Day)</option>
                              <option value="RESEND_API">Resend HTTPS API (Port 443)</option>
                              <option value="SMTP">Standard SMTP (587/465)</option>
                            </select>

                            {otpSenderForm.emailProvider === 'APPS_SCRIPT' && (
                              <>
                                <input
                                  type="url"
                                  placeholder="https://script.google.com/macros/s/.../exec"
                                  value={otpSenderForm.emailWebhookUrl}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, emailWebhookUrl: e.target.value }))
                                  }
                                  className="lg:col-span-2 px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                                <input
                                  type="password"
                                  autoComplete="new-password"
                                  placeholder={otpSenderForm.hasSmtpPass ? '•••••••• (Saved)' : 'Optional Secret Token'}
                                  value={otpSenderForm.smtpPass}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, smtpPass: e.target.value }))
                                  }
                                  className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                              </>
                            )}

                            {(otpSenderForm.emailProvider === 'BREVO_API' || otpSenderForm.emailProvider === 'RESEND_API') && (
                              <input
                                type="password"
                                autoComplete="new-password"
                                placeholder={
                                  otpSenderForm.hasSmtpPass
                                    ? '•••••••• (Saved — enter only to change)'
                                    : otpSenderForm.emailProvider === 'BREVO_API'
                                    ? 'Brevo API Key (xkeysib-...)'
                                    : 'Resend API Key (re_...)'
                                }
                                value={otpSenderForm.smtpPass}
                                onChange={(e) =>
                                  setOtpSenderForm((prev) => ({ ...prev, smtpPass: e.target.value }))
                                }
                                className="lg:col-span-3 px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                              />
                            )}

                            {otpSenderForm.emailProvider === 'SMTP' && (
                              <>
                                <input
                                  type="text"
                                  placeholder="SMTP Host (e.g. smtp.gmail.com)"
                                  value={otpSenderForm.smtpHost}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, smtpHost: e.target.value }))
                                  }
                                  className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                                <input
                                  type="number"
                                  placeholder="Port (587)"
                                  value={otpSenderForm.smtpPort}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, smtpPort: e.target.value }))
                                  }
                                  className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                                <input
                                  type="text"
                                  placeholder="SMTP Username / Email"
                                  value={otpSenderForm.smtpUser}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, smtpUser: e.target.value }))
                                  }
                                  className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                                <input
                                  type="password"
                                  autoComplete="new-password"
                                  placeholder={
                                    otpSenderForm.hasSmtpPass
                                      ? '•••••••• (Saved — enter only to change)'
                                      : 'SMTP App Password'
                                  }
                                  value={otpSenderForm.smtpPass}
                                  onChange={(e) =>
                                    setOtpSenderForm((prev) => ({ ...prev, smtpPass: e.target.value }))
                                  }
                                  className="lg:col-span-4 px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                                />
                              </>
                            )}
                          </div>

                          {otpSenderForm.emailProvider === 'APPS_SCRIPT' && (
                            <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2 text-[11px] text-slate-700 dark:text-slate-200">
                              <p className="font-extrabold text-blue-700 dark:text-blue-300">
                                Render Free-তে SMTP timeout এড়াতে ১ মিনিটে আপনার নিজের Gmail দিয়ে ফ্রি HTTPS Email সেটআপ:
                              </p>
                              <p>
                                ১) <span className="font-mono font-bold">script.google.com</span> খুলে <strong>New project</strong>-এ নিচের কোড পেস্ট করুন → ২) <strong>Deploy → New deployment → Web app</strong> (Who has access: <strong>Anyone</strong>) দিন। Authorize করার সময় <em>&ldquo;Google hasn&rsquo;t verified this app&rdquo;</em> দেখালে নিচে <strong>Advanced → Go to Untitled project (unsafe) → Allow</strong> চাপুন (এটি শুধু আপনার নিজের স্ক্রিপ্ট বলে দেখায়; স্টুডেন্টরা কখনোই দেখবে না) → ৩) পাওয়া <span className="font-mono">/exec</span> URL-টি কপি করে উপরের ঘরে বসিয়ে Save করুন (লিংকটি আলাদা ব্রাউজারে ওপেন করে রাখার দরকার নেই)।
                              </p>
                              <pre className="p-2.5 rounded-lg bg-slate-950 text-emerald-300 font-mono text-[10px] overflow-x-auto select-all">{`function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, status: 'Email Relay Ready' })).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  GmailApp.sendEmail(d.to, d.subject, d.text, { htmlBody: d.html, name: d.fromName || 'Unknown Of Physics', replyTo: d.replyTo || d.from });
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`}</pre>
                            </div>
                          )}

                          {otpSenderForm.emailProvider === 'BREVO_API' && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Brevo HTTPS API Port 443 ব্যবহার করে। মেইল যাতে সরাসরি Inbox-এ যায়, সেজন্য @gmail.com/@yahoo.com ব্যবহার না করে আপনার নিজের ভেরিফায়েড ডোমেইন ইমেইল (যেমন noreply@yourdomain.com, যেখানে SPF ও DKIM সেট করা আছে) Fixed Sender Email হিসেবে দিন। আর Gmail ব্যবহার করলে Google Apps Script বেছে নিন।
                            </p>
                          )}

                          {otpSenderForm.emailProvider === 'RESEND_API' && (
                            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              Resend HTTPS API সরাসরি Inbox-এ পাঠাতে আপনার নিজস্ব ডোমেইন Resend Domains-এ SPF/DKIM ভেরিফাই করে Fixed Sender Email হিসেবে দিন (Gmail/Yahoo দিলে DMARC ফেইল হয়ে Spam-এ যাবে)।
                            </p>
                          )}

                          {otpSenderForm.emailProvider === 'SMTP' && (
                            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              সতর্কতা: Render Free Tier-এ SMTP Port 587/465 ব্লক থাকে। সরাসরি Inbox-এ পেতে Gmail SMTP-তে Fixed Sender Email ও SMTP Username একই রাখুন, অথবা উপরে &ldquo;Google Apps Script (Free Gmail HTTPS)&rdquo; ব্যবহার করুন।
                            </p>
                          )}

                          {otpSenderForm.deliverabilityWarning && (
                            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                              Inbox Deliverability Alert: {otpSenderForm.deliverabilityWarning}
                            </div>
                          )}
                        </div>

                        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-2">
                              <Phone className="w-4 h-4 text-emerald-600" /> SMS Number OTP Gateway (Optional if set in .env)
                            </p>
                            <span className="text-[10px] font-bold text-slate-400">
                              Source: {otpSenderForm.smsSource === 'ADMIN_PANEL' ? 'Admin Panel' : otpSenderForm.smsSource === 'ENV' ? 'Server .env' : 'Not Configured'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            <select
                              value={otpSenderForm.smsProvider}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({
                                  ...prev,
                                  smsProvider: e.target.value as 'WEBHOOK' | 'BULKSMSBD' | 'GREENWEB' | 'TWILIO' | 'TEXTBEE',
                                }))
                              }
                              className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            >
                              <option value="TEXTBEE">TextBee (Free Android SIM SMS)</option>
                              <option value="BULKSMSBD">BulkSMSBD (BD Paid)</option>
                              <option value="GREENWEB">GreenWeb / Alpha SMS (Paid)</option>
                              <option value="WEBHOOK">Custom SMS Webhook</option>
                              <option value="TWILIO">Twilio SMS</option>
                            </select>
                            <input
                              type="url"
                              placeholder={
                                otpSenderForm.smsProvider === 'TEXTBEE'
                                  ? 'Optional (Auto: api.textbee.dev)'
                                  : 'Gateway / Webhook URL (HTTPS)'
                              }
                              value={otpSenderForm.smsWebhookUrl}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, smsWebhookUrl: e.target.value }))
                              }
                              className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <input
                              type="password"
                              autoComplete="new-password"
                              placeholder={
                                otpSenderForm.hasSmsApiKey
                                  ? '•••••••• (Saved — enter only to change)'
                                  : otpSenderForm.smsProvider === 'TWILIO'
                                  ? 'Twilio Auth Token'
                                  : otpSenderForm.smsProvider === 'TEXTBEE'
                                  ? 'TextBee API Key'
                                  : 'SMS API Key / Token'
                              }
                              value={otpSenderForm.smsApiKey}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, smsApiKey: e.target.value }))
                              }
                              className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                            <input
                              type="text"
                              placeholder={
                                otpSenderForm.smsProvider === 'TWILIO'
                                  ? 'Sender ID / From Number'
                                  : otpSenderForm.smsProvider === 'TEXTBEE'
                                  ? 'Your Android SIM Number'
                                  : 'Approved SMS Sender ID'
                              }
                              value={otpSenderForm.smsSenderId}
                              onChange={(e) =>
                                setOtpSenderForm((prev) => ({ ...prev, smsSenderId: e.target.value }))
                              }
                              className="px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                            />
                          </div>
                          {(otpSenderForm.smsProvider === 'TWILIO' || otpSenderForm.smsProvider === 'TEXTBEE') && (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                placeholder={
                                  otpSenderForm.smsProvider === 'TEXTBEE'
                                    ? 'TextBee Device ID (Optional যদি ডিফল্ট ডিভাইস সেট থাকে)'
                                    : 'Twilio Account SID (ACxxxxxxxx...)'
                                }
                                value={otpSenderForm.smsAccountSid}
                                onChange={(e) =>
                                  setOtpSenderForm((prev) => ({ ...prev, smsAccountSid: e.target.value }))
                                }
                                className="w-full sm:w-1/2 px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-blue-600"
                              />
                              {otpSenderForm.smsProvider === 'TEXTBEE' && (
                                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  ফ্রি উপায়: textbee.dev-এ ফ্রি অ্যাকাউন্ট খুলে Android ফোনে TextBee অ্যাপ ইনস্টল করলে আপনার নিজের সিম থেকেই ফ্রি/সাধারণ সিম SMS প্যাক দিয়ে OTP ও রেজাল্ট SMS পাঠানো যাবে।
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {otpSenderError && (
                          <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-300">
                            {otpSenderError}
                          </div>
                        )}

                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={testOtpChannel}
                              onChange={(e) =>
                                setTestOtpChannel(e.target.value === 'phone' ? 'phone' : 'email')
                              }
                              className="px-3 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none"
                            >
                              <option value="email">Test Email OTP</option>
                              <option value="phone">Test Number OTP</option>
                            </select>
                            <input
                              type={testOtpChannel === 'email' ? 'email' : 'tel'}
                              placeholder={
                                testOtpChannel === 'email' ? 'test@email.com' : '017XXXXXXXX'
                              }
                              value={testOtpTarget}
                              onChange={(e) => setTestOtpTarget(e.target.value)}
                              className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs text-slate-900 dark:text-white outline-none w-52"
                            />
                            <button
                              type="button"
                              disabled={testingOtp}
                              onClick={handleSendTestOtp}
                              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {testingOtp ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Send className="w-3.5 h-3.5" />
                              )}
                              Test OTP
                            </button>
                          </div>

                          <button
                            type="submit"
                            disabled={savingOtpSender}
                            className="px-6 py-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
                          >
                            {savingOtpSender ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Save className="w-4 h-4" />
                            )}
                            Save Fixed OTP Sender Settings
                          </button>
                        </div>

                        {testOtpResult && (
                          <div
                            className={`p-3.5 rounded-xl border text-xs font-bold space-y-1 ${
                              testOtpResult.ok
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
                            }`}
                          >
                            <p>{testOtpResult.message}</p>
                            {testOtpResult.errorDetail && (
                              <p className="text-amber-700 dark:text-amber-300">
                                কারণ: {testOtpResult.errorDetail}
                              </p>
                            )}
                            {testOtpResult.fromTarget && (
                              <p className="font-mono">From: {testOtpResult.fromTarget}</p>
                            )}
                            {testOtpResult.previewCode && (
                              <p className="font-mono">Preview Test Code: {testOtpResult.previewCode}</p>
                            )}
                          </div>
                        )}
                      </form>

                      {/* Approved Admin Emails & Immediate Block Control */}
                      <div className="p-6 sm:p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                              <ShieldAlert className="w-5 h-5 text-emerald-600" /> Approved Admin Emails &amp; Instant Block Control
                            </h4>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              শুধুমাত্র এই তালিকার অনুমোদিত ইমেইলগুলোই অ্যাডমিন প্যানেলে প্রবেশ করতে পারবে। অন্য কোনো ইমেইল লগইনের চেষ্টা করলে তাৎক্ষণিকভাবে ব্লক হয়ে যাবে।
                            </p>
                          </div>
                          <span className="px-3 py-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider shrink-0 tabular-nums">
                            {adminAccessControl.approvedEmails.length} Approved · {adminAccessControl.blockedEmails.length} Blocked
                          </span>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-3">
                          <input
                            type="email"
                            value={newApprovedEmail}
                            onChange={(e) => setNewApprovedEmail(e.target.value)}
                            placeholder="নতুন অ্যাডমিন ইমেইল লিখুন (e.g. scanner-staff@gmail.com)"
                            className="flex-1 px-5 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-emerald-600"
                          />
                          <select
                            aria-label="Admin Permission Role"
                            value={newApprovedRole}
                            onChange={(e) => setNewApprovedRole(e.target.value as AdminRole)}
                            className="px-4 py-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl font-black text-xs text-slate-900 dark:text-white outline-none focus:border-emerald-600 shrink-0"
                          >
                            <option value="FULL_ADMIN">Full Admin (All Access)</option>
                            <option value="QR_SCANNER">QR Scanner Only</option>
                          </select>
                          <button
                            type="button"
                            disabled={!!accessBusyEmail}
                            onClick={() => handleApproveAdminEmail()}
                            className="px-6 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
                          >
                            {accessBusyEmail === newApprovedEmail.trim().toLowerCase() ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Plus className="w-4 h-4" />
                            )}
                            Approve Email
                          </button>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                            <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                              Approved Emails ({adminAccessControl.approvedEmails.length})
                            </p>
                            {adminAccessControl.approvedEmails.length === 0 ? (
                              <p className="text-xs text-slate-400">No approved emails loaded yet.</p>
                            ) : (
                              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                {adminAccessControl.approvedEmails.map((email) => {
                                  const isPrimary = email === adminAccessControl.primaryEmail;
                                  const emailRole: AdminRole = isPrimary
                                    ? 'FULL_ADMIN'
                                    : adminAccessControl.adminRoles?.[email] === 'QR_SCANNER'
                                    ? 'QR_SCANNER'
                                    : 'FULL_ADMIN';
                                  return (
                                    <div
                                      key={email}
                                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800"
                                    >
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{email}</p>
                                        <span
                                          className={`inline-block mt-0.5 text-[9px] font-black uppercase tracking-wider ${
                                            isPrimary
                                              ? 'text-blue-600 dark:text-blue-400'
                                              : emailRole === 'QR_SCANNER'
                                              ? 'text-amber-600 dark:text-amber-400'
                                              : 'text-emerald-600 dark:text-emerald-400'
                                          }`}
                                        >
                                          {isPrimary
                                            ? 'Primary Super Admin (Full)'
                                            : emailRole === 'QR_SCANNER'
                                            ? 'QR Scanner Only'
                                            : 'Full Admin'}
                                        </span>
                                      </div>
                                      {!isPrimary && (
                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <select
                                            aria-label={`Permission role for ${email}`}
                                            disabled={accessBusyEmail === email}
                                            value={emailRole}
                                            onChange={(e) =>
                                              handleChangeAdminRole(email, e.target.value as AdminRole)
                                            }
                                            className="px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-800 dark:text-slate-200 outline-none"
                                          >
                                            <option value="FULL_ADMIN">Full Admin</option>
                                            <option value="QR_SCANNER">QR Only</option>
                                          </select>
                                          <button
                                            type="button"
                                            disabled={accessBusyEmail === email}
                                            onClick={() => handleBlockAdminEmail(email)}
                                            className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900 text-[10px] font-black uppercase hover:bg-red-600 hover:text-white transition-colors shrink-0"
                                          >
                                            Block
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                            <p className="text-[11px] font-black uppercase tracking-wider text-red-600 dark:text-red-400">
                              Blocked &amp; Unauthorized Attempts ({adminAccessControl.accessRequests.length})
                            </p>
                            {adminAccessControl.accessRequests.length === 0 &&
                            adminAccessControl.blockedEmails.length === 0 ? (
                              <p className="text-xs text-slate-400">
                                এখনো কোনো অননুমোদিত ইমেইল দিয়ে লগইন চেষ্টা করা হয়নি।
                              </p>
                            ) : (
                              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                {adminAccessControl.accessRequests.map((reqItem) => (
                                  <div
                                    key={reqItem.email}
                                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-red-50/60 dark:bg-red-950/30 border border-red-200/80 dark:border-red-900/50"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                        {reqItem.email}
                                      </p>
                                      <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        ID: {reqItem.attemptedUsername} · {reqItem.attempts} attempt(s) · {reqItem.ip}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={accessBusyEmail === reqItem.email}
                                        onClick={() => handleApproveAdminEmail(reqItem.email)}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase hover:bg-emerald-700"
                                      >
                                        Approve &amp; Unblock
                                      </button>
                                      <button
                                        type="button"
                                        disabled={accessBusyEmail === reqItem.email}
                                        onClick={() => handleRemoveAdminAccess(reqItem.email)}
                                        className="px-2 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-black uppercase"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                ))}
                                {adminAccessControl.blockedEmails
                                  .filter((e) => !adminAccessControl.accessRequests.some((r) => r.email === e))
                                  .map((blockedEmail) => (
                                    <div
                                      key={blockedEmail}
                                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-red-50/60 dark:bg-red-950/30 border border-red-200/80 dark:border-red-900/50"
                                    >
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{blockedEmail}</p>
                                        <span className="text-[9px] font-black uppercase text-red-600 dark:text-red-400">Manually Blocked</span>
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          disabled={accessBusyEmail === blockedEmail}
                                          onClick={() => handleApproveAdminEmail(blockedEmail)}
                                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[10px] font-black uppercase hover:bg-emerald-700"
                                        >
                                          Unblock
                                        </button>
                                        <button
                                          type="button"
                                          disabled={accessBusyEmail === blockedEmail}
                                          onClick={() => handleRemoveAdminAccess(blockedEmail)}
                                          className="px-2 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-black uppercase"
                                        >
                                          Remove
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                   </div>

                   <div className="pt-10 mt-10 border-t border-red-100 dark:border-red-900/50">
                      <h3 className="text-xl font-black uppercase italic tracking-tighter text-red-600 flex items-center gap-3 mb-6">
                        <ShieldAlert /> System Danger Zone
                      </h3>
                      <div className="bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50 p-8 rounded-[3rem]">
                         <div className="flex flex-col md:flex-row justify-between items-center gap-6">
                            <div>
                               <p className="font-black text-red-900 dark:text-red-200 uppercase italic">Master System Reset</p>
                               <p className="text-[10px] font-bold text-red-400 uppercase tracking-widest mt-1">Deletes all students, enrollments, certificates &amp; progress. Use with caution.</p>
                            </div>
                            {confirmWipeStudents ? (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={wipingStudents}
                                  onClick={handleWipeAllStudents}
                                  className="px-6 py-4 bg-red-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest hover:bg-red-700 transition-all"
                                >
                                  {wipingStudents ? 'Wiping...' : 'Confirm Master Wipe'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmWipeStudents(false)}
                                  className="px-5 py-4 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-2xl font-black text-[10px] uppercase tracking-widest"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button 
                                type="button"
                                onClick={() => setConfirmWipeStudents(true)}
                                className="px-8 py-4 bg-red-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl shadow-red-100 dark:shadow-none hover:bg-red-700 transition-all shrink-0"
                              >
                                Execute Master Wipe
                              </button>
                            )}
                         </div>
                      </div>
                   </div>

                   <button 
                      type="button"
                      onClick={() => {
                        saveData('restored_settings', siteSettings);
                        pushServerCatalog({ settings: siteSettings });
                        window.dispatchEvent(new Event('uop-settings-updated'));
                        showToast('All Configurations Saved Successfully!');
                      }} 
                      className="w-full sm:w-auto bg-slate-900 dark:bg-blue-600 text-white px-16 py-6 rounded-[2rem] font-black uppercase text-xs tracking-[0.2em] shadow-2xl hover:bg-slate-800 transition-all active:scale-[0.98] mt-10"
                   >
                      Save All Site Configurations
                   </button>
                </section>
             </div>
           )}
        </div>
      </main>

      {editingItem && (
        <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
           <div onClick={() => setEditingItem(null)} className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"></div>
           <div className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-2xl rounded-3xl shadow-2xl p-6 sm:p-8 overflow-y-auto max-h-[90vh] no-scrollbar">
              <div className="flex items-center justify-between gap-4 mb-6">
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  {activeTab === 'courses' ? (editingItem.id ? 'Edit Course' : 'Add Course') : (editingItem.id ? 'Edit Mentor' : 'Add Mentor')}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>
              
              <div className="mb-8 flex flex-col items-center">
                 <div className="relative group">
                    <div className={`${activeTab === 'courses' ? 'w-48 aspect-[16/10] p-2 bg-white dark:bg-slate-900' : 'w-32 aspect-square bg-slate-100 dark:bg-slate-800'} rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 shadow-inner relative flex items-center justify-center`}>
                       {editingItem.imageUrl ? <img src={editingItem.imageUrl} alt={editingItem.title || editingItem.name || 'Preview'} referrerPolicy="no-referrer" className={activeTab === 'courses' ? 'max-w-full max-h-full w-auto h-auto object-contain' : 'w-full h-full object-cover object-top'} /> : <ImageIcon className="w-7 h-7 text-slate-400 dark:text-slate-500" />}
                    </div>
                    <label className="absolute -bottom-2 -right-2 p-2.5 bg-blue-600 text-white rounded-xl cursor-pointer shadow-lg hover:bg-blue-700 transition-all">
                       <Camera size={16} />
                       <input type="file" className="hidden" accept="image/*" onChange={(e) => void handleDirectImageUpload(e, 'ENTITY')} />
                    </label>
                 </div>
                 <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mt-3 tracking-widest text-center">
                   যেকোনো সাইজের ছবি আপলোড করুন — অটোমেটিক ফুল-ফিট সেট হয়ে যাবে
                 </p>
              </div>

              <form onSubmit={activeTab === 'courses' ? handleSaveCourse : handleSaveMentor} className="space-y-5">
                 {activeTab === 'courses' ? (
                   <>
                     <div className="space-y-2">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Course Folder (FREE COURSE / PAID COURSE)</label>
                        <div className="grid grid-cols-2 gap-3">
                          {[
                            { id: 'FREE' as const, label: 'FREE COURSE (৳0 / Free)' },
                            { id: 'PAID' as const, label: 'PAID COURSE (৳ Paid)' },
                          ].map((opt) => {
                            const activeFolder =
                              (editingItem.courseType || getCourseFolderType(editingItem)) === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  const nextPrice =
                                    opt.id === 'FREE'
                                      ? '0'
                                      : parseCoursePriceValue(editingItem.price) > 0
                                      ? editingItem.price
                                      : '500';
                                  setEditingItem({
                                    ...editingItem,
                                    courseType: opt.id,
                                    price: nextPrice,
                                    originalPrice: opt.id === 'FREE' ? '' : editingItem.originalPrice || '',
                                    discountPercent: opt.id === 'FREE' ? null : editingItem.discountPercent ?? null,
                                  });
                                }}
                                className={`px-4 py-3 rounded-xl text-xs font-bold uppercase tracking-wider border transition-colors ${
                                  activeFolder
                                    ? opt.id === 'FREE'
                                      ? 'bg-emerald-600 border-emerald-600 text-white'
                                      : 'bg-blue-600 border-blue-600 text-white'
                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Title</label>
                        <input required className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600" value={editingItem.title} onChange={e => setEditingItem({...editingItem, title: e.target.value})} />
                     </div>
                     <div className="space-y-4">
                        <div className="space-y-2">
                           <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                             Course Category (শ্রেণি নির্বাচন করুন)
                           </label>
                           <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                             {COURSE_CATEGORIES.map((cat) => {
                               const isSelected = resolveCourseCategoryId(editingItem.category) === cat.id;
                               return (
                                 <button
                                   key={cat.id}
                                   type="button"
                                   onClick={() => setEditingItem({ ...editingItem, category: cat.id })}
                                   className={`px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                                     isSelected
                                       ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                                       : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-blue-400'
                                   }`}
                                 >
                                   <span className="text-xs font-extrabold leading-tight">{cat.enLabel}</span>
                                   <span className={`text-[11px] font-bold leading-tight ${isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                                     {cat.bnLabel}
                                   </span>
                                 </button>
                               );
                             })}
                           </div>
                           <input
                             placeholder="অথবা কাস্টম ক্যাটাগরি লিখুন (যেমন: ADMISSION)"
                             className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs uppercase text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600"
                             value={editingItem.category ?? ''}
                             onChange={e => setEditingItem({...editingItem, category: e.target.value.toUpperCase()})}
                           />
                        </div>
                        <div className="space-y-1.5">
                           <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Duration</label>
                           <input className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600" value={editingItem.duration} onChange={e => setEditingItem({...editingItem, duration: e.target.value})} />
                        </div>
                     </div>

                     <div className="p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                       <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          <div className="space-y-1.5">
                             <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                               পূর্বের মূল্য (Strikethrough ৳)
                             </label>
                             <input
                               type="text"
                               placeholder="যেমন: 3550 (ঐচ্ছিক)"
                               className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 tabular-nums outline-none focus:border-blue-600"
                               value={editingItem.originalPrice ?? ''}
                               onChange={e => {
                                 const val = e.target.value;
                                 const origNum = parseCoursePriceValue(val);
                                 const pct = Number(editingItem.discountPercent || 0);
                                 let nextPrice = editingItem.price;
                                 let nextPct = editingItem.discountPercent ?? null;
                                 if (origNum > 0 && pct > 0 && pct < 100) {
                                   nextPrice = String(Math.max(1, Math.round(origNum * (1 - pct / 100))));
                                 } else if (origNum > 0 && parseCoursePriceValue(editingItem.price) > 0 && origNum > parseCoursePriceValue(editingItem.price)) {
                                   nextPct = Math.round(((origNum - parseCoursePriceValue(editingItem.price)) / origNum) * 100);
                                 } else if (!val.trim()) {
                                   nextPct = null;
                                 }
                                 setEditingItem({
                                   ...editingItem,
                                   originalPrice: val,
                                   price: nextPrice,
                                   discountPercent: nextPct,
                                 });
                               }}
                             />
                          </div>
                          <div className="space-y-1.5">
                             <label className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider px-1">
                               ডিসকাউন্ট (% OFF)
                             </label>
                             <input
                               type="number"
                               min={0}
                               max={99}
                               placeholder="যেমন: 25"
                               className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 tabular-nums outline-none focus:border-rose-500"
                               value={editingItem.discountPercent ?? ''}
                               onChange={e => {
                                 const rawPct = e.target.value === '' ? null : Math.min(99, Math.max(0, Number(e.target.value)));
                                 const origNum = parseCoursePriceValue(editingItem.originalPrice);
                                 let nextPrice = editingItem.price;
                                 if (origNum > 0 && rawPct !== null && rawPct > 0) {
                                   nextPrice = String(Math.max(1, Math.round(origNum * (1 - rawPct / 100))));
                                 } else if (origNum > 0 && (rawPct === null || rawPct === 0)) {
                                   nextPrice = String(origNum);
                                 }
                                 const numeric = parseCoursePriceValue(nextPrice);
                                 setEditingItem({
                                   ...editingItem,
                                   discountPercent: rawPct,
                                   price: nextPrice,
                                   courseType: numeric === 0 ? 'FREE' : 'PAID',
                                 });
                               }}
                             />
                          </div>
                          <div className="space-y-1.5">
                             <label className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider px-1">
                               নতুন মূল্য / Offer Price (৳)
                             </label>
                             <input
                               className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-extrabold text-sm text-slate-900 dark:text-white tabular-nums outline-none focus:border-blue-600"
                               value={editingItem.price}
                               onChange={e => {
                                 const val = e.target.value;
                                 const numeric = parseCoursePriceValue(val);
                                 const origNum = parseCoursePriceValue(editingItem.originalPrice);
                                 const nextPct =
                                   origNum > numeric && numeric > 0
                                     ? Math.round(((origNum - numeric) / origNum) * 100)
                                     : null;
                                 setEditingItem({
                                   ...editingItem,
                                   price: val,
                                   discountPercent: nextPct,
                                   courseType: numeric === 0 ? 'FREE' : 'PAID',
                                 });
                               }}
                             />
                          </div>
                       </div>

                       {(() => {
                         const previewMeta = getCourseDiscountMeta(editingItem);
                         if (parseCoursePriceValue(editingItem.price) === 0) return null;
                         return (
                           <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 text-xs">
                             <span className="font-semibold text-slate-500 dark:text-slate-400">
                               স্টুডেন্টদের কার্ডে যেমন দেখাবে:
                             </span>
                             <div className="flex items-baseline gap-2 tabular-nums">
                               {previewMeta.hasDiscount && previewMeta.originalPrice > 0 && (
                                 <span className="line-through text-slate-400 dark:text-slate-500 font-semibold text-sm">
                                   {previewMeta.originalPrice}৳
                                 </span>
                               )}
                               <span className="font-black text-rose-600 dark:text-rose-400 text-lg">
                                 {editingItem.price}৳
                               </span>
                               {previewMeta.hasDiscount && previewMeta.discountPercent > 0 && (
                                 <span className="font-extrabold text-emerald-600 dark:text-emerald-400 text-xs">
                                   {previewMeta.discountPercent}% OFF
                                 </span>
                               )}
                             </div>
                           </div>
                         );
                       })()}
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Access Duration (Days, optional — empty = Lifetime)</label>
                        <input
                          type="number"
                          min={0}
                          placeholder="e.g. 365 (leave empty for lifetime access)"
                          className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 tabular-nums outline-none focus:border-blue-600"
                          value={editingItem.accessDurationDays ?? ''}
                          onChange={e => setEditingItem({ ...editingItem, accessDurationDays: e.target.value === '' ? null : Number(e.target.value) })}
                        />
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Description</label>
                        <textarea rows={4} className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600" value={editingItem.description} onChange={e => setEditingItem({...editingItem, description: e.target.value})} />
                     </div>

                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="space-y-1.5">
                           <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                             Private Facebook Group Link (Optional)
                           </label>
                           <input
                             type="text"
                             placeholder="https://facebook.com/groups/..."
                             className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600"
                             value={editingItem.fbGroupUrl || ''}
                             onChange={(e) => setEditingItem({ ...editingItem, fbGroupUrl: e.target.value })}
                           />
                        </div>
                        <div className="space-y-1.5">
                           <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">
                             Private Telegram Group Link (Optional)
                           </label>
                           <input
                             type="text"
                             placeholder="https://t.me/..."
                             className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600"
                             value={editingItem.telegramGroupUrl || ''}
                             onChange={(e) => setEditingItem({ ...editingItem, telegramGroupUrl: e.target.value })}
                           />
                        </div>
                     </div>

                     <label className="flex items-center gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingItem.isRecentAnnounced !== false}
                          onChange={(e) =>
                            setEditingItem({ ...editingItem, isRecentAnnounced: e.target.checked })
                          }
                          className="w-4 h-4 accent-blue-600 rounded"
                        />
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            Show in Home Recent Announced Slider
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            চালু থাকলে হোমপেজের প্রথম স্লাইডারে সাম্প্রতিক ঘোষিত কোর্স হিসেবে দেখাবে।
                          </p>
                        </div>
                     </label>

                     <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2 px-1">
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            Course Instructors (কোর্সে কারা ক্লাস নিবেন)
                          </label>
                          <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                            {Array.isArray(editingItem.instructorIds) ? editingItem.instructorIds.length : 0} Selected
                          </span>
                        </div>
                        {mentors.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3">
                            কোনো ইন্সট্রাক্টর যুক্ত নেই। Mentors ট্যাব থেকে আগে শিক্ষক যোগ করুন।
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                            {mentors.map((mentor) => {
                              const currentIds: string[] = Array.isArray(editingItem.instructorIds)
                                ? editingItem.instructorIds
                                : [];
                              const selected = currentIds.includes(mentor.id);
                              return (
                                <button
                                  key={mentor.id}
                                  type="button"
                                  onClick={() => {
                                    const nextIds = selected
                                      ? currentIds.filter((id) => id !== mentor.id)
                                      : [...currentIds, mentor.id];
                                    setEditingItem({ ...editingItem, instructorIds: nextIds });
                                  }}
                                  className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-colors ${
                                    selected
                                      ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-900 dark:text-indigo-100'
                                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                                  }`}
                                >
                                  <div className="w-8 h-8 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-700 shrink-0 flex items-center justify-center text-xs font-bold text-slate-600 dark:text-slate-300">
                                    {mentor.imageUrl ? (
                                      <img
                                        src={mentor.imageUrl}
                                        alt={mentor.name}
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <span>{(mentor.name || 'M').trim().slice(0, 1).toUpperCase()}</span>
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold truncate">{mentor.name}</p>
                                    <p className="text-[10px] opacity-75 truncate">{mentor.role || 'Instructor'}</p>
                                  </div>
                                  <span
                                    className={`w-4 h-4 rounded-md border flex items-center justify-center text-[10px] font-black shrink-0 ${
                                      selected
                                        ? 'bg-indigo-600 border-indigo-600 text-white'
                                        : 'border-slate-300 dark:border-slate-600 text-transparent'
                                    }`}
                                  >
                                    ✓
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                     </div>
                   </>
                 ) : (
                   <>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Full Name</label>
                        <input required className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600" value={editingItem.name} onChange={e => setEditingItem({...editingItem, name: e.target.value})} />
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Role / Designation</label>
                        <input className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600" value={editingItem.role} onChange={e => setEditingItem({...editingItem, role: e.target.value})} />
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Organization / University (Optional)</label>
                        <input placeholder="e.g. Dhaka University" className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-sm text-slate-900 dark:text-white dark:placeholder:text-slate-500 outline-none focus:border-blue-600" value={editingItem.affiliation || ''} onChange={e => setEditingItem({...editingItem, affiliation: e.target.value})} />
                     </div>
                     <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider px-1">Bio</label>
                        <textarea rows={3} className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600" value={editingItem.bio} onChange={e => setEditingItem({...editingItem, bio: e.target.value})} />
                     </div>
                   </>
                 )}
                 
                 <button type="submit" className="w-full bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-700 text-white py-3.5 rounded-xl font-bold text-xs tracking-wider uppercase transition-colors mt-4">Save Changes</button>
              </form>
           </div>
        </div>
      )}

      {/* Category Logos Manager Modal (Quick Access from Courses Tab) */}
      {showCategoryLogoModal && (
        <div className="fixed inset-0 z-[155] flex items-center justify-center p-4">
          <div
            onClick={() => setShowCategoryLogoModal(false)}
            className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm"
          />
          <div className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full max-w-3xl rounded-3xl shadow-2xl p-6 sm:p-8 overflow-y-auto max-h-[90vh] no-scrollbar space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Folder &amp; Category Logos (PAID / FREE &amp; Class Six – HSC)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  PAID COURSE, FREE COURSE এবং প্রতিটি শ্রেণির স্কয়ার ফোল্ডারের জন্য কাস্টম লোগো আপলোড বা পরিবর্তন করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCategoryLogoModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close category logos modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Main Folders: PAID COURSE & FREE COURSE */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-2 border-b border-slate-100 dark:border-slate-800">
              {/* PAID COURSE Logo */}
              <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/80 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                    {siteSettings.paidFolderLogoUrl ? (
                      <img
                        src={siteSettings.paidFolderLogoUrl}
                        alt="PAID COURSE"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <FolderOpen className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      PAID COURSE
                    </p>
                    <p className="text-xs font-bold text-indigo-600 dark:text-indigo-400 truncate">
                      পেইড কোর্স ফোল্ডার লোগো
                    </p>
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Logo URL (https://...)"
                  className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-indigo-600"
                  value={siteSettings.paidFolderLogoUrl || ''}
                  onChange={(e) => setSiteSettings({ ...siteSettings, paidFolderLogoUrl: e.target.value })}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                    <Upload size={13} /> Upload PAID Logo
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={(e) => void handleDirectImageUpload(e, 'PAID_FOLDER_LOGO')}
                    />
                  </label>
                  {siteSettings.paidFolderLogoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextSettings = { ...siteSettings, paidFolderLogoUrl: '' };
                        setSiteSettings(nextSettings);
                        saveData('restored_settings', nextSettings);
                        pushServerCatalog({ settings: nextSettings });
                        window.dispatchEvent(new Event('uop-settings-updated'));
                      }}
                      className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* FREE COURSE Logo */}
              <div className="p-4 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                    {siteSettings.freeFolderLogoUrl ? (
                      <img
                        src={siteSettings.freeFolderLogoUrl}
                        alt="FREE COURSE"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <FolderOpen className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      FREE COURSE
                    </p>
                    <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 truncate">
                      ফ্রি কোর্স ফোল্ডার লোগো
                    </p>
                  </div>
                </div>
                <input
                  type="text"
                  placeholder="Logo URL (https://...)"
                  className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-emerald-600"
                  value={siteSettings.freeFolderLogoUrl || ''}
                  onChange={(e) => setSiteSettings({ ...siteSettings, freeFolderLogoUrl: e.target.value })}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                    <Upload size={13} /> Upload FREE Logo
                    <input
                      type="file"
                      className="hidden"
                      accept="image/*"
                      onChange={(e) => void handleDirectImageUpload(e, 'FREE_FOLDER_LOGO')}
                    />
                  </label>
                  {siteSettings.freeFolderLogoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextSettings = { ...siteSettings, freeFolderLogoUrl: '' };
                        setSiteSettings(nextSettings);
                        saveData('restored_settings', nextSettings);
                        pushServerCatalog({ settings: nextSettings });
                        window.dispatchEvent(new Event('uop-settings-updated'));
                      }}
                      className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {COURSE_CATEGORIES.map((cat) => {
                const currentUrl = siteSettings.categoryLogos?.[cat.id] || '';
                return (
                  <div
                    key={cat.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 p-1">
                        {currentUrl ? (
                          <img
                            src={currentUrl}
                            alt={cat.enLabel}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <FolderOpen className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {cat.enLabel}
                        </p>
                        <p className="text-xs font-bold text-blue-600 dark:text-blue-400 truncate">
                          {cat.bnLabel}
                        </p>
                      </div>
                    </div>

                    <input
                      type="text"
                      placeholder="Logo URL (https://...)"
                      className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-xs outline-none text-slate-900 dark:text-white focus:border-blue-600"
                      value={currentUrl}
                      onChange={(e) => {
                        const nextLogos = {
                          ...(siteSettings.categoryLogos || {}),
                          [cat.id]: e.target.value,
                        };
                        setSiteSettings({ ...siteSettings, categoryLogos: nextLogos });
                      }}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                        {uploadingCategoryLogoId === cat.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Upload size={13} />
                        )}
                        {uploadingCategoryLogoId === cat.id
                          ? 'Uploading...'
                          : 'Upload Logo (Free Size)'}
                        <input
                          type="file"
                          className="hidden"
                          accept="image/*"
                          onChange={(e) => {
                            void handleCategoryLogoFileUpload(cat.id, e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {currentUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextLogos = {
                              ...(siteSettings.categoryLogos || {}),
                              [cat.id]: '',
                            };
                            const nextSettings = {
                              ...siteSettings,
                              categoryLogos: nextLogos,
                            };
                            setSiteSettings(nextSettings);
                            saveData('restored_settings', nextSettings);
                            pushServerCatalog({ settings: nextSettings });
                            window.dispatchEvent(new Event('uop-settings-updated'));
                          }}
                          className="px-3.5 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:text-red-500"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  saveData('restored_settings', siteSettings);
                  pushServerCatalog({ settings: siteSettings });
                  window.dispatchEvent(new Event('uop-settings-updated'));
                  setShowCategoryLogoModal(false);
                  showToast('কোর্স ক্যাটাগরির লোগো সফলভাবে সংরক্ষিত হয়েছে!');
                }}
                className="px-6 py-2.5 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white rounded-xl text-xs font-extrabold"
              >
                Save All Logos
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Course Curriculum / Class Manager Modal */}
      {curriculumCourse && (
        <CourseCurriculumModal
          course={curriculumCourse}
          onClose={() => setCurriculumCourse(null)}
          onUpdated={refreshLessonCounts}
        />
      )}

      {/* Course Live, Offline & Practice Exam Manager Modal */}
      {examCourse && (
        <CourseExamManagerModal
          course={examCourse}
          initialMode={examModalInitialMode}
          initialOfflineExamId={examModalOfflineTargetId}
          onExamsChanged={refreshAdminExams}
          onClose={() => {
            setExamCourse(null);
            setExamModalOfflineTargetId(null);
            setExamModalInitialMode('LIVE');
            refreshAdminExams();
          }}
        />
      )}

      {/* Mentor Demo Class Video Preview Modal */}
      {previewMentorClass && (
        <div
          className="fixed inset-0 z-[190] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={() => setPreviewMentorClass(null)}
            className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
          />
          <div className="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  {previewMentorClass.mentorName} · {previewMentorClass.cls.subject}
                </p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white truncate">
                  {previewMentorClass.cls.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMentorClass(null)}
                className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close class player"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-6 bg-slate-950">
              <CourseVideoPlayer
                lesson={{
                  id: previewMentorClass.cls.id,
                  title: previewMentorClass.cls.title,
                  videoUrl: previewMentorClass.cls.videoUrl,
                  video_source: previewMentorClass.cls.videoSource,
                  duration: previewMentorClass.cls.duration || '15:00',
                  notes: previewMentorClass.cls.description,
                  order_index: 1,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Mentor Application Full Details Modal */}
      {selectedMentorApp && (
        <div
          className="fixed inset-0 z-[185] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={() => setSelectedMentorApp(null)}
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
          />
          <div className="relative z-10 w-full max-w-3xl bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-6 max-h-[90vh] flex flex-col">
            <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={
                    selectedMentorApp.imageUrl ||
                    `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
                      selectedMentorApp.name
                    )}`
                  }
                  alt={selectedMentorApp.name}
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-black text-slate-900 dark:text-white truncate">
                      {selectedMentorApp.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                        selectedMentorApp.status === 'APPROVED'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          : selectedMentorApp.status === 'REJECTED'
                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                          : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {selectedMentorApp.status}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-blue-600 dark:text-blue-400">
                    {selectedMentorApp.role}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMentorApp(null)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close mentor details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Mail size={12} /> Email Address
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 break-all">
                    {selectedMentorApp.email}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Phone size={12} /> Phone Number
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {selectedMentorApp.phone || 'Not provided'}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Building2 size={12} /> Affiliation / University
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {selectedMentorApp.affiliation || 'Not specified'}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Briefcase size={12} /> Teaching Experience
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                    {selectedMentorApp.experience || 'Not specified'}
                  </p>
                </div>
              </div>

              {Array.isArray(selectedMentorApp.specialties) && selectedMentorApp.specialties.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Subject Specialties
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectedMentorApp.specialties.map((spec, idx) => (
                      <span
                        key={idx}
                        className="px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-700 dark:text-blue-300"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Full Applicant Bio &amp; Motivation
                </p>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {selectedMentorApp.bio || 'No biography provided.'}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Submitted Demo Classes ({selectedMentorApp.classes?.length || 0})
                </p>
                {Array.isArray(selectedMentorApp.classes) && selectedMentorApp.classes.length > 0 ? (
                  <div className="space-y-2.5">
                    {selectedMentorApp.classes.map((cls, cIdx) => (
                      <div
                        key={cls.id || cIdx}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {cls.title}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {cls.subject}
                            {cls.duration ? ` · ${cls.duration}` : ''}
                            {cls.videoSource ? ` · Source: ${cls.videoSource.toUpperCase()}` : ''}
                          </p>
                          {cls.description && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                              {cls.description}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewMentorClass({
                              mentorName: selectedMentorApp.name,
                              cls,
                            })
                          }
                          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                        >
                          <PlayCircle size={15} /> Watch Demo
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No demo classes attached.</p>
                )}
              </div>

              <p className="text-[11px] font-semibold text-slate-400 tabular-nums">
                Submitted: {new Date(selectedMentorApp.createdAt).toLocaleString()}
                {selectedMentorApp.reviewedAt
                  ? ` · Reviewed: ${new Date(selectedMentorApp.reviewedAt).toLocaleString()}`
                  : ''}
              </p>
            </div>

            {selectedMentorApp.status === 'PENDING' && (
              <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap justify-end gap-3 shrink-0">
                <button
                  type="button"
                  disabled={processingAppId === selectedMentorApp.id}
                  onClick={async () => {
                    await handleRejectMentorApplication(selectedMentorApp.id);
                    setSelectedMentorApp(null);
                  }}
                  className="px-5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-xs font-bold"
                >
                  Reject Application
                </button>
                <button
                  type="button"
                  disabled={processingAppId === selectedMentorApp.id}
                  onClick={async () => {
                    await handleApproveMentorApplication(selectedMentorApp);
                    setSelectedMentorApp(null);
                  }}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <CheckCircle2 size={15} /> Approve &amp; Publish Mentor
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Offscreen Templates for PDF Generation (Single dynamic instance for performance) */}
      <div className="fixed -left-[99999px] top-0 pointer-events-none">
        {downloadingStudent && (
          <>
            <div id="dynamic-student-card" className="inline-block">
              <StudentCardTemplate 
                name={downloadingStudent.user_metadata?.full_name || 'Student'}
                id={downloadingStudent.user_metadata?.studentId || 'UOP-00000'}
                fatherName={downloadingStudent.user_metadata?.fatherName}
                motherName={downloadingStudent.user_metadata?.motherName}
                parentPhone={downloadingStudent.user_metadata?.parentPhone}
                studentPhone={downloadingStudent.user_metadata?.mobile}
                institute={downloadingStudent.user_metadata?.institute}
                gender={downloadingStudent.user_metadata?.gender}
                bloodGroup={downloadingStudent.user_metadata?.bloodGroup}
                photo={downloadingStudent.user_metadata?.avatar_url}
                qrDataUrl={downloadingStudentQrUrl}
                logoUrl={siteSettings.logoUrl}
                backLogoUrl={siteSettings.idCardBackLogoUrl}
                backText={siteSettings.idCardBackText}
                officialEmail={siteSettings.officialEmail}
                officialPhone={siteSettings.officialPhone}
                cardIdPrefix="admin-student-id-card"
              />
            </div>
            
            {downloadingStudent.currentEnrollment && (() => {
              const curr = downloadingStudent.currentEnrollment;
              const matchedVerification = groupVerifications.find(
                (g) =>
                  g.id === curr.enrollment_id ||
                  g.id === curr.id ||
                  (g.userId === downloadingStudent.id && g.courseId === curr.course_id)
              );
              const matchedCourse = courses.find((c) => c.id === curr.course_id);
              return (
                <div id="dynamic-invoice" className="inline-block">
                  <InvoiceTemplate 
                    id={curr.enrollment_id || curr.id}
                    studentName={downloadingStudent.user_metadata?.full_name}
                    studentId={downloadingStudent.user_metadata?.studentId}
                    courseName={curr.course_title || curr.course_name || matchedCourse?.title}
                    amount={String(matchedVerification?.amountPaidBdt ?? curr.price ?? '0')}
                    date={curr.enrolled_at ? curr.enrolled_at.split('T')[0] : new Date().toLocaleDateString()}
                    transactionId={matchedVerification?.transactionId || curr.transaction_id || 'N/A'}
                    gateway={matchedVerification?.gateway || curr.gateway}
                    enrolledByAdminEmail={
                      matchedVerification?.enrolledByAdminEmail || curr.enrolledByAdminEmail
                    }
                    fbGroupUrl={matchedVerification?.fbGroupUrl || matchedCourse?.fbGroupUrl || curr.fbGroupUrl}
                    telegramGroupUrl={matchedVerification?.telegramGroupUrl || matchedCourse?.telegramGroupUrl || curr.telegramGroupUrl}
                    groupJoinCode={matchedVerification?.groupJoinCode || curr.groupJoinCode}
                    groupVerificationStatus={matchedVerification?.groupVerificationStatus || curr.groupVerificationStatus}
                    logoUrl={siteSettings.logoUrl}
                    officialEmail={siteSettings.officialEmail}
                    officialPhone={siteSettings.officialPhone}
                  />
                </div>
              );
            })()}
          </>
        )}
      </div>

      <Footer />
    </div>
  );
}
