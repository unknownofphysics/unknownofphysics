import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type AdminRole = 'FULL_ADMIN' | 'QR_SCANNER';

export interface StudentUserMetadata {
  full_name?: string;
  name?: string;
  avatar_url?: string;
  picture?: string;
  studentId?: string;
  userId?: string;
  mobile?: string;
  address?: string;
  fatherName?: string;
  motherName?: string;
  gender?: string;
  bloodGroup?: string;
  parentPhone?: string;
  institute?: string;
  studentClass?: string;
  sscYear?: string;
  hscYear?: string;
  isVerified?: boolean;
  hasPassword?: boolean;
  adminCreated?: boolean;
  qrToken?: string;
  lockedIdentity?: {
    fullName?: boolean;
    fatherName?: boolean;
    motherName?: boolean;
    parentPhone?: boolean;
  };
}

export interface User {
  id: string;
  email: string;
  user_metadata: StudentUserMetadata;
}

interface AuthContextType {
  user: User | null;
  isAdmin: boolean;
  adminRole: AdminRole | null;
  adminToken: string | null;
  studentToken: string | null;
  loading: boolean;
  sessionReplacedNotice: string | null;
  clearSessionNotice: () => void;
  setStudentAuthenticated: (token: string, studentUser: User) => void;
  updateStudentProfile: (updates: Partial<StudentUserMetadata> & { email?: string }) => Promise<{
    ok: boolean;
    error?: string;
  }>;
  setAdminAuthenticated: (
    token: string,
    admin: { id?: string; email: string; name?: string; username?: string; role?: AdminRole }
  ) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isAdmin: false,
  adminRole: null,
  adminToken: null,
  studentToken: null,
  loading: true,
  sessionReplacedNotice: null,
  clearSessionNotice: () => {},
  setStudentAuthenticated: () => {},
  updateStudentProfile: async () => ({ ok: false }),
  setAdminAuthenticated: () => {},
  signOut: async () => {},
});

export function getLocalMaxStudentRoll(): number {
  try {
    const users = JSON.parse(localStorage.getItem('restored_users') || '[]');
    if (!Array.isArray(users)) return 0;
    const uopIds = users
      .map((u: any) => u?.user_metadata?.studentId)
      .filter((id: unknown): id is string => typeof id === 'string' && id.startsWith('UOP-'))
      .map((id: string) => parseInt(id.split('-')[1], 10))
      .filter((num: number) => !isNaN(num));
    return uopIds.length > 0 ? Math.max(...uopIds) : 0;
  } catch {
    return 0;
  }
}

function syncStudentToLocalRegistry(studentUser: User): void {
  try {
    const usersRaw = localStorage.getItem('restored_users');
    const users: User[] = usersRaw ? JSON.parse(usersRaw) : [];
    const idx = Array.isArray(users) ? users.findIndex((u) => u.id === studentUser.id) : -1;
    const nextUsers = Array.isArray(users) ? [...users] : [];
    if (idx >= 0) {
      nextUsers[idx] = studentUser;
    } else {
      nextUsers.push(studentUser);
    }
    localStorage.setItem('restored_users', JSON.stringify(nextUsers));
    localStorage.setItem('restored_user', JSON.stringify(studentUser));
    localStorage.setItem(`restored_user_${studentUser.id}`, JSON.stringify(studentUser));
  } catch {
    // ignore storage quota restrictions
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminRole, setAdminRole] = useState<AdminRole | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [studentToken, setStudentToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionReplacedNotice, setSessionReplacedNotice] = useState<string | null>(null);

  const clearSessionNotice = useCallback(() => {
    setSessionReplacedNotice(null);
  }, []);

  const setStudentAuthenticated = useCallback((token: string, studentUser: User) => {
    setSessionReplacedNotice(null);
    setIsAdmin(false);
    setAdminRole(null);
    setAdminToken(null);
    setStudentToken(token);
    setUser(studentUser);
    syncStudentToLocalRegistry(studentUser);
  }, []);

  const updateStudentProfile = useCallback(
    async (
      updates: Partial<StudentUserMetadata> & { email?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'অনুগ্রহ করে প্রথমে লগইন করুন।' };

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (studentToken) {
          headers['Authorization'] = `Bearer ${studentToken}`;
        }
        const res = await fetch('/api/student/auth/profile', {
          method: 'PUT',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify(updates),
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.user) {
          setUser(data.user);
          syncStudentToLocalRegistry(data.user);
          return { ok: true };
        }

        if (res.status !== 401) {
          return { ok: false, error: data.error || 'প্রোফাইল আপডেট করা যায়নি।' };
        }
      } catch {
        // Fallback below if network temporarily offline for local state
      }

      const nextUser: User = {
        ...user,
        email: updates.email !== undefined ? updates.email : user.email,
        user_metadata: {
          ...user.user_metadata,
          ...updates,
        },
      };
      setUser(nextUser);
      syncStudentToLocalRegistry(nextUser);
      return { ok: true };
    },
    [studentToken, user]
  );

  const setAdminAuthenticated = useCallback(
    (
      token: string,
      admin: { id?: string; email: string; name?: string; username?: string; role?: AdminRole }
    ) => {
      const resolvedRole: AdminRole = admin.role === 'QR_SCANNER' ? 'QR_SCANNER' : 'FULL_ADMIN';
      const adminUser: User = {
        id: admin.id || 'admin-01',
        email: admin.email,
        user_metadata: {
          full_name: admin.name || (resolvedRole === 'QR_SCANNER' ? 'QR Scanner Staff' : 'Admin Panel'),
          avatar_url: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(
            admin.username || 'Admin'
          )}`,
        },
      };
      localStorage.removeItem('admin_session');
      setAdminToken(token);
      setStudentToken(null);
      setUser(adminUser);
      setAdminRole(resolvedRole);
      setIsAdmin(true);
    },
    []
  );

  const signOut = async () => {
    await Promise.allSettled([
      fetch('/api/admin/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      }),
      fetch('/api/student/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: studentToken ? { Authorization: `Bearer ${studentToken}` } : {},
      }),
    ]);

    setUser(null);
    setIsAdmin(false);
    setAdminRole(null);
    setAdminToken(null);
    setStudentToken(null);
    localStorage.removeItem('restored_user');
    localStorage.removeItem('admin_session');
    window.location.href = '/';
  };

  useEffect(() => {
    let active = true;
    localStorage.removeItem('admin_session');

    const initAuth = async () => {
      // 1. Check server-verified Admin session
      try {
        const res = await fetch('/api/admin/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (res.ok) {
          const data = await res.json();
          if (active && data?.authenticated && data?.token && data?.admin) {
            setAdminAuthenticated(data.token, data.admin);
            setLoading(false);
            return;
          }
        }
      } catch {
        // ignore and check student session
      }

      // 2. Check server-verified Student session
      let serverResponded = false;
      try {
        const stRes = await fetch('/api/student/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (stRes.ok) {
          serverResponded = true;
          const stData = await stRes.json();
          if (active && stData?.authenticated && stData?.user) {
            setStudentAuthenticated(stData.token || '', stData.user);
            setLoading(false);
            return;
          }
          if (active) {
            localStorage.removeItem('restored_user');
            setUser(null);
            setStudentToken(null);
            if (stData?.sessionReplaced) {
              setSessionReplacedNotice(
                'আপনার আইডি অন্য একটি ডিভাইসে লগইন হওয়ায় এই ডিভাইস থেকে স্বয়ংক্রিয়ভাবে লগআউট করা হয়েছে।'
              );
            }
          }
        }
      } catch {
        // Network unreachable — inspect offline local fallback below
      }

      if (!active) return;

      // 3. Fallback: Only restore existing verified student session from localStorage if server is offline
      if (!serverResponded) {
        const savedUser = localStorage.getItem('restored_user');
        if (savedUser) {
          try {
            const parsedUser = JSON.parse(savedUser);
            const allUsers = JSON.parse(localStorage.getItem('restored_users') || '[]');
            const latestInfo = Array.isArray(allUsers)
              ? allUsers.find((u: any) => u.id === parsedUser.id || u.email === parsedUser.email)
              : null;
            const finalUser = latestInfo || parsedUser;

            if (finalUser?.user_metadata?.isVerified) {
              setUser(finalUser);
              setIsAdmin(false);
              setAdminToken(null);
              localStorage.setItem('restored_user', JSON.stringify(finalUser));
            } else {
              localStorage.removeItem('restored_user');
            }
          } catch {
            localStorage.removeItem('restored_user');
          }
        }
      }
      if (active) setLoading(false);
    };

    initAuth();
    return () => {
      active = false;
    };
  }, [setAdminAuthenticated, setStudentAuthenticated]);

  // Continuous single-device session enforcement while a student is signed in
  useEffect(() => {
    if (!user || isAdmin) return;
    let active = true;

    const verifySingleDeviceSession = async () => {
      try {
        const headers: Record<string, string> = {};
        if (studentToken) {
          headers['Authorization'] = `Bearer ${studentToken}`;
        }
        const res = await fetch('/api/student/auth/session', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!active) return;

        if (data && data.authenticated === false) {
          localStorage.removeItem('restored_user');
          setUser(null);
          setStudentToken(null);
          setSessionReplacedNotice(
            data.sessionReplaced
              ? 'আপনার স্টুডেন্ট আইডি অন্য একটি ডিভাইসে লগইন হয়েছে, তাই এই ডিভাইস থেকে স্বয়ংক্রিয়ভাবে লগআউট করা হয়েছে।'
              : 'আপনার লগইন সেশনটি সমাপ্ত হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।'
          );
        }
      } catch {
        // Ignore transient offline network errors
      }
    };

    const intervalId = window.setInterval(verifySingleDeviceSession, 8000);
    const onFocus = () => {
      void verifySingleDeviceSession();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void verifySingleDeviceSession();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [user, isAdmin, studentToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        adminRole,
        adminToken,
        studentToken,
        loading,
        sessionReplacedNotice,
        clearSessionNotice,
        setStudentAuthenticated,
        updateStudentProfile,
        setAdminAuthenticated,
        signOut,
      }}
    >
      {sessionReplacedNotice && (
        <div
          role="alert"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[400] max-w-md w-[calc(100%-2rem)] bg-amber-600 text-white px-4 py-3 rounded-2xl shadow-2xl border border-amber-400 flex items-center justify-between gap-3 text-xs font-bold"
        >
          <span>{sessionReplacedNotice}</span>
          <button
            type="button"
            onClick={clearSessionNotice}
            className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white shrink-0 font-black"
          >
            OK
          </button>
        </div>
      )}
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
