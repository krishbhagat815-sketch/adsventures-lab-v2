import {
  Bell,
  Building2,
  CheckSquare,
  FolderKanban,
  Home,
  LogOut,
  Menu,
  User,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { NotificationUnreadBadge } from './NotificationBell';
import { useAuth } from '../context/AuthContext';
import { ROLE_META } from '../types';

export const USER_NAV: { path: string; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { path: '/user/dashboard', label: 'Dashboard', icon: Home },
  { path: '/user/my-tasks', label: 'My Tasks', icon: CheckSquare },
  { path: '/user/my-projects', label: 'My Projects', icon: FolderKanban },
  { path: '/user/my-department', label: 'My Department', icon: Building2 },
  { path: '/user/profile', label: 'Profile', icon: User },
  { path: '/user/notifications', label: 'Notifications', icon: Bell },
];

export function UserLayout({
  pathname,
  onNavigate,
  children,
}: {
  pathname: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}) {
  const { portalUser, logoutPortal } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!portalUser) return null;

  const activeItem = USER_NAV.find((n) => n.path === pathname) || USER_NAV[0];

  const sidebar = (
    <div className="flex h-full flex-col border-r border-[#e3e9ee] bg-white text-[#2c3f4e]">
      <div className="flex items-center justify-between border-b border-[#edf1f4] px-4 py-4">
        <div>
          <img
            src="/brand/adsventureslab.png"
            alt="AdsVentures Lab"
            className="h-8 w-auto object-contain"
          />
          <div className="mt-1 text-[10.5px] font-semibold text-[#6b7d8c]">Employee Workspace</div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-[#738391] lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* ZERO Admin links or management controls */}
      <nav className="flex-1 space-y-1 px-2.5 py-4" aria-label="User navigation">
        {USER_NAV.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.path;
          return (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                onNavigate(item.path);
                setMobileOpen(false);
              }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                active
                  ? 'bg-[#edf2f6] font-bold text-[#16232e]'
                  : 'text-[#556776] hover:bg-[#f6f8fa] hover:text-[#16232e]'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#4e6c87]' : 'text-[#8495a3]'}`} />
              <span className="truncate">{item.label}</span>
              {item.path === '/user/notifications' && <NotificationUnreadBadge />}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#edf1f4] px-3.5 py-3">
        <div className="truncate text-[12.5px] font-bold text-[#16232e]">{portalUser.displayName}</div>
        <div className="mt-1">
          <span className="inline-flex rounded-full bg-[#e4f3ea] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#177045]">
            {ROLE_META[portalUser.role].short}
          </span>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logoutPortal('user');
            onNavigate('/user/login');
          }}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#dce3e9] py-1.5 text-[12px] font-semibold text-[#4c5e6d] hover:bg-[#f4f7f9]"
        >
          <LogOut className="h-3.5 w-3.5" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f7f9]">
      <aside className="hidden w-[224px] shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebar}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#16232e]/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-[232px]">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between gap-3 border-b border-[#e3e9ee] bg-white px-4 lg:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[#dce3e9] p-1.5 text-[#334656] lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-[17px] font-bold tracking-tight text-[#16232e]">{activeItem.label}</h1>
          </div>

          <span className="rounded-full bg-[#e4f3ea] px-2.5 py-1 text-[10.5px] font-bold text-[#177045]">
            portal:user · {ROLE_META[portalUser.role].departmentLabel}
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1360px] flex-1 space-y-4 p-4 lg:px-7 lg:py-5">{children}</main>
      </div>
    </div>
  );
}
