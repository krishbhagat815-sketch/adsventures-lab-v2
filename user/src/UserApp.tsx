import React, { useEffect } from 'react';
import { AuthProvider, useAuth } from '../../frontend/src/context/AuthContext';
import { DynamicDepartmentDashboard } from '../../frontend/src/pages/DynamicDepartmentDashboard';
import { ResetPasswordPage } from '../../frontend/src/pages/ResetPasswordPage';
import { UserLoginPage } from '../../frontend/src/pages/UserLoginPage';
import { usePathname } from '../../frontend/src/router';

function UserPortalContent() {
  const { portalUser, userRedirectPath, loading } = useAuth();
  const [pathname, navigate] = usePathname();

  useEffect(() => {
    if (loading) return;
    if (pathname === '/' || pathname === '' || pathname === '/user' || pathname === '/user/') {
      navigate(portalUser ? userRedirectPath : '/user/login', true);
      return;
    }
    if (pathname === '/user/login' && portalUser) {
      navigate(userRedirectPath, true);
      return;
    }
    if (pathname === '/user/dashboard' && portalUser) {
      navigate(userRedirectPath, true);
      return;
    }
    if (pathname === '/user/reset-password') {
      return;
    }
    if (pathname !== '/user/login' && !portalUser) {
      navigate('/user/login', true);
    }
  }, [loading, pathname, portalUser, userRedirectPath, navigate]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f9]">
        <div className="card-surface px-8 py-6 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#dce3e9] border-t-[#4e6c87]" />
          <p className="mt-3 text-sm font-semibold text-[#334656]">Loading Employee Portal…</p>
        </div>
      </div>
    );
  }

  if (pathname === '/user/reset-password') {
    return <ResetPasswordPage portal="user" onGoLogin={() => navigate('/user/login', true)} />;
  }

  if (!portalUser || pathname === '/user/login') {
    return (
      <UserLoginPage
        onSuccess={(redirectPath) => navigate(redirectPath, true)}
        onGoAdminLogin={() => {
          window.location.href = 'http://localhost:5174/admin/login';
        }}
      />
    );
  }

  const deptMatch = pathname.match(/^\/user\/dept\/([^/]+)/);
  const targetSlug = deptMatch ? deptMatch[1] : portalUser.departmentSlug || 'project_management';

  return <DynamicDepartmentDashboard slug={targetSlug} onNavigate={(p) => navigate(p)} />;
}

export default function UserApp() {
  return (
    <AuthProvider>
      <UserPortalContent />
    </AuthProvider>
  );
}
