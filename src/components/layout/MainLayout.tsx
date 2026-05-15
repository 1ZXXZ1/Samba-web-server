'use client';

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/auth-store';
import {
  Users, Shield, Globe, Terminal, Play, ScrollText,
  Sun, Moon, LogOut, ChevronDown, Monitor, FolderTree,
  Server, Settings, Lock, LayoutDashboard, Building2,
  Cpu, Phone, Share2, KeyRound, FileText, Database, FolderSync
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from '@/components/ui/tooltip';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import AIAssistant from '@/components/etl/AIAssistant';

export type PageId = 'dashboard' | 'users' | 'groups' | 'computers' | 'contacts' | 'ou' |
  'dns' | 'gpo' | 'domain' | 'shell' | 'shell-projects' | 'tasks' | 'audit' | 'management';

interface NavItem {
  id: PageId;
  labelKey: string;
  icon: React.ElementType;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: LayoutDashboard },
  { id: 'users', labelKey: 'nav.users', icon: Users, permission: 'user.list' },
  { id: 'groups', labelKey: 'nav.groups', icon: Shield, permission: 'group.list' },
  { id: 'computers', labelKey: 'nav.computers', icon: Monitor, permission: 'computer.list' },
  { id: 'contacts', labelKey: 'nav.contacts', icon: Phone, permission: 'contact.list' },
  { id: 'ou', labelKey: 'nav.ou', icon: FolderTree, permission: 'ou.list' },
  { id: 'dns', labelKey: 'nav.dns', icon: Globe, permission: 'dns.zonelist' },
  { id: 'gpo', labelKey: 'nav.gpo', icon: FileText, permission: 'gpo.list' },
  { id: 'domain', labelKey: 'nav.domain', icon: Server, permission: 'domain.info' },
  { id: 'shell', labelKey: 'nav.shell', icon: Terminal, permission: 'shell.execute' },
  { id: 'shell-projects', labelKey: 'nav.shellProjects', icon: FolderSync, permission: 'shell.execute' },
  { id: 'tasks', labelKey: 'nav.tasks', icon: Play, permission: 'batch.execute' },
  { id: 'audit', labelKey: 'nav.audit', icon: ScrollText, permission: 'mgmt.audit.view' },
  { id: 'management', labelKey: 'nav.management', icon: Settings, permission: 'mgmt.users.list' },
];

interface MainLayoutProps {
  currentPage: PageId;
  onNavigate: (page: PageId) => void;
  children: React.ReactNode;
}

export default function MainLayout({ currentPage, onNavigate, children }: MainLayoutProps) {
  const { t, i18n } = useTranslation();
  const { user, logout, hasPermission } = useAuthStore();
  const [theme, setTheme] = useState<'light' | 'dark'>(
    typeof window !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'dark'
  );
  const [collapsed, setCollapsed] = useState(false);

  const toggleTheme = () => {
    const newTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(newTheme);
    document.documentElement.classList.toggle('dark', newTheme === 'dark');
    localStorage.setItem('samba-theme', newTheme);
  };

  const toggleLanguage = () => {
    const newLang = i18n.language === 'ru' ? 'en' : 'ru';
    i18n.changeLanguage(newLang);
    localStorage.setItem('samba-lang', newLang);
  };

  const roleColor = user?.role === 'admin' ? 'bg-red-500' : user?.role === 'operator' ? 'bg-blue-500' : 'bg-gray-500';

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-screen overflow-hidden bg-background">
        {/* Sidebar */}
        <aside className={`${collapsed ? 'w-16' : 'w-56'} flex-shrink-0 bg-gray-950 border-r border-gray-800 flex flex-col transition-all duration-200`}>
          {/* Sidebar header */}
          <div className={`h-14 flex items-center ${collapsed ? 'justify-center' : 'px-4'} border-b border-gray-800`}>
            {!collapsed && (
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center">
                  <Database className="w-4 h-4 text-white" />
                </div>
                <span className="font-bold text-white text-sm">Samba AD</span>
              </div>
            )}
            {collapsed && (
              <div className="w-8 h-8 rounded-lg bg-emerald-600 flex items-center justify-center">
                <Database className="w-4 h-4 text-white" />
              </div>
            )}
          </div>

          {/* Navigation */}
          <ScrollArea className="flex-1 py-2">
            <nav className="space-y-0.5 px-2">
              {NAV_ITEMS.map((item) => {
                const permitted = !item.permission || hasPermission(item.permission);
                const isActive = currentPage === item.id;
                const Icon = item.icon;

                return (
                  <Tooltip key={item.id}>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => onNavigate(item.id)}
                        className={`
                          w-full flex items-center gap-3 rounded-lg text-sm transition-all duration-150
                          ${collapsed ? 'justify-center px-2 py-2.5' : 'px-3 py-2'}
                          ${isActive
                            ? 'bg-emerald-600/20 text-emerald-400'
                            : 'text-gray-400 hover:bg-gray-800 hover:text-gray-200'
                          }
                          ${!permitted ? 'opacity-50' : ''}
                        `}
                      >
                        <Icon className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-emerald-400' : ''}`} />
                        {!collapsed && (
                          <span className="truncate">{t(item.labelKey)}</span>
                        )}
                        {!collapsed && !permitted && (
                          <Lock className="w-3 h-3 ml-auto text-gray-600" />
                        )}
                      </button>
                    </TooltipTrigger>
                    {collapsed && (
                      <TooltipContent side="right" className="text-xs">
                        {t(item.labelKey)}
                      </TooltipContent>
                    )}
                  </Tooltip>
                );
              })}
            </nav>
          </ScrollArea>

          {/* Collapse button */}
          <div className="p-2 border-t border-gray-800">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                const newCollapsed = !collapsed;
                setCollapsed(newCollapsed);
                if (newCollapsed && currentPage !== 'tasks') {
                  onNavigate('tasks');
                }
              }}
              className="w-full text-gray-500 hover:text-gray-300"
            >
              {collapsed ? '→' : '←'}
            </Button>
          </div>
        </aside>

        {/* Main content area */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Header */}
          <header className="h-14 flex items-center justify-between px-4 border-b border-border bg-background/80 backdrop-blur-sm flex-shrink-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold">
                {t(NAV_ITEMS.find(n => n.id === currentPage)?.labelKey || 'nav.dashboard')}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {/* Language toggle */}
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleLanguage}
                className="text-xs font-bold text-muted-foreground hover:text-foreground px-2"
              >
                {i18n.language === 'ru' ? 'RU' : 'EN'}
              </Button>

              {/* Theme toggle */}
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleTheme}
                className="text-muted-foreground hover:text-foreground"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </Button>

              {/* User menu */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="flex items-center gap-2 px-2">
                    <Avatar className="w-7 h-7">
                      <AvatarFallback className="bg-gray-800 text-xs">
                        {user?.username?.charAt(0)?.toUpperCase() || 'U'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="hidden sm:flex flex-col items-start">
                      <span className="text-xs font-medium">{user?.username || 'User'}</span>
                      <Badge variant="outline" className={`text-[10px] px-1 py-0 ${roleColor} text-white border-0`}>
                        {user?.role || 'viewer'}
                      </Badge>
                    </div>
                    <ChevronDown className="w-3 h-3 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <div className="px-2 py-1.5">
                    <p className="text-sm font-medium">{user?.username}</p>
                    <p className="text-xs text-muted-foreground">{t('profile.role')}: {user?.role}</p>
                    <p className="text-xs text-muted-foreground">{user?.permissions?.length || 0} {t('profile.permissions')}</p>
                  </div>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={logout} className="text-red-400 cursor-pointer">
                    <LogOut className="w-4 h-4 mr-2" />
                    {t('profile.logout')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* Page content */}
          <main className="flex-1 overflow-auto p-4 md:p-6">
            {children}
          </main>
        </div>
        {/* Global AI Assistant — available on every page */}
        <AIAssistant />
      </div>
    </TooltipProvider>
  );
}
