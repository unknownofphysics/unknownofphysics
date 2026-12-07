import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  Clock,
  GraduationCap,
  PlayCircle,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { loadMentorsSynced } from '../../lib/catalogSync';
import { formatCourseCategoryBadge, getCourseFolderType } from '../../lib/courseClassification';

export interface CoursePreEnrollMentor {
  id: string;
  name: string;
  role?: string;
  bio?: string;
  imageUrl?: string;
  specialties?: string[];
  affiliation?: string;
}

export interface CoursePreEnrollInfo {
  id: string;
  title: string;
  category?: string;
  duration?: string;
  price?: string | number;
  originalPrice?: string;
  discountPercent?: number | null;
  courseType?: 'FREE' | 'PAID';
  description?: string;
  accessDurationDays?: number | null;
  imageUrl?: string;
  instructorIds?: string[];
}

interface CoursePreEnrollDetailsProps {
  course: CoursePreEnrollInfo;
  mentors?: CoursePreEnrollMentor[];
  lockedClassCount?: number;
  variant?: 'page' | 'checkout';
  showNonRefundableNotice?: boolean;
}

export default function CoursePreEnrollDetails({
  course,
  mentors: propMentors,
  lockedClassCount,
  variant = 'page',
  showNonRefundableNotice = true,
}: CoursePreEnrollDetailsProps) {
  const [loadedMentors, setLoadedMentors] = useState<CoursePreEnrollMentor[]>(propMentors || []);
  const [brokenAvatars, setBrokenAvatars] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (Array.isArray(propMentors) && propMentors.length > 0) {
      setLoadedMentors(propMentors);
      return;
    }
    let active = true;
    loadMentorsSynced().then((list) => {
      if (active && Array.isArray(list)) {
        setLoadedMentors(list);
      }
    });
    return () => {
      active = false;
    };
  }, [propMentors]);

  const { assignedInstructors, isSpecificSelection } = useMemo(() => {
    const ids = Array.isArray(course.instructorIds)
      ? course.instructorIds.map((id) => String(id).trim()).filter(Boolean)
      : [];
    if (ids.length > 0) {
      const matched = loadedMentors.filter((m) => ids.includes(String(m.id)));
      if (matched.length > 0) {
        return { assignedInstructors: matched, isSpecificSelection: true };
      }
    }
    return {
      assignedInstructors: loadedMentors.slice(0, variant === 'checkout' ? 4 : 6),
      isSpecificSelection: false,
    };
  }, [course.instructorIds, loadedMentors, variant]);

  const isFree =
    getCourseFolderType({
      price: String(course.price ?? '0'),
      courseType: course.courseType,
    }) === 'FREE';

  const compact = variant === 'checkout';

  return (
    <div className="space-y-4 text-left">
      {/* 1. Course Details Box */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/40 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>কোর্সের বিস্তারিত তথ্য (Course Details)</span>
          </h4>
          {course.category && (
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-blue-100/80 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300">
              {formatCourseCategoryBadge(course.category)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              সময়কাল (Duration)
            </span>
            <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1 mt-0.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              {course.duration || 'Self-paced'}
            </span>
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              অ্যাক্সেস মেয়াদ
            </span>
            <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1 mt-0.5 tabular-nums">
              <CalendarClock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              {course.accessDurationDays && course.accessDurationDays > 0
                ? `${course.accessDurationDays} দিন`
                : 'লাইফটাইম অ্যাক্সেস'}
            </span>
          </div>

          <div className="col-span-2 sm:col-span-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
              {typeof lockedClassCount === 'number' && lockedClassCount > 0 ? 'মোট ক্লাস' : 'কোর্স ধরন'}
            </span>
            <span className="font-bold text-slate-900 dark:text-white inline-flex items-center gap-1 mt-0.5 tabular-nums">
              <PlayCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
              {typeof lockedClassCount === 'number' && lockedClassCount > 0
                ? `${lockedClassCount} টি ক্লাস`
                : isFree
                ? 'FREE COURSE'
                : 'PAID BATCH'}
            </span>
          </div>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
          {course.description?.trim()
            ? course.description.trim()
            : 'অধ্যায়ভিত্তিক সাজানো ভিডিও লেকচার, প্র্যাকটিস শিট, PDF নোট এবং লাইভ/অফলাইন এক্সাম সুবিধাসহ সম্পূর্ণ গোছানো একাডেমিক কোর্স।'}
        </p>
      </div>

      {/* 2. Course Instructors Section */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
            <GraduationCap className="w-4 h-4 shrink-0" />
            <span>এই কোর্সে যারা ক্লাস নেবেন (Course Instructors)</span>
          </h4>
          {!isSpecificSelection && assignedInstructors.length > 0 && (
            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Users className="w-3 h-3" />
              অভিজ্ঞ ফ্যাকাল্টি প্যানেল
            </span>
          )}
        </div>

        {assignedInstructors.length > 0 ? (
          <div
            className={`grid grid-cols-1 ${
              compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2'
            } gap-3`}
          >
            {assignedInstructors.map((mentor) => {
              const showPhoto = Boolean(mentor.imageUrl) && !brokenAvatars[mentor.id];
              const initials = String(mentor.name || 'UP')
                .split(' ')
                .slice(0, 2)
                .map((p) => p[0] || '')
                .join('')
                .toUpperCase();

              return (
                <div
                  key={mentor.id}
                  className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80"
                >
                  <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 border border-indigo-200/80 dark:border-indigo-800/70 flex items-center justify-center overflow-hidden shrink-0">
                    {showPhoto ? (
                      <img
                        src={mentor.imageUrl}
                        alt={mentor.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenAvatars((prev) => ({ ...prev, [mentor.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-black text-indigo-700 dark:text-indigo-300">
                        {initials || 'UP'}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {mentor.name}
                    </p>
                    {mentor.role && (
                      <p className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 truncate">
                        {mentor.role}
                      </p>
                    )}
                    {mentor.affiliation && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {mentor.affiliation}
                      </p>
                    )}
                    {Array.isArray(mentor.specialties) && mentor.specialties.length > 0 && (
                      <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-1 truncate">
                        {mentor.specialties.slice(0, 2).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            এই কোর্সের ইনস্ট্রাক্টর তালিকা শীঘ্রই আপডেট করা হবে।
          </p>
        )}
      </div>

      {/* 3. Mandatory Non-Refundable Policy Notice */}
      {showNonRefundableNotice && (
        <div className="rounded-2xl border border-amber-300/90 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/35 p-3.5 sm:p-4 flex items-start gap-3">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 mt-0.5">
            {isFree ? <AlertTriangle className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
          </div>
          <div className="space-y-0.5 text-xs leading-relaxed">
            <p className="font-black text-amber-900 dark:text-amber-200">
              গুরুত্বপূর্ণ নীতিমালা: কোর্সের টাকা অফেরতযোগ্য (Non-Refundable)
            </p>
            <p className="font-medium text-amber-800/90 dark:text-amber-300/90">
              কোর্সে এনরোল ও পেমেন্ট সম্পন্ন করার পর কোনো অবস্থাতেই কোর্সের টাকা ফেরত (Refund) দেওয়া হবে না। এনরোল করার আগে উপরের কোর্সের বিস্তারিত ও ইনস্ট্রাক্টর তালিকা ভালোভাবে দেখে নিন।
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
