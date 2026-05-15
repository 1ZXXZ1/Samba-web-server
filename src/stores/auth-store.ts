import { create } from 'zustand';
import type { User } from '@/types';

interface AuthStore {
  isAuthenticated: boolean;
  user: User | null;
  authMethod: 'jwt' | 'apikey' | null;
  accessToken: string | null;
  refreshToken: string | null;
  apiKey: string | null;

  setJWTAuth: (user: User, accessToken: string, refreshToken: string) => void;
  setApiKeyAuth: (apiKey: string, user?: User) => void;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
  isAdmin: () => boolean;
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  isAuthenticated: typeof window !== 'undefined' ? !!localStorage.getItem('samba-auth-method') : false,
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
      user: user || null,
      authMethod: 'apikey',
      apiKey,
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
