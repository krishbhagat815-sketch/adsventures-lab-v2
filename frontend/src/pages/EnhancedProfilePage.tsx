import { Camera, Check, KeyRound, Moon, Music, Pencil, Play, Sun, Trash2, Upload, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { playNotificationRingtone } from '../components/NotificationBell';
import { compressAvatarFile, UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import {
  BUILT_IN_RINGTONES,
  getSavedCustomRingtone,
  getSavedRingtoneId,
  setSavedCustomRingtone,
  setSavedRingtoneId,
} from '../utils/ringtones';
import { applyColorScheme, getSavedColorScheme, type ColorScheme } from '../utils/theme';
import { ROLE_META } from '../types';

export type ThemeMode = 'default' | 'solid' | 'gradient';

export interface UserAppearancePrefs {
  timeFormat: '12h' | '24h';
  browserNotifications: boolean;
  soundAlerts: boolean;
  themeMode: ThemeMode;
  primaryHex: string;
  secondaryHex: string;
  brightness: number; // 20..100
}

const DEFAULT_PREFS: UserAppearancePrefs = {
  timeFormat: '12h',
  browserNotifications: true,
  soundAlerts: true,
  themeMode: 'default',
  primaryHex: '#2743B0',
  secondaryHex: '#0F766E',
  brightness: 60,
};

const STORAGE_PREFIX = 'avl_profile_prefs_';

function loadPrefs(uid: string): UserAppearancePrefs {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function applyThemePrefs(prefs: UserAppearancePrefs) {
  const root = document.documentElement;
  if (prefs.themeMode === 'default') {
    root.style.setProperty('--avl-sidebar-bg', '#253644');
    root.style.setProperty('--avl-accent', '#4e6c87');
    return;
  }
  if (prefs.themeMode === 'solid') {
    root.style.setProperty('--avl-sidebar-bg', prefs.primaryHex);
    root.style.setProperty('--avl-accent', prefs.primaryHex);
    return;
  }
  root.style.setProperty(
    '--avl-sidebar-bg',
    `linear-gradient(160deg, ${prefs.primaryHex} 0%, ${prefs.secondaryHex} 100%)`
  );
  root.style.setProperty('--avl-accent', prefs.primaryHex);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [39, 67, 176];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [39, 67, 176];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hslToHex(h: number, s: number, l: number): string {
  const sat = s / 100;
  const lig = l / 100;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = lig - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full border transition ${
        checked ? 'border-[#3e586e] bg-[#4e6c87]' : 'border-[#cbd5e1] bg-[#e2e8f0]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition ${
          checked ? 'translate-x-[21px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function EnhancedProfilePage({
  departmentName,
}: {
  departmentName?: string;
}) {
  const { user, adminUser, portalUser, users, refreshData } = useAuth();
  const activePortal = adminUser && user?.uid === adminUser.uid ? 'admin' : portalUser ? 'user' : undefined;
  const uid = user?.uid || 'anon';
  const [prefs, setPrefs] = useState<UserAppearancePrefs>(() => loadPrefs(uid));
  const [savedNotice, setSavedNotice] = useState('');
  const [markerPos, setMarkerPos] = useState<{ x: number; y: number }>({ x: 34, y: 24 });
  const [activeSlot, setActiveSlot] = useState<'primary' | 'secondary'>('primary');
  const [colorScheme, setColorScheme] = useState<ColorScheme>(() => getSavedColorScheme());
  const [selectedRingtone, setSelectedRingtone] = useState<string>(() => getSavedRingtoneId(uid));
  const [customRingName, setCustomRingName] = useState<string | null>(() => getSavedCustomRingtone(uid).name);
  const [customRingData, setCustomRingData] = useState<string | null>(() => getSavedCustomRingtone(uid).dataUrl);
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingRing, setUploadingRing] = useState(false);
  const [editingAccount, setEditingAccount] = useState(false);
  const [acctName, setAcctName] = useState('');
  const [acctEmail, setAcctEmail] = useState('');
  const [acctCurrentPwd, setAcctCurrentPwd] = useState('');
  const [acctNewPwd, setAcctNewPwd] = useState('');
  const [acctConfirmPwd, setAcctConfirmPwd] = useState('');
  const [acctBusy, setAcctBusy] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const ringInputRef = useRef<HTMLInputElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const loaded = loadPrefs(uid);
    setPrefs(loaded);
    applyThemePrefs(loaded);
    setSelectedRingtone(user?.ringtoneId || getSavedRingtoneId(uid));
    setCustomRingName(user?.customRingtoneName || getSavedCustomRingtone(uid).name);
    setCustomRingData(user?.customRingtoneDataUrl || getSavedCustomRingtone(uid).dataUrl);
  }, [uid, user?.ringtoneId, user?.customRingtoneName, user?.customRingtoneDataUrl]);

  useEffect(() => {
    const onTheme = (e: Event) => {
      const detail = (e as CustomEvent<ColorScheme>).detail;
      if (detail === 'dark' || detail === 'light') setColorScheme(detail);
    };
    window.addEventListener('avl-theme-change', onTheme);
    return () => window.removeEventListener('avl-theme-change', onTheme);
  }, []);

  const flashProfileMsg = (text: string) => {
    setProfileErr('');
    setProfileMsg(text);
    window.setTimeout(() => setProfileMsg((cur) => (cur === text ? '' : cur)), 3200);
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingPhoto(true);
    setProfileErr('');
    try {
      const dataUrl = await compressAvatarFile(file);
      await api.updateMyPreferences({ avatarUrl: dataUrl }, activePortal);
      await refreshData();
      flashProfileMsg('Profile photo updated!');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not update profile photo.');
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    setUploadingPhoto(true);
    setProfileErr('');
    try {
      await api.updateMyPreferences({ avatarUrl: null }, activePortal);
      await refreshData();
      flashProfileMsg('Profile photo removed.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not remove photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSchemeSelect = async (next: ColorScheme) => {
    setColorScheme(next);
    applyColorScheme(next);
    window.dispatchEvent(new CustomEvent('avl-theme-change', { detail: next }));
    try {
      await api.updateMyPreferences({ themePreference: next }, activePortal);
      flashProfileMsg(next === 'dark' ? 'Dark Mode enabled.' : 'Light Mode enabled.');
    } catch {
      // local preference already applied
    }
  };

  const handleChooseRingtone = async (id: string) => {
    setSelectedRingtone(id);
    setSavedRingtoneId(uid, id);
    void playNotificationRingtone(id, id === 'custom' ? customRingData : null);
    try {
      await api.updateMyPreferences({ ringtoneId: id }, activePortal);
      const label =
        id === 'custom'
          ? customRingName || 'Custom Ringtone'
          : BUILT_IN_RINGTONES.find((r) => r.id === id)?.name || id;
      flashProfileMsg(`Ringtone saved: ${label}`);
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not save ringtone preference.');
    }
  };

  const handleCustomRingtoneUpload = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.name)) {
      setProfileErr('Please select an MP3, WAV, OGG, M4A, or AAC audio file.');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setProfileErr('Custom ringtone file must be under 1.5 MB.');
      return;
    }
    setUploadingRing(true);
    setProfileErr('');
    const reader = new FileReader();
    reader.onerror = () => {
      setProfileErr('Could not read audio file.');
      setUploadingRing(false);
    };
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result);
        await api.updateMyPreferences(
          {
            ringtoneId: 'custom',
            customRingtoneName: file.name.slice(0, 100),
            customRingtoneDataUrl: dataUrl,
          },
          activePortal
        );
        setCustomRingName(file.name.slice(0, 100));
        setCustomRingData(dataUrl);
        setSelectedRingtone('custom');
        setSavedCustomRingtone(uid, file.name.slice(0, 100), dataUrl);
        setSavedRingtoneId(uid, 'custom');
        void playNotificationRingtone('custom', dataUrl);
        flashProfileMsg(`Custom ringtone uploaded & selected: ${file.name}`);
      } catch (err) {
        setProfileErr(err instanceof Error ? err.message : 'Could not upload custom ringtone.');
      } finally {
        setUploadingRing(false);
        if (ringInputRef.current) ringInputRef.current.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveCustomRingtone = async () => {
    setUploadingRing(true);
    try {
      await api.updateMyPreferences(
        { ringtoneId: 'classic_chime', customRingtoneName: null, customRingtoneDataUrl: null },
        activePortal
      );
      setCustomRingName(null);
      setCustomRingData(null);
      setSelectedRingtone('classic_chime');
      setSavedCustomRingtone(uid, null, null);
      setSavedRingtoneId(uid, 'classic_chime');
      flashProfileMsg('Custom ringtone removed. Switched to Classic Chime.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not remove custom ringtone.');
    } finally {
      setUploadingRing(false);
    }
  };

  const reportingManager = useMemo(() => {
    if (!user?.seniorUid) return 'Executive / Admin';
    return users.find((u) => u.uid === user.seniorUid)?.displayName || 'Sr. Project Manager';
  }, [user?.seniorUid, users]);

  const activeHex = activeSlot === 'primary' ? prefs.primaryHex : prefs.secondaryHex;
  const [r, g, b] = useMemo(() => hexToRgb(activeHex), [activeHex]);

  const pickFromWheel = (clientX: number, clientY: number) => {
    const el = wheelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const dx = clientX - rect.left - cx;
    const dy = clientY - rect.top - cy;
    const radius = rect.width / 2;
    const dist = Math.min(radius, Math.hypot(dx, dy));
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const hue = (angleDeg + 360 + 90) % 360;
    const sat = Math.round((dist / radius) * 100);
    const hex = hslToHex(hue, sat, prefs.brightness);

    const clampedRatio = radius > 0 ? dist / Math.max(dist, 0.001) : 1;
    setMarkerPos({
      x: Math.round(((cx + (Math.hypot(dx, dy) > radius ? dx * (radius / Math.hypot(dx, dy)) : dx * clampedRatio)) / rect.width) * 100),
      y: Math.round(((cy + (Math.hypot(dx, dy) > radius ? dy * (radius / Math.hypot(dx, dy)) : dy * clampedRatio)) / rect.height) * 100),
    });

    setPrefs((prev) => ({
      ...prev,
      themeMode: prev.themeMode === 'default' ? 'solid' : prev.themeMode,
      ...(activeSlot === 'primary' ? { primaryHex: hex } : { secondaryHex: hex }),
    }));
  };

  const persistPrefs = (next: UserAppearancePrefs, notice: string) => {
    setPrefs(next);
    localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(next));
    applyThemePrefs(next);
    setSavedNotice(notice);
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleSaveAdminAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin') return;
    setProfileErr('');
    if (acctNewPwd && acctNewPwd.length < 6) {
      setProfileErr('New password must be at least 6 characters.');
      return;
    }
    if (acctNewPwd && acctNewPwd !== acctConfirmPwd) {
      setProfileErr('New password and confirm password do not match.');
      return;
    }
    if (acctNewPwd && !acctCurrentPwd) {
      setProfileErr('Please enter your current password to change password.');
      return;
    }
    setAcctBusy(true);
    try {
      await api.admin.updateOwnProfile({
        displayName: acctName.trim(),
        email: acctEmail.trim(),
        ...(acctNewPwd ? { currentPassword: acctCurrentPwd, newPassword: acctNewPwd } : {}),
      });
      await refreshData();
      setEditingAccount(false);
      setAcctCurrentPwd('');
      setAcctNewPwd('');
      setAcctConfirmPwd('');
      flashProfileMsg('Admin account updated successfully!');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Could not update Admin account.');
    } finally {
      setAcctBusy(false);
    }
  };

  if (!user) return null;

  const deptLabel = departmentName || ROLE_META[user.role].departmentLabel;
  const previewSidebarBg =
    prefs.themeMode === 'default'
      ? '#253644'
      : prefs.themeMode === 'solid'
        ? prefs.primaryHex
        : `linear-gradient(160deg, ${prefs.primaryHex} 0%, ${prefs.secondaryHex} 100%)`;
  const previewAccent = prefs.themeMode === 'default' ? '#4e6c87' : prefs.primaryHex;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-[#16232e]">My profile</h2>
        {profileMsg && (
          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700">
            {profileMsg}
          </span>
        )}
        {profileErr && (
          <span className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-700">
            {profileErr}
          </span>
        )}
      </div>

      {/* Top 2-Column Layout matching Screenshot 1 */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left Column: Identity + HR Record */}
        <div className="space-y-4 lg:col-span-6">
          <div className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3.5">
              <div className="flex items-center gap-3.5">
                <div className="relative">
                  <UserAvatar name={user.displayName} avatarUrl={user.avatarUrl} size="lg" />
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    title="Change profile photo"
                    aria-label="Change profile photo"
                    className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#4e6c87] text-white shadow transition hover:bg-[#3a5268] disabled:opacity-50"
                  >
                    <Camera className="h-3 w-3" />
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0] || null)}
                  />
                </div>
                <div>
                  <div className="text-[15px] font-bold text-[#16232e]">{user.displayName}</div>
                  <div className="text-[11.5px] text-[#738391]">
                    {ROLE_META[user.role].label} · {deptLabel}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="btn-secondary py-1.5 text-[11px]"
                >
                  <Upload className="h-3 w-3" /> {uploadingPhoto ? 'Uploading…' : 'Change Photo'}
                </button>
                {user.avatarUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => void handleRemovePhoto()}
                    title="Remove profile photo"
                    className="rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#738391]">
                Account Details
              </div>
              {user.role === 'admin' && !editingAccount && (
                <button
                  type="button"
                  onClick={() => {
                    setAcctName(user.displayName);
                    setAcctEmail(user.email);
                    setAcctCurrentPwd('');
                    setAcctNewPwd('');
                    setAcctConfirmPwd('');
                    setProfileErr('');
                    setEditingAccount(true);
                  }}
                  className="btn-secondary py-1 text-[11px]"
                >
                  <Pencil className="h-3 w-3" /> Edit Name, Email &amp; Password
                </button>
              )}
            </div>

            {user.role === 'admin' && editingAccount ? (
              <form onSubmit={handleSaveAdminAccount} className="mt-3 space-y-3 rounded-xl border border-[#d2e3fc] bg-[#f4f8ff]/60 p-4 text-xs">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#16232e]">
                    <KeyRound className="h-3.5 w-3.5 text-[#4e6c87]" /> Update Admin Credentials
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingAccount(false)}
                    className="rounded p-0.5 text-[#738391] hover:bg-[#e8edf1]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Name *</label>
                    <input
                      required
                      minLength={2}
                      value={acctName}
                      onChange={(e) => setAcctName(e.target.value)}
                      className="field-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-[#556776]">Email *</label>
                    <input
                      required
                      type="email"
                      value={acctEmail}
                      onChange={(e) => setAcctEmail(e.target.value)}
                      className="field-input text-xs"
                    />
                  </div>
                </div>
                <div className="border-t border-[#d2e3fc] pt-2.5">
                  <div className="mb-2 text-[10.5px] font-semibold text-[#556776]">
                    Change Password <span className="font-normal text-[#7c8c99]">(leave blank to keep current password)</span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Current Password</label>
                      <input
                        type="password"
                        value={acctCurrentPwd}
                        onChange={(e) => setAcctCurrentPwd(e.target.value)}
                        placeholder="Current"
                        className="field-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">New Password</label>
                      <input
                        type="password"
                        minLength={6}
                        value={acctNewPwd}
                        onChange={(e) => setAcctNewPwd(e.target.value)}
                        placeholder="Min 6 chars"
                        className="field-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10.5px] font-semibold text-[#556776]">Confirm Password</label>
                      <input
                        type="password"
                        minLength={6}
                        value={acctConfirmPwd}
                        onChange={(e) => setAcctConfirmPwd(e.target.value)}
                        placeholder="Re-enter"
                        className="field-input text-xs"
                      />
                    </div>
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingAccount(false)} className="btn-secondary py-1.5 text-xs">
                    Cancel
                  </button>
                  <button type="submit" disabled={acctBusy} className="btn-primary py-1.5 text-xs">
                    {acctBusy ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3.5 text-[12.5px]">
                <div>
                  <div className="text-[11px] text-[#7c8c99]">Name</div>
                  <div className="mt-0.5 font-medium text-[#16232e]">{user.displayName}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7c8c99]">Email</div>
                  <div className="mt-0.5 font-medium text-[#16232e] break-all">{user.email}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7c8c99]">Role</div>
                  <div className="mt-0.5 font-medium text-[#16232e]">{ROLE_META[user.role].label}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7c8c99]">Department</div>
                  <div className="mt-0.5 font-medium text-[#16232e]">{deptLabel}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#7c8c99]">Position</div>
                  <div className="mt-0.5 font-medium text-[#16232e]">{user.designation || ROLE_META[user.role].label}</div>
                </div>
              </div>
            )}

            <p className="mt-5 text-[11px] text-[#7c8c99]">
              {user.role === 'admin'
                ? 'Only Admin can change account name, email, and password.'
                : 'Name, email & password changes are restricted to Admin only. To change your department or position, ask the Sr. Project Manager.'}
            </p>
          </div>

          <div className="card-surface p-5">
            <h3 className="text-[13.5px] font-bold text-[#16232e]">My HR record</h3>
            <div className="mt-3 rounded-xl border border-[#e8edf1] bg-[#fafbfc] px-4 py-3.5 text-center text-[12px] text-[#5e707f]">
              HR has not set up your HR record yet.
            </div>
            <div className="mt-3.5">
              <div className="text-[11px] text-[#7c8c99]">Reporting manager</div>
              <div className="mt-0.5 text-[12.5px] font-medium text-[#16232e]">{reportingManager}</div>
            </div>
            <p className="mt-4 text-[11px] text-[#7c8c99]">To correct these details, contact HR.</p>
          </div>
        </div>

        {/* Right Column: Time Format + Notifications */}
        <div className="space-y-4 lg:col-span-6">
          <div className="card-surface p-5">
            <h3 className="text-[13.5px] font-bold text-[#16232e]">Time format</h3>
            <label htmlFor="time-fmt" className="mt-3 block text-[11px] font-semibold text-[#5e707f]">
              Show times as
            </label>
            <select
              id="time-fmt"
              value={prefs.timeFormat}
              onChange={(e) =>
                persistPrefs(
                  { ...prefs, timeFormat: e.target.value as '12h' | '24h' },
                  'Time format preference saved.'
                )
              }
              className="field-input mt-1.5"
            >
              <option value="12h">12-hour (2:30 PM)</option>
              <option value="24h">24-hour (14:30)</option>
            </select>
            <p className="mt-2.5 text-[11px] text-[#7c8c99]">
              Example: office hours{' '}
              {prefs.timeFormat === '12h' ? '9:30 AM – 6:30 PM IST.' : '09:30 – 18:30 IST.'}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-[#7c8c99]">
              Display only. Saved times, attendance rules and IST calculations do not change; dates are never shifted.
            </p>
          </div>

          <div className="card-surface p-5">
            <h3 className="text-[13.5px] font-bold text-[#16232e]">My notifications</h3>
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[12.5px] font-semibold text-[#16232e]">Browser notifications</div>
                  <div className="text-[11px] text-[#7c8c99]">Show a system notification for new tasks</div>
                </div>
                <Toggle
                  label="Browser notifications"
                  checked={prefs.browserNotifications}
                  onChange={(next) =>
                    persistPrefs({ ...prefs, browserNotifications: next }, 'Notification preference saved.')
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[12.5px] font-semibold text-[#16232e]">Sound alerts</div>
                </div>
                <Toggle
                  label="Sound alerts"
                  checked={prefs.soundAlerts}
                  onChange={(next) =>
                    persistPrefs({ ...prefs, soundAlerts: next }, 'Sound alert preference saved.')
                  }
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dark & Light Mode Card */}
      <section className="card-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-[14px] font-bold text-[#16232e]">Display Mode (Dark / Light)</h3>
            <p className="mt-0.5 text-[11.5px] text-[#738391]">
              Switch your workspace between crisp Light mode and eye-friendly Dark mode anytime.
            </p>
          </div>
          <div className="inline-flex rounded-full border border-[#dce3e9] bg-[#f4f7f9] p-1">
            <button
              type="button"
              onClick={() => void handleSchemeSelect('light')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                colorScheme === 'light'
                  ? 'bg-white text-[#16232e] shadow-sm'
                  : 'text-[#6d7f8e] hover:text-[#16232e]'
              }`}
            >
              <Sun className="h-3.5 w-3.5 text-amber-500" /> Light
            </button>
            <button
              type="button"
              onClick={() => void handleSchemeSelect('dark')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                colorScheme === 'dark'
                  ? 'bg-[#253644] text-white shadow-sm'
                  : 'text-[#6d7f8e] hover:text-[#16232e]'
              }`}
            >
              <Moon className="h-3.5 w-3.5 text-sky-400" /> Dark
            </button>
          </div>
        </div>
      </section>

      {/* Notification Ringtones Card (10 Built-in + Custom Upload) */}
      <section className="card-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-[14.5px] font-bold text-[#16232e]">
              <Music className="h-4 w-4 text-[#4e6c87]" /> Notification Ringtones (10 Built-in + Custom)
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#738391]">
              Preview &amp; pick any of the 10 built-in tones, or upload your own MP3/WAV/OGG/M4A ringtone (max 1.5 MB).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={uploadingRing}
              onClick={() => ringInputRef.current?.click()}
              className="btn-primary py-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5" /> {uploadingRing ? 'Uploading…' : 'Upload Custom Ringtone'}
            </button>
            <input
              ref={ringInputRef}
              type="file"
              accept="audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/aac,.mp3,.wav,.ogg,.m4a,.aac"
              className="hidden"
              onChange={(e) => handleCustomRingtoneUpload(e.target.files?.[0] || null)}
            />
          </div>
        </div>

        {/* Custom Uploaded Ringtone Row */}
        {customRingData && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
              selectedRingtone === 'custom'
                ? 'border-[#4e6c87] bg-[#eef3f7]'
                : 'border-[#e3e9ee] bg-[#fafbfc]'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#16232e]">
                <span>Custom: {customRingName || 'My Ringtone'}</span>
                {selectedRingtone === 'custom' && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#157547] px-2 py-0.5 text-[10px] font-bold text-white">
                    <Check className="h-2.5 w-2.5" /> Active
                  </span>
                )}
              </div>
              <div className="text-[10.5px] text-[#738391]">Your uploaded audio ringtone</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void playNotificationRingtone('custom', customRingData)}
                className="btn-secondary py-1 text-[11px]"
              >
                <Play className="h-3 w-3" /> Play
              </button>
              {selectedRingtone !== 'custom' && (
                <button
                  type="button"
                  onClick={() => void handleChooseRingtone('custom')}
                  className="btn-primary py-1 text-[11px]"
                >
                  Use
                </button>
              )}
              <button
                type="button"
                disabled={uploadingRing}
                onClick={() => void handleRemoveCustomRingtone()}
                className="rounded-full border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                title="Remove custom ringtone"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {/* 10 Built-in Ringtones Grid */}
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {BUILT_IN_RINGTONES.map((tone, idx) => {
            const active = selectedRingtone === tone.id;
            return (
              <div
                key={tone.id}
                className={`flex flex-col justify-between rounded-xl border p-3 transition ${
                  active
                    ? 'border-[#4e6c87] bg-[#eef3f7] ring-1 ring-[#4e6c87]/30'
                    : 'border-[#e3e9ee] bg-[#fafbfc] hover:border-[#b7c7d6]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] font-bold text-[#738391]">#{idx + 1}</span>
                    {active && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#157547] px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                        <Check className="h-2.5 w-2.5" /> Active
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs font-bold text-[#16232e]">{tone.name}</div>
                  <div className="text-[10.5px] text-[#738391]">{tone.description}</div>
                </div>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void playNotificationRingtone(tone.id)}
                    className="btn-secondary flex-1 py-1 text-[11px]"
                  >
                    <Play className="h-3 w-3" /> Play
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleChooseRingtone(tone.id)}
                    className={`flex-1 rounded-full py-1 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-[#157547] text-white'
                        : 'bg-[#4e6c87] text-white hover:bg-[#3f586e]'
                    }`}
                  >
                    {active ? 'Selected' : 'Use'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Full-Width Card: Appearance & Theme (Exact match to Screenshot 2!) */}
      <section className="card-surface p-6">
        <h3 className="text-[14.5px] font-bold text-[#16232e]">Appearance &amp; Theme</h3>
        <p className="mt-1 max-w-4xl text-[11.5px] leading-relaxed text-[#738391]">
          Your own colours for the sidebar, the active menu item, headings, main buttons and links. Only you see them, on
          every device you sign in on. Status colours (attendance IN / BREAK / OUT, overdue, unread, warnings) never change.
        </p>

        {/* Radio Mode Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-5 text-[12px] font-medium text-[#16232e]">
          {[
            { value: 'default' as ThemeMode, label: 'Default' },
            { value: 'solid' as ThemeMode, label: 'Solid colour' },
            { value: 'gradient' as ThemeMode, label: 'Two-colour gradient' },
          ].map((opt) => (
            <label key={opt.value} className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="theme-mode"
                checked={prefs.themeMode === opt.value}
                onChange={() => setPrefs((p) => ({ ...p, themeMode: opt.value }))}
                className="accent-[#4e6c87]"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>

        <div className="mt-5 grid gap-8 lg:grid-cols-12">
          {/* Left: Interactive Color Wheel + Brightness + Hex/RGB */}
          <div className="space-y-4 lg:col-span-4">
            <div
              ref={wheelRef}
              onMouseDown={(e) => {
                dragging.current = true;
                pickFromWheel(e.clientX, e.clientY);
              }}
              onMouseMove={(e) => {
                if (dragging.current) pickFromWheel(e.clientX, e.clientY);
              }}
              onMouseUp={() => {
                dragging.current = false;
              }}
              onMouseLeave={() => {
                dragging.current = false;
              }}
              style={{
                background:
                  'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0) 72%), conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
              }}
              className="relative h-52 w-52 cursor-crosshair select-none rounded-full shadow-inner"
              role="application"
              aria-label="Color wheel picker"
            >
              <span
                style={{ left: `${markerPos.x}%`, top: `${markerPos.y}%` }}
                className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow ring-1 ring-black/40"
              />
            </div>

            <div>
              <label htmlFor="theme-brightness" className="block text-[11.5px] font-medium text-[#3f5263]">
                Brightness
              </label>
              <input
                id="theme-brightness"
                type="range"
                min={20}
                max={80}
                value={prefs.brightness}
                onChange={(e) => {
                  const bVal = Number(e.target.value);
                  setPrefs((p) => ({ ...p, brightness: bVal }));
                }}
                className="mt-1.5 w-56 accent-[#8fa3b5]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setActiveSlot('primary')}
                style={{ backgroundColor: prefs.primaryHex }}
                title="Primary colour"
                className={`h-8 w-8 rounded-lg border-2 ${activeSlot === 'primary' ? 'border-[#16232e] ring-2 ring-[#4e6c87]/30' : 'border-white shadow'}`}
              />
              {prefs.themeMode === 'gradient' && (
                <button
                  type="button"
                  onClick={() => setActiveSlot('secondary')}
                  style={{ backgroundColor: prefs.secondaryHex }}
                  title="Secondary gradient colour"
                  className={`h-8 w-8 rounded-lg border-2 ${activeSlot === 'secondary' ? 'border-[#16232e] ring-2 ring-[#4e6c87]/30' : 'border-white shadow'}`}
                />
              )}
              <div>
                <div className="mb-0.5 text-[10px] font-medium text-[#5e707f]">
                  {prefs.themeMode === 'gradient' && activeSlot === 'secondary' ? 'Second colour' : 'Colour'}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={activeHex}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setPrefs((p) => ({
                        ...p,
                        themeMode: p.themeMode === 'default' ? 'solid' : p.themeMode,
                        ...(activeSlot === 'primary' ? { primaryHex: v } : { secondaryHex: v }),
                      }));
                    }}
                    className="w-24 rounded-lg border border-[#dce3e9] px-2.5 py-1 text-[11.5px] font-mono text-[#16232e]"
                  />
                  <span className="rounded-lg border border-[#e8edf1] bg-[#fafbfc] px-2.5 py-1 text-[11.5px] text-[#5e707f]">
                    rgb({r}, {g}, {b})
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Live Preview + Save / Reset */}
          <div className="lg:col-span-8">
            <div className="mb-2 text-[11.5px] font-medium text-[#5e707f]">Live preview</div>

            <div className="flex overflow-hidden rounded-xl border border-[#dce3e9] bg-[#f4f7f9]">
              <div style={{ background: previewSidebarBg }} className="w-36 shrink-0 p-3 text-white transition-all">
                <div className="text-[11px] font-bold">AdsVentures Lab</div>
                <div className="mt-3 space-y-1 text-[10.5px]">
                  <div className="rounded px-2 py-1 text-white/75">Dashboard</div>
                  <div className="rounded bg-white/15 px-2 py-1 font-semibold text-white">My Tasks</div>
                  <div className="rounded px-2 py-1 text-white/75">Team Chat</div>
                </div>
              </div>

              <div className="flex-1 p-4 space-y-3">
                <div className="border-b border-[#e3e9ee] pb-1.5 text-[13px] font-bold text-[#16232e]">
                  Heading
                </div>
                <div className="flex items-center gap-3">
                  <span
                    style={{ backgroundColor: previewAccent }}
                    className="rounded-lg px-3.5 py-1.5 text-[11px] font-semibold text-white"
                  >
                    Main button
                  </span>
                  <span style={{ color: previewAccent }} className="text-[11.5px] font-medium underline">
                    A link
                  </span>
                </div>
                <div>
                  <div className="mb-1.5 text-[10.5px] text-[#738391]">Status colours stay the same:</div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span className="rounded-full bg-[#157547] px-2.5 py-0.5 text-white">IN</span>
                    <span className="rounded-full bg-[#c25e1a] px-2.5 py-0.5 text-white">BREAK</span>
                    <span className="rounded-full bg-[#1d63dc] px-2.5 py-0.5 text-white">BREAK END</span>
                    <span className="rounded-full bg-[#b91c1c] px-2.5 py-0.5 text-white">OUT</span>
                    <span className="rounded-full border border-[#f5c7c7] bg-[#fdf2f2] px-2.5 py-0.5 text-[#b43c3c]">Overdue</span>
                  </div>
                </div>
              </div>
            </div>

            <p className="mt-2.5 text-[11px] text-[#7c8c99]">
              {prefs.themeMode === 'default'
                ? 'The standard AdsVentures Lab colours.'
                : prefs.themeMode === 'solid'
                  ? `Custom solid theme (${prefs.primaryHex}).`
                  : `Custom gradient theme (${prefs.primaryHex} → ${prefs.secondaryHex}).`}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => persistPrefs(prefs, 'Theme saved and applied.')}
                className="rounded-lg bg-[#5b748c] px-4 py-2 text-[12px] font-semibold text-white transition hover:bg-[#496178]"
              >
                Save Theme
              </button>
              <button
                type="button"
                onClick={() => persistPrefs(DEFAULT_PREFS, 'Reset to default AdsVentures Lab theme.')}
                className="rounded-lg border border-[#dce3e9] bg-white px-4 py-2 text-[12px] font-semibold text-[#16232e] hover:bg-[#f4f7f9]"
              >
                Reset to Default
              </button>
              <span className="text-[11.5px] text-[#738391]">
                {savedNotice || (prefs.themeMode === 'default' ? 'Using the default theme.' : 'Custom theme active.')}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
