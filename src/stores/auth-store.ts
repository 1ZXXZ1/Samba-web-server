import { create } from 'zustand';
import type { User } from '@/types';

interface AuthStore {
  isAuthenticated: boolean;
  isLocalMode: boolean;
  user: User | null;
  authMethod: 'jwt' | 'apikey' | 'local' | null;
  accessToken: string | null;
  refreshToken: string | null;
  apiKey: string | null;

  setJWTAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setApiKeyAuth: (apiKey: string, user?: User) => void;
  setLocalAuth: () => void;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
  isAdmin: () => boolean;
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  isAuthenticated: typeof window !== 'undefined' ? !!localStorage.getItem('samba-auth-method') : false,
  isLocalMode: typeof window !== 'undefined' ? localStorage.getItem('samba-auth-method') === 'local' : false,
  user: typeof window !== 'undefined' ? (() => {
    try {
      const u = localStorage.getItem('samba-user');
      return u ? JSON.parse(u) : null;
    } catch { return null; }
  })() : null,
  authMethod: typeof window !== 'undefined'
    ? (localStorage.getItem('samba-auth-method') as 'jwt' | 'apikey' | null)
    : null,
  accessToken: typeof window !== 'undefined' ? localStorage.getItem('samba-access-token') : null,
  refreshToken: typeof window !== 'undefined' ? localStorage.getItem('samba-refresh-token') : null,
  apiKey: typeof window !== 'undefined' ? localStorage.getItem('samba-api-key') : null,

  setJWTAuth: (user, accessToken, refreshToken) => {
    localStorage.setItem('samba-auth-method', 'jwt');
    localStorage.setItem('samba-access-token', accessToken);
    localStorage.setItem('samba-refresh-token', refreshToken);
    localStorage.setItem('samba-user', JSON.stringify(user));
    set({
      isAuthenticated: true,
      user,
      authMethod: 'jwt',
      accessToken,
      refreshToken,
    });
  },

  setApiKeyAuth: (apiKey, user) => {
    localStorage.setItem('samba-auth-method', 'apikey');
    localStorage.setItem('samba-api-key', apiKey);
    if (user) {
      localStorage.setItem('samba-user', JSON.stringify(user));
    }
    set({
      isAuthenticated: true,
      isLocalMode: false,
      user: user || null,
      authMethod: 'apikey',
      apiKey,
    });
  },

  setLocalAuth: () => {
    const localUser: User = {
      username: 'admin',
      role: 'admin',
      permissions: [
        'user.list', 'user.create', 'user.edit', 'user.delete',
        'group.list', 'group.create', 'group.edit', 'group.delete',
        'computer.list', 'computer.create', 'computer.edit', 'computer.delete',
        'contact.list', 'contact.create', 'contact.edit', 'contact.delete',
        'ou.list', 'ou.create', 'ou.edit', 'ou.delete',
        'dns.zonelist', 'dns.zonecreate', 'dns.zoneedit', 'dns.zonedelete',
        'gpo.list', 'gpo.create', 'gpo.edit', 'gpo.delete',
        'domain.info', 'domain.edit',
        'shell.execute',
        'batch.execute',
        'mgmt.audit.view', 'mgmt.users.list', 'mgmt.users.create', 'mgmt.users.edit', 'mgmt.users.delete',
      ],
    };
    localStorage.setItem('samba-auth-method', 'local');
    localStorage.setItem('samba-user', JSON.stringify(localUser));
    set({
      isAuthenticated: true,
      isLocalMode: true,
      user: localUser,
      authMethod: 'local',
      accessToken: null,
      refreshToken: null,
      apiKey: null,
    });
  },

  logout: () => {
    localStorage.removeItem('samba-auth-method');
    localStorage.removeItem('samba-access-token');
    localStorage.removeItem('samba-refresh-token');
    localStorage.removeItem('samba-api-key');
    localStorage.removeItem('samba-user');
    set({
      isAuthenticated: false,
      isLocalMode: false,
      user: null,
      authMethod: null,
      accessToken: null,
      refreshToken: null,
      apiKey: null,
    });
  },

  hasPermission: (permission: string) => {
    const { user } = get();
    if (!user) return false;
    if (user.role === 'admin') return true;
    return user.permissions?.includes(permission) ?? false;
  },

  isAdmin: () => {
    const { user } = get();
    return user?.role === 'admin';
  },
}));
