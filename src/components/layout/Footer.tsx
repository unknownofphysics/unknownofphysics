import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Facebook,
  Youtube,
  Mail,
  MapPin,
  Phone,
  FileCheck2,
  Building2,
  ShieldCheck,
  Landmark,
  CreditCard,
  Lock,
  ChevronDown,
} from 'lucide-react';
import {
  BranchContactItem,
  DEFAULT_SITE_SETTINGS,
  loadSettingsSynced,
} from '../../lib/catalogSync';
import ThemeSwitcher from '../theme/ThemeSwitcher';

const SECRET_ADMIN_PATH = '/uop-vault-9x7k';

const POLICY_ACCENTS = [
  'border-l-rose-400 text-rose-200',
  'border-l-amber-400 text-amber-200',
  'border-l-emerald-400 text-emerald-200',
  'border-l-cyan-400 text-cyan-200',
  'border-l-violet-400 text-violet-200',
];

export default function Footer() {
  const [siteSettings, setSiteSettings] = useState(DEFAULT_SITE_SETTINGS);
  const [logoError, setLogoError] = useState(false);
  const [ownerImgError, setOwnerImgError] = useState(false);
  const [devImgError, setDevImgError] = useState(false);
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);
  const navigate = useNavigate();
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    const syncSettings = () => {
      loadSettingsSynced().then((settings) => {
        if (!active) return;
        setSiteSettings({ ...DEFAULT_SITE_SETTINGS, ...settings });
        setLogoError(false);
        setOwnerImgError(false);
        setDevImgError(false);
      });
    };
    syncSettings();
    window.addEventListener('uop-settings-updated', syncSettings);
    const handleKeyShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        navigate(SECRET_ADMIN_PATH);
      }
    };
    window.addEventListener('keydown', handleKeyShortcut);
    return () => {
      active = false;
      window.removeEventListener('uop-settings-updated', syncSettings);
      window.removeEventListener('keydown', handleKeyShortcut);
    };
  }, [navigate]);

  const handleCopyrightTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) {
      window.clearTimeout(tapTimerRef.current);
    }
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      navigate(SECRET_ADMIN_PATH);
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 3000);
  };

  const resolvedLogoSrc =
    typeof siteSettings.logoUrl === 'string' &&
    siteSettings.logoUrl.trim() &&
    siteSettings.logoUrl.trim() !== '/logo.png'
      ? siteSettings.logoUrl.trim()
      : '';

  const policyLines = String(
    siteSettings.ourPolicyText ?? DEFAULT_SITE_SETTINGS.ourPolicyText
  )
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <footer className="bg-slate-950 text-slate-400 border-t border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-14 space-y-10">
        {/* Top Row: Brand & Platform Navigation */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-8 border-b border-slate-800/80">
          <div className="flex items-start gap-3.5 max-w-md">
            <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center overflow-hidden shrink-0">
              {resolvedLogoSrc && !logoError ? (
                <img
                  src={resolvedLogoSrc}
                  alt="Unknown Of Physics"
                  className="w-full h-full object-cover"
                  onError={() => setLogoError(true)}
                />
              ) : (
                <span className="font-extrabold text-sm text-white">UP</span>
              )}
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xl font-extrabold text-white tracking-tight">
                Unknown Of Physics
              </h3>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-400">
                EDUCATION FOR THE NEXT GENERATION
              </p>
              <p className="text-sm text-slate-400 leading-relaxed">
                Building a deeper understanding of science through structured lessons, interactive tools, and guided mentorship.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold">
            <Link to="/courses" className="hover:text-white transition-colors">
              All Courses
            </Link>
            <Link to="/shop" className="hover:text-white transition-colors">
              Book Shop
            </Link>
            <Link to="/routine" className="hover:text-white transition-colors">
              Routine
            </Link>
            <Link to="/study-room" className="hover:text-white transition-colors">
              Study Room
            </Link>
            <Link to="/instructor" className="hover:text-white transition-colors">
              Instructors
            </Link>
            <Link to="/about" className="hover:text-white transition-colors">
              About Us
            </Link>
          </div>
        </div>

        {/* Center Showcase Strip: Founder, Developer & Channels */}
        <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6 items-center text-center py-2">
          {/* Founder */}
          <div className="flex flex-col items-center space-y-2.5 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6">
            {siteSettings.ownerImage && !ownerImgError ? (
              <img
                src={siteSettings.ownerImage}
                alt={siteSettings.ownerName}
                referrerPolicy="no-referrer"
                onError={() => setOwnerImgError(true)}
                className="w-16 h-16 rounded-full border-2 border-blue-500/40 object-cover bg-slate-800 shadow-lg"
              />
            ) : (
              <div className="w-16 h-16 rounded-full border-2 border-blue-500/40 bg-slate-800 shadow-lg flex items-center justify-center font-extrabold text-lg text-blue-300">
                UP
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-400">
                {siteSettings.ownerTitle}
              </p>
              <p className="text-base font-bold text-white mt-0.5">
                {siteSettings.ownerName}
              </p>
              {siteSettings.ownerOrganization && (
                <p className="text-xs text-slate-400 mt-0.5">
                  {siteSettings.ownerOrganization}
                </p>
              )}
            </div>
          </div>

          {/* Developer */}
          <div className="flex flex-col items-center space-y-2.5 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6">
            {siteSettings.developerImage && !devImgError ? (
              <img
                src={siteSettings.developerImage}
                alt={siteSettings.developerName}
                referrerPolicy="no-referrer"
                onError={() => setDevImgError(true)}
                className="w-16 h-16 rounded-full border-2 border-indigo-500/40 object-cover bg-slate-800 shadow-lg"
              />
            ) : (
              <div className="w-16 h-16 rounded-full border-2 border-indigo-500/40 bg-slate-800 shadow-lg flex items-center justify-center font-extrabold text-lg text-indigo-300">
                UP
              </div>
            )}
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-indigo-400">
                {siteSettings.developerTitle}
              </p>
              <p className="text-base font-bold text-white mt-0.5">
                {siteSettings.developerName}
              </p>
            </div>
          </div>

          {/* Official Channels */}
          <div className="flex flex-col items-center justify-center space-y-3 bg-slate-900/60 border border-slate-800/90 rounded-2xl p-6 h-full">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-slate-300">
              Connect With Us
            </p>
            <div className="flex items-center justify-center gap-3">
              <a
                href={siteSettings.facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Facebook"
                className="w-11 h-11 rounded-xl bg-slate-950 border border-slate-800 text-blue-400 hover:bg-blue-600 hover:text-white flex items-center justify-center transition-colors"
              >
                <Facebook className="w-5 h-5" />
              </a>
              <a
                href={siteSettings.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="YouTube"
                className="w-11 h-11 rounded-xl bg-slate-950 border border-slate-800 text-red-400 hover:bg-red-600 hover:text-white flex items-center justify-center transition-colors"
              >
                <Youtube className="w-5 h-5" />
              </a>
            </div>
            <p className="text-xs text-slate-400">
              Follow official classes &amp; updates
            </p>
          </div>
        </div>

        {/* Official Contact Details Strip */}
        <div className="rounded-2xl bg-slate-900/50 border border-slate-800/90 px-5 py-4 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-blue-400 shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Official Mail
                </p>
                <a
                  href={`mailto:${siteSettings.officialEmail || 'contact@unknownofphysics.com'}`}
                  className="text-slate-200 font-semibold hover:text-white truncate block"
                >
                  {siteSettings.officialEmail || 'contact@unknownofphysics.com'}
                </a>
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-emerald-400 shrink-0">
                <MapPin className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Head Branch
                </p>
                <p className="text-slate-200 font-semibold truncate">
                  {siteSettings.officialLocation || 'Dhaka, Bangladesh'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-amber-400 shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Official Number
                </p>
                <a
                  href={`tel:${(siteSettings.officialPhone || '+8801XXXXXXXXX').replace(/\s+/g, '')}`}
                  className="text-slate-200 font-semibold hover:text-white tabular-nums truncate block"
                >
                  {siteSettings.officialPhone || '+880 1XXX-XXXXXX'}
                </a>
              </div>
            </div>
          </div>

          {/* Other Branch Locations & Numbers + Trade License */}
          {(() => {
            const branches: BranchContactItem[] = Array.isArray(siteSettings.otherBranches)
              ? siteSettings.otherBranches.filter(
                  (b) => b && (b.branchName?.trim() || b.location?.trim() || b.phone?.trim())
                )
              : [];
            const tradeLicenseText =
              typeof siteSettings.tradeLicense === 'string' ? siteSettings.tradeLicense.trim() : '';

            return (
              <div className="pt-4 border-t border-slate-800/80 grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                <div className="lg:col-span-2 flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-cyan-400 shrink-0 mt-0.5">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Other Branch Locations &amp; Numbers
                    </p>
                    {branches.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {branches.map((br) => (
                          <div
                            key={br.id}
                            className="rounded-xl bg-slate-950/70 border border-slate-800/80 px-3.5 py-2.5 space-y-0.5"
                          >
                            {br.branchName && (
                              <p className="text-slate-100 font-bold text-xs truncate">
                                {br.branchName}
                              </p>
                            )}
                            {br.location && (
                              <p className="text-slate-300 text-[11px] flex items-center gap-1.5 truncate">
                                <MapPin className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span className="truncate">{br.location}</span>
                              </p>
                            )}
                            {br.phone && (
                              <a
                                href={`tel:${br.phone.replace(/\s+/g, '')}`}
                                className="text-amber-300 hover:text-amber-200 font-semibold text-[11px] tabular-nums inline-flex items-center gap-1.5"
                              >
                                <Phone className="w-3 h-3 shrink-0" />
                                <span>{br.phone}</span>
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-slate-400 font-medium text-xs">
                        Additional branch locations and contact numbers will be updated soon.
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-purple-400 shrink-0 mt-0.5">
                    <FileCheck2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Trade License
                    </p>
                    <p className="text-slate-200 font-semibold tabular-nums break-words mt-0.5">
                      {tradeLicenseText || 'Information will be updated soon'}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Highlighted Multicolor OUR POLICY Section (Click to Reveal Policies) */}
        {policyLines.length > 0 && (
          <section aria-label="OUR POLICY" className="relative">
            <div className="rounded-3xl p-[2px] bg-[linear-gradient(120deg,#f43f5e,#f59e0b,#10b981,#06b6d4,#6366f1,#ec4899)] shadow-xl shadow-indigo-500/10">
              <div className="relative rounded-[calc(1.5rem-2px)] bg-slate-950/95 px-5 py-5 sm:px-8 sm:py-6 overflow-hidden">
                {/* Multi-color ambient spectrum glow behind content */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-24 -left-16 w-72 h-72 rounded-full bg-rose-500/15 blur-3xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-20 right-1/4 w-72 h-72 rounded-full bg-emerald-400/15 blur-3xl"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-24 -right-12 w-72 h-72 rounded-full bg-cyan-500/15 blur-3xl"
                />

                <div className="relative z-10 space-y-4">
                  <button
                    type="button"
                    onClick={() => setIsPolicyOpen((prev) => !prev)}
                    aria-expanded={isPolicyOpen}
                    className={`w-full text-left flex flex-wrap items-center justify-between gap-3 cursor-pointer focus:outline-none group ${
                      isPolicyOpen ? 'pb-3 border-b border-white/10' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[linear-gradient(135deg,#f43f5e,#f59e0b,#10b981,#06b6d4,#8b5cf6)] p-[1.5px] shrink-0">
                        <div className="w-full h-full rounded-[10px] bg-slate-950 flex items-center justify-center text-amber-300">
                          <ShieldCheck className="w-5 h-5" />
                        </div>
                      </div>
                      <div>
                        <h4 className="text-base sm:text-lg font-black uppercase tracking-[0.2em] bg-[linear-gradient(90deg,#fda4af,#fcd34d,#6ee7b7,#67e8f9,#c4b5fd)] bg-clip-text text-transparent">
                          {siteSettings.ourPolicyTitle?.trim() || 'OUR POLICY'}
                        </h4>
                        <p className="text-[11px] font-semibold text-slate-300">
                          Unknown Of Physics &middot; Official Terms, Refund &amp; Academic Rules
                        </p>
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/[0.06] border border-white/15 group-hover:border-white/30 text-[11px] font-bold text-slate-200 transition-colors">
                      <span>{isPolicyOpen ? 'নীতিমালা বন্ধ করুন' : `নীতিমালা দেখুন (${policyLines.length})`}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-amber-300 transition-transform duration-200 ${
                          isPolicyOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </span>
                  </button>

                  {isPolicyOpen && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {policyLines.map((line, i) => {
                        const accent = POLICY_ACCENTS[i % POLICY_ACCENTS.length];
                        return (
                          <div
                            key={i}
                            className={`rounded-xl bg-white/[0.04] border border-white/10 border-l-4 ${accent} px-4 py-3 text-xs sm:text-sm font-medium leading-relaxed text-slate-100`}
                          >
                            {line}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Payment Gateway Partner Strip (Compact: SSLCommerz, bKash, Nagad, Rocket, Upay, Cards, Bank, ATM) */}
        <section
          aria-label="Accepted Payment Gateways"
          className="rounded-2xl bg-slate-900/50 border border-slate-800/90 px-4 py-3 sm:px-5 flex flex-col lg:flex-row items-center justify-between gap-3"
        >
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 shrink-0">
            <Lock className="w-3 h-3 text-emerald-400" />
            <span className="uppercase tracking-wider text-[10px]">Verified Payment Gateways</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {/* SSLCommerz */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden="true">
                <rect width="24" height="24" rx="5" fill="#1D4ED8" />
                <path d="M7 12.5l3.2 3.2L17.5 8.5" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="text-[10px] font-black tracking-tight text-slate-900">
                SSL<span className="text-blue-700">Commerz</span>
              </span>
            </div>

            {/* bKash */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden="true">
                <polygon points="4,4 14,9 10,16" fill="#E2136E" />
                <polygon points="14,9 20,7 16,15" fill="#B50D57" />
                <polygon points="10,16 16,15 12,21" fill="#E2136E" />
              </svg>
              <span className="text-[10px] font-black text-[#E2136E]">bKash</span>
            </div>

            {/* Nagad */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden="true">
                <circle cx="12" cy="12" r="9" fill="#F26522" />
                <path d="M9 15c1-4 4-6 6-6-1 3-3 5-6 6z" fill="#fff" />
              </svg>
              <span className="text-[10px] font-black text-[#F26522]">Nagad</span>
            </div>

            {/* Rocket */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden="true">
                <rect width="24" height="24" rx="5" fill="#8C3494" />
                <path d="M12 5l4 7-4 7-4-7z" fill="#fff" />
              </svg>
              <span className="text-[10px] font-black text-[#8C3494]">Rocket</span>
            </div>

            {/* Upay */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 24 24" className="w-3 h-3 shrink-0" aria-hidden="true">
                <rect width="24" height="24" rx="5" fill="#003399" />
                <circle cx="12" cy="12" r="5" fill="#FFD100" />
              </svg>
              <span className="text-[10px] font-black text-[#003399]">upay</span>
            </div>

            {/* VISA */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center shadow-xs">
              <span className="text-[10px] font-black italic tracking-tight text-[#1A1F71]">
                VISA
              </span>
            </div>

            {/* Mastercard */}
            <div className="h-6 px-2 rounded-md bg-white border border-slate-200 flex items-center gap-1 shadow-xs">
              <svg viewBox="0 0 28 18" className="w-4 h-2.5 shrink-0" aria-hidden="true">
                <circle cx="10" cy="9" r="7" fill="#EB001B" />
                <circle cx="18" cy="9" r="7" fill="#F79E1B" fillOpacity="0.9" />
              </svg>
              <span className="text-[9px] font-extrabold text-slate-800">Mastercard</span>
            </div>

            {/* Bank */}
            <div className="h-6 px-2 rounded-md bg-slate-800 border border-slate-700 flex items-center gap-1 text-slate-100">
              <Landmark className="w-3 h-3 text-cyan-400 shrink-0" />
              <span className="text-[10px] font-extrabold">Bank</span>
            </div>

            {/* ATM */}
            <div className="h-6 px-2 rounded-md bg-slate-800 border border-slate-700 flex items-center gap-1 text-slate-100">
              <CreditCard className="w-3 h-3 text-emerald-400 shrink-0" />
              <span className="text-[10px] font-extrabold">ATM</span>
            </div>
          </div>
        </section>

        {/* Bottom Copyright & Theme Selector */}
        <div className="pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row justify-between items-center gap-4 text-xs text-slate-500">
          <p onClick={handleCopyrightTap} className="select-none">
            &copy; {new Date().getFullYear()} Unknown Of Physics &mdash; EDUCATION FOR THE NEXT GENERATION
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <ThemeSwitcher />
          </div>
        </div>
      </div>
    </footer>
  );
}
