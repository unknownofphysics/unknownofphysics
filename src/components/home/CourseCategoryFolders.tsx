import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Folder,
  FolderOpen,
  Loader2,
  MoveRight,
  PlayCircle,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  DEFAULT_SITE_SETTINGS,
  loadCoursesSynced,
  loadEnrollmentCountsSynced,
  loadSettingsSynced,
  safeSetLocal,
} from '../../lib/catalogSync';
import {
  COURSE_CATEGORIES,
  CourseCategoryId,
  CourseFolderType,
  getCourseFolderType,
  resolveCourseCategoryId,
} from '../../lib/courseClassification';
import CoursePriceDisplay from '../course/CoursePriceDisplay';
import { useAuth } from '../auth/AuthProvider';
import PaymentModal from '../enrollment/PaymentModal';
import StudentAuthModal from '../auth/StudentAuthModal';

interface CategoryCourse {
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
  instructorIds?: string[];
}

type ServerEnrollmentStatus = 'ACTIVE' | 'EXPIRED' | 'REFUNDED' | 'REVOKED';

const fallbackGradients: Record<string, string> = {
  blue: 'from-slate-900 to-blue-950',
  green: 'from-slate-900 to-emerald-950',
  purple: 'from-slate-900 to-indigo-950',
  orange: 'from-slate-900 to-rose-950',
};

const FOLDER_THEMES: Record<
  CourseCategoryId,
  {
    tabBg: string;
    activeCard: string;
    idleIconBg: string;
    accentText: string;
    topBar: string;
  }
> = {
  CLASS_6: {
    tabBg: 'bg-sky-500',
    activeCard:
      'border-sky-500 bg-sky-50/70 dark:bg-sky-950/35 shadow-lg shadow-sky-500/10',
    idleIconBg:
      'bg-sky-50 dark:bg-sky-950/50 border-sky-200/80 dark:border-sky-800/70 text-sky-600 dark:text-sky-400',
    accentText: 'text-sky-600 dark:text-sky-400',
    topBar: 'from-sky-500 to-cyan-500',
  },
  CLASS_7: {
    tabBg: 'bg-emerald-500',
    activeCard:
      'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35 shadow-lg shadow-emerald-500/10',
    idleIconBg:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    topBar: 'from-emerald-500 to-teal-500',
  },
  CLASS_8: {
    tabBg: 'bg-amber-500',
    activeCard:
      'border-amber-500 bg-amber-50/70 dark:bg-amber-950/35 shadow-lg shadow-amber-500/10',
    idleIconBg:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-800/70 text-amber-600 dark:text-amber-400',
    accentText: 'text-amber-600 dark:text-amber-400',
    topBar: 'from-amber-500 to-orange-500',
  },
  SSC: {
    tabBg: 'bg-indigo-500',
    activeCard:
      'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/35 shadow-lg shadow-indigo-500/10',
    idleIconBg:
      'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-200/80 dark:border-indigo-800/70 text-indigo-600 dark:text-indigo-400',
    accentText: 'text-indigo-600 dark:text-indigo-400',
    topBar: 'from-indigo-500 to-blue-600',
  },
  HSC_SCIENCE: {
    tabBg: 'bg-rose-500',
    activeCard:
      'border-rose-500 bg-rose-50/70 dark:bg-rose-950/35 shadow-lg shadow-rose-500/10',
    idleIconBg:
      'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/70 text-rose-600 dark:text-rose-400',
    accentText: 'text-rose-600 dark:text-rose-400',
    topBar: 'from-rose-500 to-pink-600',
  },
};

export default function CourseCategoryFolders() {
  const [courses, setCourses] = useState<CategoryCourse[]>([]);
  const [enrollmentCounts, setEnrollmentCounts] = useState<Record<string, number>>({});
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [selectedFolderType, setSelectedFolderType] = useState<CourseFolderType | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<CourseCategoryId | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [enrollmentStatusMap, setEnrollmentStatusMap] = useState<
    Record<string, ServerEnrollmentStatus>
  >({});
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [selectedPaymentCourse, setSelectedPaymentCourse] =
    useState<CategoryCourse | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);

  const classesPanelRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  const { user } = useAuth();

  useEffect(() => {
    let active = true;
    const syncCourses = () => {
      loadCoursesSynced().then((list) => {
        if (!active) return;
        setCourses(Array.isArray(list) ? list : []);
        setLoading(false);
      });
      loadEnrollmentCountsSynced().then((counts) => {
        if (active) setEnrollmentCounts(counts);
      });
    };
    const syncSettings = () => {
      loadSettingsSynced().then((settings) => {
        if (active && settings) {
          setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...settings });
        }
      });
    };

    syncCourses();
    syncSettings();
    window.addEventListener('uop-courses-updated', syncCourses);
    window.addEventListener('uop-settings-updated', syncSettings);
    return () => {
      active = false;
      window.removeEventListener('uop-courses-updated', syncCourses);
      window.removeEventListener('uop-settings-updated', syncSettings);
    };
  }, []);

  const fetchUserStatus = useCallback(async () => {
    if (!user) {
      setEnrollmentStatusMap({});
      return;
    }
    try {
      const res = await fetch(
        `/api/payments/enrollments?userId=${encodeURIComponent(user.id)}&includeAll=true`
      );
      if (res.ok) {
        const data = await res.json();
        const statusMap: Record<string, ServerEnrollmentStatus> = {};
        const activeIds: string[] = [];
        if (Array.isArray(data.enrollments)) {
          for (const enr of data.enrollments) {
            if (enr.courseId && enr.status) {
              statusMap[enr.courseId] = enr.status;
              if (enr.status === 'ACTIVE') activeIds.push(enr.courseId);
            }
          }
        }
        setEnrollmentStatusMap(statusMap);
        safeSetLocal(`enrollments_${user.id}`, activeIds);
      }
    } catch {
      // ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    fetchUserStatus();
  }, [fetchUserStatus]);

  const paidCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'PAID'),
    [courses]
  );

  const freeCourses = useMemo(
    () => courses.filter((c) => getCourseFolderType(c) === 'FREE'),
    [courses]
  );

  const scopedFolderCourses = useMemo(() => {
    if (selectedFolderType === 'PAID') return paidCourses;
    if (selectedFolderType === 'FREE') return freeCourses;
    return [];
  }, [selectedFolderType, paidCourses, freeCourses]);

  const categoryCourseCounts = useMemo(() => {
    const counts: Record<CourseCategoryId, number> = {
      CLASS_6: 0,
      CLASS_7: 0,
      CLASS_8: 0,
      SSC: 0,
      HSC_SCIENCE: 0,
    };
    for (const c of scopedFolderCourses) {
      const resolved = resolveCourseCategoryId(c.category);
      if (resolved) {
        counts[resolved] = (counts[resolved] || 0) + 1;
      }
    }
    return counts;
  }, [scopedFolderCourses]);

  const activeCategoryMeta = useMemo(
    () => COURSE_CATEGORIES.find((cat) => cat.id === selectedCategory) || null,
    [selectedCategory]
  );

  const selectedCategoryCourses = useMemo(() => {
    if (!selectedFolderType || !selectedCategory) return [];
    return scopedFolderCourses.filter(
      (c) => resolveCourseCategoryId(c.category) === selectedCategory
    );
  }, [scopedFolderCourses, selectedFolderType, selectedCategory]);

  const handleSelectMainFolder = (folderType: CourseFolderType) => {
    if (selectedFolderType === folderType) {
      setSelectedFolderType(null);
      setSelectedCategory(null);
      return;
    }
    setSelectedFolderType(folderType);
    setSelectedCategory(null);
    window.setTimeout(() => {
      classesPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
  };

  const handleSelectClassFolder = (catId: CourseCategoryId) => {
    const next = selectedCategory === catId ? null : catId;
    setSelectedCategory(next);
    if (next) {
      window.setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
    }
  };

  const handleEnrollAction = async (course: CategoryCourse) => {
    const status = enrollmentStatusMap[course.id];
    if (status === 'ACTIVE') {
      navigate(`/dashboard/courses/${course.id}`);
      return;
    }

    if (!user) {
      setIsAuthOpen(true);
      return;
    }

    const folderType = getCourseFolderType(course);
    if (folderType === 'PAID') {
      setSelectedPaymentCourse(course);
      setIsPaymentModalOpen(true);
      return;
    }

    setEnrollingId(course.id);
    try {
      await fetch('/api/payments/enroll-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          courseId: course.id,
          courseTitle: course.title,
          priceBdt: 0,
          mode: 'AUTO',
        }),
      });
    } catch {
      // ignore
    }

    await fetchUserStatus();
    setEnrollingId(null);
    navigate(`/dashboard/courses/${course.id}`);
  };

  const primaryFolders: Array<{
    type: CourseFolderType;
    enLabel: string;
    bnLabel: string;
    count: number;
    logoUrl: string;
    tabBg: string;
    activeCard: string;
    idleIconBg: string;
    accentText: string;
    topBar: string;
  }> = [
    {
      type: 'PAID',
      enLabel: 'PAID COURSE',
      bnLabel: 'পেইড কোর্স',
      count: paidCourses.length,
      logoUrl: String(siteSettings.paidFolderLogoUrl || '').trim(),
      tabBg: 'bg-rose-500',
      activeCard:
        'border-rose-500 bg-rose-50/70 dark:bg-rose-950/35 shadow-lg shadow-rose-500/10',
      idleIconBg:
        'bg-rose-50 dark:bg-rose-950/50 border-rose-200/80 dark:border-rose-800/70 text-rose-600 dark:text-rose-400',
      accentText: 'text-rose-600 dark:text-rose-400',
      topBar: 'from-rose-500 to-pink-600',
    },
    {
      type: 'FREE',
      enLabel: 'FREE COURSE',
      bnLabel: 'ফ্রি কোর্স',
      count: freeCourses.length,
      logoUrl: String(siteSettings.freeFolderLogoUrl || '').trim(),
      tabBg: 'bg-emerald-500',
      activeCard:
        'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35 shadow-lg shadow-emerald-500/10',
      idleIconBg:
        'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-800/70 text-emerald-600 dark:text-emerald-400',
      accentText: 'text-emerald-600 dark:text-emerald-400',
      topBar: 'from-emerald-500 to-teal-500',
    },
  ];

  return (
    <section
      id="course-categories"
      aria-label="Paid and Free Course Folders"
      className="bg-slate-50/70 dark:bg-slate-950 py-12 sm:py-16 px-4 sm:px-6 lg:px-8 border-b border-slate-200/80 dark:border-slate-800/80 transition-colors"
    >
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-rose-600 dark:text-rose-400 mb-1.5">
              Course Folders &middot; কোর্স ফোল্ডার
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-50 tracking-tight">
              পেইড অথবা ফ্রি কোর্স ফোল্ডার নির্বাচন করুন
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
              PAID COURSE বা FREE COURSE ফোল্ডারে ক্লিক করলেই Class Six থেকে HSC (Science) পর্যন্ত শ্রেণিভিত্তিক সব কোর্স দেখাবে।
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/courses')}
            className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <span>সকল কোর্স পেজে দেখুন</span>
            <MoveRight className="w-4 h-4" />
          </button>
        </div>

        {/* Outside Top-Level: ONLY PAID COURSE & FREE COURSE Square Folders (exact same card size as Class 6-HSC) */}
        <div className="flex flex-wrap justify-center gap-4 sm:gap-5">
          {primaryFolders.map((folder) => {
            const isActive = selectedFolderType === folder.type;
            const showLogo =
              Boolean(folder.logoUrl) && !brokenImages[`main_${folder.type}`];

            return (
              <div
                key={folder.type}
                className="relative pt-2.5 group w-[calc(50%-0.5rem)] sm:w-[218px] lg:w-[232px]"
              >
                <div
                  aria-hidden="true"
                  className={`absolute top-0 left-3 w-16 sm:w-20 h-3 rounded-t-lg transition-colors ${
                    isActive
                      ? folder.tabBg
                      : 'bg-slate-200 dark:bg-slate-800 group-hover:bg-slate-300 dark:group-hover:bg-slate-700'
                  }`}
                />

                <button
                  type="button"
                  onClick={() => handleSelectMainFolder(folder.type)}
                  aria-pressed={isActive}
                  className={`relative w-full rounded-2xl border flex flex-col justify-between text-left transition-all overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
                    isActive
                      ? folder.activeCard
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 shadow-xs hover:shadow-md'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-1 z-10 bg-gradient-to-r ${folder.topBar} ${
                      isActive ? 'opacity-100' : 'opacity-65 group-hover:opacity-100'
                    } transition-opacity`}
                  />

                  <div className="w-full px-3 sm:px-3.5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80 flex items-start justify-between gap-2 shrink-0 bg-white/95 dark:bg-slate-900/95">
                    <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-snug text-left">
                      {folder.enLabel}
                    </span>
                    <span
                      className={`text-[11px] sm:text-xs font-extrabold leading-snug text-right ${folder.accentText}`}
                    >
                      {folder.bnLabel}
                    </span>
                  </div>

                  <div className="aspect-square w-full p-3 sm:p-3.5 flex items-center justify-center overflow-hidden bg-white dark:bg-slate-950/40 relative">
                    {showLogo ? (
                      <img
                        src={folder.logoUrl}
                        alt={`${folder.enLabel} logo`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenImages((prev) => ({
                            ...prev,
                            [`main_${folder.type}`]: true,
                          }))
                        }
                        className="max-w-full max-h-full w-auto h-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div
                        className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1.5 ${folder.idleIconBg}`}
                      >
                        {isActive ? (
                          <FolderOpen className="w-12 h-12 sm:w-14 sm:h-14" />
                        ) : (
                          <Folder className="w-12 h-12 sm:w-14 sm:h-14" />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="w-full px-3 sm:px-3.5 py-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums shrink-0 bg-white/95 dark:bg-slate-900/95">
                    <span className="text-slate-600 dark:text-slate-300">
                      {loading ? '...' : `${folder.count} টি কোর্স`}
                    </span>
                    <span
                      className={`inline-flex items-center gap-0.5 ${
                        isActive
                          ? folder.accentText
                          : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
                      }`}
                    >
                      {isActive ? 'খোলা' : 'খুলুন'}
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {/* Step 2 (Inside Paid / Free): Class 6 - HSC Science Square Folders */}
        {selectedFolderType && (
          <div
            ref={classesPanelRef}
            className="mt-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-7 shadow-sm space-y-6"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <p
                  className={`text-[11px] font-bold uppercase tracking-[0.18em] ${
                    selectedFolderType === 'PAID'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selectedFolderType === 'PAID' ? 'PAID COURSE' : 'FREE COURSE'} &middot; শ্রেণিভিত্তিক ফোল্ডার
                </p>
                <h3 className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight mt-0.5">
                  {selectedFolderType === 'PAID'
                    ? 'পেইড কোর্স — শ্রেণি নির্বাচন করুন (Class Six – HSC Science)'
                    : 'ফ্রি কোর্স — শ্রেণি নির্বাচন করুন (Class Six – HSC Science)'}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFolderType(
                      selectedFolderType === 'PAID' ? 'FREE' : 'PAID'
                    );
                    setSelectedCategory(null);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition-colors whitespace-nowrap"
                >
                  {selectedFolderType === 'PAID'
                    ? 'FREE COURSE দেখুন'
                    : 'PAID COURSE দেখুন'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/courses?folder=${encodeURIComponent(selectedFolderType)}`)
                  }
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-blue-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>সব দেখুন</span>
                  <MoveRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedFolderType(null);
                    setSelectedCategory(null);
                  }}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-500 hover:text-rose-600 transition-colors"
                  aria-label="Close course folder"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 5 Square Class 6 - HSC Science Folders (unchanged size) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 sm:gap-5">
              {COURSE_CATEGORIES.map((cat) => {
                const isActive = selectedCategory === cat.id;
                const theme = FOLDER_THEMES[cat.id];
                const logoUrl = String(siteSettings.categoryLogos?.[cat.id] || '').trim();
                const showLogo = Boolean(logoUrl) && !brokenImages[`cat_${cat.id}`];
                const count = categoryCourseCounts[cat.id] || 0;

                return (
                  <div key={cat.id} className="relative pt-2.5 group">
                    <div
                      aria-hidden="true"
                      className={`absolute top-0 left-3 w-16 sm:w-20 h-3 rounded-t-lg transition-colors ${
                        isActive
                          ? theme.tabBg
                          : 'bg-slate-200 dark:bg-slate-800 group-hover:bg-slate-300 dark:group-hover:bg-slate-700'
                      }`}
                    />

                    <button
                      type="button"
                      onClick={() => handleSelectClassFolder(cat.id)}
                      aria-pressed={isActive}
                      className={`relative w-full rounded-2xl border flex flex-col justify-between text-left transition-all overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
                        isActive
                          ? theme.activeCard
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 shadow-xs hover:shadow-md'
                      }`}
                    >
                      <div
                        aria-hidden="true"
                        className={`absolute inset-x-0 top-0 h-1 z-10 bg-gradient-to-r ${theme.topBar} ${
                          isActive ? 'opacity-100' : 'opacity-65 group-hover:opacity-100'
                        } transition-opacity`}
                      />

                      <div className="w-full px-3 sm:px-3.5 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800/80 flex items-start justify-between gap-2 shrink-0 bg-white/95 dark:bg-slate-900/95">
                        <span className="text-[11px] sm:text-xs font-extrabold text-slate-900 dark:text-white leading-snug text-left">
                          {cat.enLabel}
                        </span>
                        <span
                          className={`text-[11px] sm:text-xs font-extrabold leading-snug text-right ${theme.accentText}`}
                        >
                          {cat.bnLabel}
                        </span>
                      </div>

                      <div className="aspect-square w-full p-3 sm:p-3.5 flex items-center justify-center overflow-hidden bg-white dark:bg-slate-950/40 relative">
                        {showLogo ? (
                          <img
                            src={logoUrl}
                            alt={`${cat.enLabel} ${cat.bnLabel} logo`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [`cat_${cat.id}`]: true,
                              }))
                            }
                            className="max-w-full max-h-full w-auto h-auto object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                          />
                        ) : (
                          <div
                            className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1.5 ${theme.idleIconBg}`}
                          >
                            {isActive ? (
                              <FolderOpen className="w-12 h-12 sm:w-14 sm:h-14" />
                            ) : (
                              <Folder className="w-12 h-12 sm:w-14 sm:h-14" />
                            )}
                          </div>
                        )}
                      </div>

                      <div className="w-full px-3 sm:px-3.5 py-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums shrink-0 bg-white/95 dark:bg-slate-900/95">
                        <span className="text-slate-600 dark:text-slate-300">
                          {loading ? '...' : `${count} টি কোর্স`}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 ${
                            isActive
                              ? theme.accentText
                              : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white'
                          }`}
                        >
                          {isActive ? 'খোলা' : 'দেখুন'}
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </span>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Step 3: Courses inside the chosen Class 6-HSC folder */}
            {activeCategoryMeta && (
              <div
                ref={resultsRef}
                className="pt-6 border-t border-slate-200/80 dark:border-slate-800"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-6 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(null)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white mb-1.5"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      সকল শ্রেণিতে ফিরে যান
                    </button>
                    <h4 className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span
                        className={
                          selectedFolderType === 'PAID'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {selectedFolderType === 'PAID' ? 'PAID' : 'FREE'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">&rsaquo;</span>
                      <span>{activeCategoryMeta.enLabel}</span>
                      <span className="text-slate-300 dark:text-slate-700">|</span>
                      <span className={FOLDER_THEMES[activeCategoryMeta.id].accentText}>
                        {activeCategoryMeta.bnLabel}
                      </span>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        ({selectedCategoryCourses.length} টি কোর্স)
                      </span>
                    </h4>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        `/courses?folder=${encodeURIComponent(
                          selectedFolderType
                        )}&category=${encodeURIComponent(activeCategoryMeta.id)}`
                      )
                    }
                    className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap self-start sm:self-auto"
                  >
                    <span>কোর্স পেজে খুলুন</span>
                    <MoveRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {selectedCategoryCourses.length === 0 ? (
                  <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 px-6">
                    <BookOpen className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      {selectedFolderType === 'PAID' ? 'PAID COURSE' : 'FREE COURSE'} এর অধীনে{' '}
                      {activeCategoryMeta.enLabel} ({activeCategoryMeta.bnLabel}) শ্রেণিতে এখনো কোনো কোর্স যোগ করা হয়নি।
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      খুব শীঘ্রই এই শ্রেণির নতুন কোর্স যুক্ত হবে।
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {selectedCategoryCourses.map((course) => {
                      const showImage = Boolean(course.imageUrl) && !brokenImages[course.id];
                      const isFree = getCourseFolderType(course) === 'FREE';
                      const status = enrollmentStatusMap[course.id];
                      const isEnrolled = status === 'ACTIVE';
                      const enrolledCount = enrollmentCounts[course.id] || 0;

                      return (
                        <article
                          key={course.id}
                          className="bg-slate-50/60 dark:bg-slate-950/50 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col group hover:border-rose-500/70 transition-all relative"
                        >
                          {enrollingId === course.id && (
                            <div className="absolute inset-0 bg-white/85 dark:bg-slate-950/85 backdrop-blur-sm z-10 flex flex-col items-center justify-center">
                              <Loader2 className="w-8 h-8 text-rose-600 animate-spin mb-2" />
                              <span className="text-xs font-bold text-slate-900 dark:text-white">
                                Enrolling...
                              </span>
                            </div>
                          )}

                          <div
                            onClick={() => navigate(`/course/${course.id}`)}
                            className="aspect-[16/10] w-full bg-slate-950 overflow-hidden border-b border-slate-200/80 dark:border-slate-800 cursor-pointer relative flex items-center justify-center"
                          >
                            {showImage ? (
                              <>
                                <img
                                  src={course.imageUrl}
                                  alt=""
                                  aria-hidden="true"
                                  referrerPolicy="no-referrer"
                                  className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-40 pointer-events-none"
                                />
                                <div className="relative z-10 w-full h-full p-2 sm:p-2.5 flex items-center justify-center">
                                  <img
                                    src={course.imageUrl}
                                    alt={course.title}
                                    referrerPolicy="no-referrer"
                                    onError={() =>
                                      setBrokenImages((prev) => ({
                                        ...prev,
                                        [course.id]: true,
                                      }))
                                    }
                                    className="max-w-full max-h-full w-auto h-auto object-contain group-hover:scale-[1.02] transition-transform duration-300"
                                  />
                                </div>
                              </>
                            ) : (
                              <div
                                className={`w-full h-full bg-gradient-to-br ${
                                  fallbackGradients[course.color] ||
                                  'from-slate-900 to-indigo-950'
                                } flex flex-col items-center justify-center p-6 text-center`}
                              >
                                <PlayCircle className="w-10 h-10 text-rose-400 mb-2" />
                                <span className="text-white font-bold text-base tracking-tight">
                                  {activeCategoryMeta.enLabel}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="p-5 flex-1 flex flex-col">
                            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                              <span className={FOLDER_THEMES[activeCategoryMeta.id].accentText}>
                                {activeCategoryMeta.bnLabel}
                              </span>
                              <span aria-hidden="true">&middot;</span>
                              <span
                                className={
                                  isFree
                                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                    : ''
                                }
                              >
                                {isFree ? 'FREE COURSE' : 'PAID COURSE'}
                              </span>
                              <span aria-hidden="true">&middot;</span>
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3.5 h-3.5" />
                                {course.duration || 'Self-paced'}
                              </span>
                            </div>

                            <h4
                              onClick={() => navigate(`/course/${course.id}`)}
                              className="font-extrabold text-slate-900 dark:text-white text-base sm:text-lg leading-snug mb-2 cursor-pointer group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors line-clamp-2"
                            >
                              {course.title}
                            </h4>

                            <div className="mb-4 flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                              <Users className="w-3.5 h-3.5 text-rose-500" />
                              <span>{enrolledCount} জন ভর্তি</span>
                            </div>

                            <div className="mt-auto pt-4 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
                              <div>
                                <CoursePriceDisplay
                                  price={course.price}
                                  originalPrice={course.originalPrice}
                                  discountPercent={course.discountPercent}
                                  courseType={course.courseType}
                                  variant="card"
                                />
                                {!isFree && (
                                  <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                                    অফেরতযোগ্য · Non-Refundable
                                  </p>
                                )}
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/course/${course.id}`)}
                                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-slate-400 transition-colors whitespace-nowrap"
                                >
                                  বিস্তারিত
                                </button>
                                {isEnrolled ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(`/dashboard/courses/${course.id}`)
                                    }
                                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>ক্লাসরুম</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleEnrollAction(course)}
                                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                                  >
                                    {!user ? (
                                      <>
                                        <UserPlus className="w-3.5 h-3.5" />
                                        <span>Enroll</span>
                                      </>
                                    ) : (
                                      <>
                                        <span>
                                          {isFree ? 'Free Enroll' : 'Enroll Now'}
                                        </span>
                                        <MoveRight className="w-3.5 h-3.5" />
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <StudentAuthModal isOpen={isAuthOpen} onClose={() => setIsAuthOpen(false)} />

      {selectedPaymentCourse && (
        <PaymentModal
          isOpen={isPaymentModalOpen}
          onClose={() => setIsPaymentModalOpen(false)}
          course={{
            id: selectedPaymentCourse.id,
            title: selectedPaymentCourse.title,
            price: selectedPaymentCourse.price,
            accessDurationDays: selectedPaymentCourse.accessDurationDays,
            category: selectedPaymentCourse.category,
            duration: selectedPaymentCourse.duration,
            originalPrice: selectedPaymentCourse.originalPrice,
            discountPercent: selectedPaymentCourse.discountPercent,
            courseType: selectedPaymentCourse.courseType,
            description: selectedPaymentCourse.description,
            imageUrl: selectedPaymentCourse.imageUrl,
            instructorIds: selectedPaymentCourse.instructorIds,
          }}
          onSuccess={async () => {
            setIsPaymentModalOpen(false);
            await fetchUserStatus();
            navigate(`/dashboard/courses/${selectedPaymentCourse.id}`);
          }}
        />
      )}
    </section>
  );
}
