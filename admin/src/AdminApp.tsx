import React, { useEffect, useState } from 'react';
import { AdminLayout } from '../../frontend/src/components/AdminLayout';
import type { PageKey } from '../../frontend/src/components/Layout';
import { AuthProvider, useAuth } from '../../frontend/src/context/AuthContext';
import { AccessControlPage } from '../../frontend/src/pages/AccessControlPage';
import { AdminDepartmentsPage, AdminEmployeesPage } from '../../frontend/src/pages/AdminEmployeesDeptsPage';
import { AdminLoginPage } from '../../frontend/src/pages/AdminLoginPage';
import { AdminSettingsPage } from '../../frontend/src/pages/AdminSettingsPage';
import { AttendancePage } from '../../frontend/src/pages/AttendancePage';
import { ClientsSectionPage } from '../../frontend/src/pages/ClientsSectionPage';
import { DashboardPage } from '../../frontend/src/pages/DashboardPage';
import { EmployeeReportsPage } from '../../frontend/src/pages/EmployeeReportsPage';
import { PayrollPage } from '../../frontend/src/pages/PayrollPage';
import { ResetPasswordPage } from '../../frontend/src/pages/ResetPasswordPage';
import { StartProjectWizardPage } from '../../frontend/src/pages/StartProjectWizardPage';
import { TasksPage } from '../../frontend/src/pages/TasksPage';
import { TeamChatPage } from '../../frontend/src/pages/TeamChatPage';
import { CalendarPage } from '../../frontend/src/pages/WorkspaceViewsPage';
import { usePathname } from '../../frontend/src/router';

function AdminPortalContent() {
  const { adminUser, loading } = useAuth();
  const [pathname, navigate] = usePathname();
  const [taskModalOpen, setTaskModalOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (pathname === '/' || pathname === '' || pathname === '/admin' || pathname === '/admin/') {
      navigate(adminUser ? '/admin/dashboard' : '/admin/login', true);
      return;
    }
    if (pathname === '/admin/login' && adminUser) {
      navigate('/admin/dashboard', true);
      return;
    }
    if (pathname === '/admin/reset-password') {
      return;
    }
    if (pathname !== '/admin/login' && !adminUser) {
      navigate('/admin/login', true);
    }
  }, [loading, pathname, adminUser, navigate]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f6f8]">
        <div className="card-surface px-8 py-6 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#dce3e9] border-t-[#1b2936]" />
          <p className="mt-3 text-sm font-semibold text-[#334656]">Loading Admin Portal…</p>
        </div>
      </div>
    );
  }

  if (pathname === '/admin/reset-password') {
    return <ResetPasswordPage portal="admin" onGoLogin={() => navigate('/admin/login', true)} />;
  }

  if (!adminUser || pathname === '/admin/login') {
    return (
      <AdminLoginPage
        onSuccess={() => navigate('/admin/dashboard', true)}
        onGoUserLogin={() => {
          window.location.href = 'http://localhost:5173/user/login';
        }}
      />
    );
  }

  const mapPageToAdminRoute = (page: PageKey) => {
    switch (page) {
      case 'dashboard': navigate('/admin/dashboard'); break;
      case 'departments': navigate('/admin/departments'); break;
      case 'team': navigate('/admin/employees'); break;
      case 'clients': navigate('/admin/clients'); break;
      case 'workflow':
      case 'content_schedule':
      case 'shoots': navigate('/admin/tasks'); break;
      case 'start_project': navigate('/admin/projects/new'); break;
      case 'tasks': navigate('/admin/tasks'); break;
      default: navigate('/admin/settings'); break;
    }
  };

  const renderPage = () => {
    switch (pathname) {
      case '/admin/dashboard': return <DashboardPage onNavigate={mapPageToAdminRoute} />;
      case '/admin/departments': return <AdminDepartmentsPage />;
      case '/admin/employees': return <AdminEmployeesPage />;
      case '/admin/clients': return <ClientsSectionPage mode="active" />;
      case '/admin/projects':
        return <TasksPage showCreateModal={taskModalOpen} onCloseCreateModal={() => setTaskModalOpen(false)} />;
      case '/admin/projects/new': return <StartProjectWizardPage onNavigate={mapPageToAdminRoute} />;
      case '/admin/calendar': return <CalendarPage />;
      case '/admin/chat': return <TeamChatPage />;
      case '/admin/tasks':
        return <TasksPage showCreateModal={taskModalOpen} onCloseCreateModal={() => setTaskModalOpen(false)} />;
      case '/admin/attendance': return <AttendancePage mode="overview" />;
      case '/admin/payroll': return <PayrollPage mode="manage" />;
      case '/admin/reports': return <EmployeeReportsPage />;
      case '/admin/access': return <AccessControlPage />;
      case '/admin/settings': return <AdminSettingsPage />;
      default: return <DashboardPage onNavigate={mapPageToAdminRoute} />;
    }
  };

  return (
    <AdminLayout pathname={pathname} onNavigate={navigate} onAddTask={() => setTaskModalOpen(true)}>
      {renderPage()}
    </AdminLayout>
  );
}

export default function AdminApp() {
  return (
    <AuthProvider>
      <AdminPortalContent />
    </AuthProvider>
  );
}
