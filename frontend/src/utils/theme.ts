export type ColorScheme = 'light' | 'dark';

const SCHEME_KEY = 'avl_color_scheme';

export function getSavedColorScheme(): ColorScheme {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem(SCHEME_KEY);
  return saved === 'dark' ? 'dark' : 'light';
}

export function applyColorScheme(scheme: ColorScheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', scheme === 'dark');
  root.setAttribute('data-theme', scheme);
  try {
    localStorage.setItem(SCHEME_KEY, scheme);
  } catch {
    // ignore storage errors
  }
}

export function toggleColorScheme(): ColorScheme {
  const next: ColorScheme = getSavedColorScheme() === 'dark' ? 'light' : 'dark';
  applyColorScheme(next);
  window.dispatchEvent(new CustomEvent('avl-theme-change', { detail: next }));
  return next;
}

export type SidebarThemeMode = 'default' | 'solid' | 'gradient';

export interface SavedSidebarTheme {
  themeMode: SidebarThemeMode;
  primaryHex: string;
  secondaryHex: string;
  brightness: number;
}

const PROFILE_PREFS_PREFIX = 'avl_profile_prefs_';

export function applySavedSidebarTheme(uid?: string | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (!uid) {
    root.style.setProperty('--avl-sidebar-bg', '#253644');
    root.style.setProperty('--avl-accent', '#4e6c87');
    return;
  }
  try {
    const raw = localStorage.getItem(`${PROFILE_PREFS_PREFIX}${uid}`);
    if (!raw) {
      root.style.setProperty('--avl-sidebar-bg', '#253644');
      root.style.setProperty('--avl-accent', '#4e6c87');
      return;
    }
    const parsed = JSON.parse(raw) as Partial<SavedSidebarTheme>;
    if (parsed.themeMode === 'solid' && parsed.primaryHex) {
      root.style.setProperty('--avl-sidebar-bg', parsed.primaryHex);
      root.style.setProperty('--avl-accent', parsed.primaryHex);
      return;
    }
    if (parsed.themeMode === 'gradient' && parsed.primaryHex && parsed.secondaryHex) {
      root.style.setProperty(
        '--avl-sidebar-bg',
        `linear-gradient(160deg, ${parsed.primaryHex} 0%, ${parsed.secondaryHex} 100%)`
      );
      root.style.setProperty('--avl-accent', parsed.primaryHex);
      return;
    }
    root.style.setProperty('--avl-sidebar-bg', '#253644');
    root.style.setProperty('--avl-accent', '#4e6c87');
  } catch {
    root.style.setProperty('--avl-sidebar-bg', '#253644');
    root.style.setProperty('--avl-accent', '#4e6c87');
  }
}
