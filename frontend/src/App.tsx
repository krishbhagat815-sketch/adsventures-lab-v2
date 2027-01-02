import React, { useEffect, useState } from 'react';
import { AdminLayout } from './components/AdminLayout';
import type { PageKey } from './components/Layout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AccessControlPage } from './pages/AccessControlPage';
import { AdminDepartmentTasksPage } from './pages/AdminDepartmentTasksPage';
import { AdminProductionProgressPage } from './pages/AdminProductionProgressPage';
import { AdminDepartmentsPage, AdminEmployeesPage } from './pages/AdminEmployeesDeptsPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { AttendancePage } from './pages/AttendancePage';
import { ClientsSectionPage } from './pages/ClientsSectionPage';
import { DashboardPage } from './pages/DashboardPage';
import { DynamicDepartmentDashboard } from './pages/DynamicDepartmentDashboard';
import { EmployeeReportsPage } from './pages/EmployeeReportsPage';
import { PayrollPage } from './pages/PayrollPage';
import { HrApprovalsPage } from './pages/PersonalHrSection';
import { ProjectsPage } from './pages/ProjectsPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { StartProjectWizardPage } from './pages/StartProjectWizardPage';
import { TasksPage } from './pages/TasksPage';
import { TeamChatPage } from './pages/TeamChatPage';
import { UserLoginPage } from './pages/UserLoginPage';
import { CalendarPage } from './pages/WorkspaceViewsPage';
import { usePathname } from './router';

function AppContent() {
  const { adminUser, portalUser, userRedirectPath, loading } = useAuth();
  const [pathname, navigate] = usePathname();
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [selectedProjectIdForTask, setSelectedProjectIdForTask] = useState<string | null>(null);

  // Strict route guards + automatic department-based login redirection
  useEffect(() => {
    if (loading) return;

    if (pathname === '/' || pathname === '') {
      navigate('/user/login', true);
      return;
    }

    if (pathname.startsWith('/admin')) {
      if (pathname === '/admin/reset-password') return;
      if (pathname === '/admin/login') {
        if (adminUser) navigate('/admin/dashboard', true);
      } else if (!adminUser) {
        navigate('/admin/login', true);
      }
      return;
    }

    if (pathname.startsWith('/user')) {
      if (pathname === '/user/reset-password') return;
      if (pathname === '/user/login') {
        if (portalUser) navigate(userRedirectPath, true);
      } else if (!portalUser) {
        navigate('/user/login', true);
      } else if (pathname === '/user/dashboard') {
        // Always auto-route generic /user/dashboard to trusted DB department dashboard
        navigate(userRedirectPath, true);
      }
      return;
    }

    navigate('/user/login', true);
  }, [loading, pathname, adminUser, portalUser, userRedirectPath, navigate]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f6f8]">
        <div className="card-surface px-8 py-6 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-[#dce3e9] border-t-[#4e6c87]" />
          <p className="mt-3 text-sm font-semibold text-[#334656]">Verifying department &amp; portal access…</p>
        </div>
      </div>
    );
  }

  // ==================== ADMIN PORTAL ====================
  if (pathname === '/admin/reset-password') {
    return <ResetPasswordPage portal="admin" onGoLogin={() => navigate('/admin/login', true)} />;
  }
  if (pathname === '/user/reset-password') {
    return <ResetPasswordPage portal="user" onGoLogin={() => navigate('/user/login', true)} />;
  }
  if (pathname === '/admin/login') {
    return (
      <AdminLoginPage
        onSuccess={() => navigate('/admin/dashboard', true)}
        onGoUserLogin={() => navigate('/user/login')}
      />
    );
  }

  if (pathname.startsWith('/admin')) {
    if (!adminUser) {
      return (
        <AdminLoginPage
          onSuccess={() => navigate('/admin/dashboard', true)}
          onGoUserLogin={() => navigate('/user/login')}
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

    const renderAdminPage = () => {
      switch (pathname) {
        case '/admin/dashboard': return <DashboardPage onNavigate={mapPageToAdminRoute} />;
        case '/admin/departments': return <AdminDepartmentsPage />;
        case '/admin/employees': return <AdminEmployeesPage />;
        case '/admin/clients': return <ClientsSectionPage mode="active" />;
        case '/admin/projects':
          return (
            <ProjectsPage
              onAssignTaskForProject={(projId) => {
                setSelectedProjectIdForTask(projId);
                navigate('/admin/projects/new');
              }}
            />
          );
        case '/admin/projects/new':
          return (
            <StartProjectWizardPage
              initialProjectId={selectedProjectIdForTask}
              onNavigate={mapPageToAdminRoute}
            />
          );
        case '/admin/projects/department-tasks':
          return <AdminDepartmentTasksPage onAssignNewTask={() => navigate('/admin/projects/new')} />;
        case '/admin/projects/production-progress':
          return <AdminProductionProgressPage onAssignNewTask={() => navigate('/admin/projects/new')} />;
        case '/admin/calendar': return <CalendarPage />;
        case '/admin/chat': return <TeamChatPage />;
        case '/admin/tasks':
          return <TasksPage showCreateModal={taskModalOpen} onCloseCreateModal={() => setTaskModalOpen(false)} />;
        case '/admin/attendance': return <AttendancePage mode="overview" />;
        case '/admin/approvals': return <HrApprovalsPage />;
        case '/admin/payroll': return <PayrollPage mode="manage" />;
        case '/admin/reports': return <EmployeeReportsPage />;
        case '/admin/access': return <AccessControlPage />;
        case '/admin/settings': return <AdminSettingsPage />;
        default: return <DashboardPage onNavigate={mapPageToAdminRoute} />;
      }
    };

    return (
      <AdminLayout pathname={pathname} onNavigate={navigate} onAddTask={() => setTaskModalOpen(true)}>
        {renderAdminPage()}
      </AdminLayout>
    );
  }

  // ==================== USER PORTAL (DYNAMIC DEPT ROUTING) ====================
  if (pathname === '/user/login') {
    return (
      <UserLoginPage
        onSuccess={(redirectPath) => navigate(redirectPath, true)}
        onGoAdminLogin={() => navigate('/admin/login')}
      />
    );
  }

  if (!portalUser) {
    return (
      <UserLoginPage
        onSuccess={(redirectPath) => navigate(redirectPath, true)}
        onGoAdminLogin={() => navigate('/admin/login')}
      />
    );
  }

  const deptMatch = pathname.match(/^\/user\/dept\/([^/]+)/);
  const targetSlug = deptMatch ? deptMatch[1] : portalUser.departmentSlug || 'project_management';

  return <DynamicDepartmentDashboard slug={targetSlug} onNavigate={(p) => navigate(p)} />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
