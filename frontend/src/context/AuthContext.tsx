import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { api, getPortalToken, setPortalToken, type DemoAccount } from '../api';
import { auth, isFirebaseConfigured } from '../firebase';
import { setSavedCustomRingtone, setSavedRingtoneId } from '../utils/ringtones';
import { applyColorScheme, applySavedSidebarTheme } from '../utils/theme';
import type { PortalType, UserProfile } from '../types';

interface AuthContextValue {
  /** Active portal user (resolved strictly from the active portal session!) */
  adminUser: UserProfile | null;
  portalUser: UserProfile | null;
  userRedirectPath: string;
  /** Backwards-compat alias for reused Admin components */
  user: UserProfile | null;
  users: UserProfile[];
  demoUsers: DemoAccount[];
  loading: boolean;
  isDemoMode: boolean;
  loginAdmin: (creds: { email: string; password: string }) => Promise<void>;
  loginUser: (creds: { email: string; password: string }) => Promise<string>;
  logoutPortal: (portal: PortalType) => Promise<void>;
  logout: () => Promise<void>;
  refreshData: () => Promise<void>;
  switchDemoUser: (uid: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [adminUser, setAdminUser] = useState<UserProfile | null>(null);
  const [portalUser, setPortalUser] = useState<UserProfile | null>(null);
  const [userRedirectPath, setUserRedirectPath] = useState<string>('/user/dashboard');
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [demoUsers, setDemoUsers] = useState<DemoAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const isDemoMode = !isFirebaseConfigured || import.meta.env.VITE_DEMO_MODE !== 'false';

  const refreshData = useCallback(async () => {
    const activeAdmin = getPortalToken('admin');
    const activeUser = getPortalToken('user');

    let nextAdmin: UserProfile | null = null;
    let nextUser: UserProfile | null = null;

    if (activeAdmin) {
      try {
        const res = await api.admin.me();
        nextAdmin = res.user;
      } catch {
        setPortalToken('admin', null);
      }
    }

    if (activeUser) {
      try {
        const res = await api.userPortal.me();
        nextUser = res.user;
        setUserRedirectPath(res.redirectPath || `/user/dept/${res.departmentSlug}`);
      } catch {
        setPortalToken('user', null);
      }
    }

    setAdminUser(nextAdmin);
    setPortalUser(nextUser);

    const activePrefsUser = nextAdmin || nextUser;
    applySavedSidebarTheme(activePrefsUser?.uid || null);
    if (activePrefsUser) {
      if (activePrefsUser.themePreference === 'dark' || activePrefsUser.themePreference === 'light') {
        applyColorScheme(activePrefsUser.themePreference);
      }
      if (activePrefsUser.ringtoneId) {
        setSavedRingtoneId(activePrefsUser.uid, activePrefsUser.ringtoneId);
      }
      if (activePrefsUser.customRingtoneDataUrl && activePrefsUser.customRingtoneName) {
        setSavedCustomRingtone(
          activePrefsUser.uid,
          activePrefsUser.customRingtoneName,
          activePrefsUser.customRingtoneDataUrl
        );
      }
    }

    if (nextAdmin) {
      api.admin.employees().then((r) => setUsers(r.employees)).catch(() => {});
    } else if (nextUser) {
      api.users('user').then((r) => setUsers(r.users)).catch(() => {});
    } else {
      setUsers([]);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        if (isDemoMode) {
          const d = await api.demoUsers().catch(() => ({ users: [] }));
          if (alive) setDemoUsers(d.users);
        }
        await refreshData();
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [isDemoMode, refreshData]);

  const loginAdmin = async (creds: { email: string; password: string }) => {
    if (!creds.email || !creds.password) {
      throw new Error('Email and password are required.');
    }
    if (isFirebaseConfigured && auth) {
      const cred = await signInWithEmailAndPassword(auth, creds.email, creds.password);
      const idToken = await cred.user.getIdToken();
      const res = await api.adminLogin({ idToken });
      setPortalToken('admin', res.token);
      setAdminUser(res.user);
    } else {
      const res = await api.adminLogin({ email: creds.email, password: creds.password });
      setPortalToken('admin', res.token);
      setAdminUser(res.user);
    }
    await refreshData();
  };

  const loginUser = async (creds: { email: string; password: string }): Promise<string> => {
    if (!creds.email || !creds.password) {
      throw new Error('Email and password are required.');
    }
    let targetPath = '/user/dashboard';
    if (isFirebaseConfigured && auth) {
      const cred = await signInWithEmailAndPassword(auth, creds.email, creds.password);
      const idToken = await cred.user.getIdToken();
      const res = await api.userLogin({ idToken });
      setPortalToken('user', res.token);
      setPortalUser(res.user);
      targetPath = res.redirectPath || `/user/dept/${res.departmentSlug}`;
    } else {
      const res = await api.userLogin({ email: creds.email, password: creds.password });
      setPortalToken('user', res.token);
      setPortalUser(res.user);
      targetPath = res.redirectPath || `/user/dept/${res.departmentSlug}`;
    }
    setUserRedirectPath(targetPath);
    await refreshData();
    return targetPath;
  };

  const logoutPortal = async (portal: PortalType) => {
    await api.logout(portal);
    setPortalToken(portal, null);
    if (portal === 'admin') setAdminUser(null);
    else setPortalUser(null);
    if (auth?.currentUser && !getPortalToken('admin') && !getPortalToken('user')) {
      await signOut(auth).catch(() => {});
    }
  };

  const isAdminPath = window.location.pathname.startsWith('/admin');
  const activeUser = isAdminPath ? adminUser : portalUser;

  const logout = async () => {
    await logoutPortal(isAdminPath ? 'admin' : 'user');
  };

  const switchDemoUser = async (_uid: string) => {
    throw new Error('Password login is required. Please sign out and sign in with email and password.');
  };

  return (
    <AuthContext.Provider
      value={{
        adminUser,
        portalUser,
        userRedirectPath,
        user: activeUser,
        users,
        demoUsers,
        loading,
        isDemoMode,
        loginAdmin,
        loginUser,
        logoutPortal,
        logout,
        refreshData,
        switchDemoUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
