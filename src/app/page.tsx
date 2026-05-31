'use client';

import React, { useState } from 'react';
import '@/lib/i18n';
import { useAuthStore } from '@/stores/auth-store';
import LoginPage from '@/components/auth/LoginPage';
import MainLayout, { type PageId } from '@/components/layout/MainLayout';
import DashboardPage from '@/components/dashboard/DashboardPage';
import UsersPage from '@/components/users/UsersPage';
import GroupsPage from '@/components/groups/GroupsPage';
import ComputersPage from '@/components/computers/ComputersPage';
import ContactsPage from '@/components/contacts/ContactsPage';
import OUsPage from '@/components/ous/OUsPage';
import GPOPage from '@/components/gpo/GPOPage';
import DomainPage from '@/components/domain/DomainPage';
import ManagementPage from '@/components/management/ManagementPage';
import DNSPage from '@/components/dns/DNSPage';
import ShellTerminal from '@/components/shell/ShellTerminal';
import ShellProjectsPage from '@/components/shell/ShellProjectsPage';
import ETLBuilder from '@/components/etl/ETLBuilder';
import AuditPage from '@/components/audit/AuditPage';
import { RequirePermission } from '@/components/permissions/RequirePermission';

function useMounted() {
  const [mounted, setMounted] = useState(false);
  React.useEffect(() => {
    const savedTheme = localStorage.getItem('samba-theme');
    if (savedTheme === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
    setMounted(true);
  }, []);
  return mounted;
}

export default function Home() {
  const { isAuthenticated } = useAuthStore();
  const [currentPage, setCurrentPage] = useState<PageId>('dashboard');
  const mounted = useMounted();

  if (!mounted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-950">
        <div className="animate-pulse text-gray-600">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginPage />;
  }

  const renderPage = () => {
    switch (currentPage) {
      case 'dashboard':
        return <DashboardPage />;
      case 'users':
        return <UsersPage />;
      case 'groups':
        return <GroupsPage />;
      case 'computers':
        return <ComputersPage />;
      case 'contacts':
        return <ContactsPage />;
      case 'ou':
        return <OUsPage />;
      case 'dns':
        return <DNSPage />;
      case 'gpo':
        return <GPOPage />;
      case 'domain':
        return <DomainPage />;
      case 'shell':
        return <ShellTerminal />;
      case 'shell-projects':
        return <ShellProjectsPage />;
      case 'tasks':
        return <ETLBuilder />;
      case 'audit':
        return <AuditPage />;
      case 'management':
        return <ManagementPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <MainLayout currentPage={currentPage} onNavigate={setCurrentPage}>
      <div key={currentPage}>{renderPage()}</div>
    </MainLayout>
  );
}
