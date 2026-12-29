import { Moon, Sun } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { getSavedColorScheme, toggleColorScheme, type ColorScheme } from '../utils/theme';

export function ThemeToggleButton({ portal }: { portal?: 'admin' | 'user' }) {
  const { user, adminUser, portalUser } = useAuth();
  const activeUser = portal === 'admin' ? adminUser : portal === 'user' ? portalUser : user;
  const [scheme, setScheme] = useState<ColorScheme>(() => getSavedColorScheme());

  useEffect(() => {
    const onTheme = (e: Event) => {
      const detail = (e as CustomEvent<ColorScheme>).detail;
      if (detail === 'dark' || detail === 'light') setScheme(detail);
    };
    window.addEventListener('avl-theme-change', onTheme);
    return () => window.removeEventListener('avl-theme-change', onTheme);
  }, []);

  const handleToggle = () => {
    const next = toggleColorScheme();
    setScheme(next);
    if (activeUser) {
      api.updateMyPreferences({ themePreference: next }, portal).catch(() => {});
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      title={scheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      aria-label={scheme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#dce3e9] bg-white px-3 text-[11.5px] font-semibold text-[#334656] shadow-sm transition hover:bg-[#f4f7f9]"
    >
      {scheme === 'dark' ? (
        <>
          <Sun className="h-3.5 w-3.5 text-amber-400" />
          <span className="hidden sm:inline">Light</span>
        </>
      ) : (
        <>
          <Moon className="h-3.5 w-3.5 text-[#4e6c87]" />
          <span className="hidden sm:inline">Dark</span>
        </>
      )}
    </button>
  );
}
