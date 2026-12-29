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
