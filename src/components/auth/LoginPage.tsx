'use client';

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/auth-store';
import api from '@/lib/api';
import { Shield, Key, Loader2, Server } from 'lucide-react';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import { safeToastMessage } from '@/lib/parsers';

export default function LoginPage() {
  const { t } = useTranslation();
  const { setJWTAuth, setApiKeyAuth } = useAuthStore();
  const [activeTab, setActiveTab] = useState('password');
  const [isLoading, setIsLoading] = useState(false);
  const [apiUrl, setApiUrl] = useState(
    typeof window !== 'undefined' ? (localStorage.getItem('samba-api-url') || 'http://127.0.0.1:8099/api/v1') : ''
  );

  // Password login form
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // API Key login form
  const [apiKey, setApiKey] = useState('');

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) return;
    setIsLoading(true);

    try {
      const response = await api.post('/auth/login', { username, password });
      const { access_token, refresh_token } = response.data;

      // Get real permissions via /auth/check
      let role = response.data.role || 'viewer';
      let permissions = response.data.permissions || [];

      if (!permissions.length) {
        try {
          const checkResponse = await api.post('/auth/check', { username, password });
          role = checkResponse.data.role || role;
          permissions = checkResponse.data.permissions || permissions;
        } catch {
          // Fallback: try /auth/me with the JWT token
          try {
            const meResponse = await api.get('/auth/me');
            role = meResponse.data.role || role;
            permissions = meResponse.data.permissions || permissions;
          } catch {
            // Use whatever we got from login
          }
        }
      }

      const user = { username, role, permissions };
      setJWTAuth(user, access_token, refresh_token);
      toast.success(`${t('common.success')}! Role: ${role}`);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { message?: string } }; message?: string };
      toast.error(safeToastMessage(error.response?.data?.message || error?.message, t('auth.invalidCredentials')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleApiKeyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey) return;
    setIsLoading(true);

    try {
      // Use /auth/check with X-API-Key header to get real role & permissions
      const response = await api.post('/auth/check', {}, {
        headers: { 'X-API-Key': apiKey },
      });

      const { username, role, permissions } = response.data;
      const user = {
        username: username || 'api-user',
        role: role || 'viewer',
        permissions: permissions || [],
      };

      setApiKeyAuth(apiKey, user);
      toast.success(`${t('common.success')}! Role: ${user.role}`);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { message?: string } }; message?: string };
      localStorage.removeItem('samba-api-key');
      localStorage.removeItem('samba-auth-method');
      toast.error(safeToastMessage(error.response?.data?.message || error?.message, t('auth.invalidCredentials')));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-950 via-gray-900 to-gray-950 p-4">
      {/* Subtle animated background */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 w-80 h-80 bg-emerald-500/5 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-80 h-80 bg-blue-500/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        {/* Logo and Title */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center mb-4">
            <Image src="/logo.svg" alt="Samba AD Panel" width={56} height={56} className="rounded-2xl" />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Samba AD Panel</h1>
          <p className="text-sm text-gray-400 mt-1">Управление Active Directory</p>
        </div>

        {/* Login Card */}
        <div className="bg-gray-900/80 backdrop-blur-xl border border-gray-800 rounded-2xl p-6 shadow-2xl">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2 bg-gray-800/50 mb-6">
              <TabsTrigger value="password" className="data-[state=active]:bg-emerald-600 data-[state=active]:text-white">
                <Shield className="w-4 h-4 mr-2" />
                {t('auth.loginByPassword')}
              </TabsTrigger>
              <TabsTrigger value="apikey" className="data-[state=active]:bg-emerald-600 data-[state=active]:text-white">
                <Key className="w-4 h-4 mr-2" />
                {t('auth.loginByApiKey')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="password">
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-gray-300">{t('auth.username')}</Label>
                  <Input
                    id="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    className="bg-gray-800/50 border-gray-700 text-white placeholder:text-gray-500 focus:border-emerald-500"
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password" className="text-gray-300">{t('auth.password')}</Label>
                  <Input
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="bg-gray-800/50 border-gray-700 text-white placeholder:text-gray-500 focus:border-emerald-500"
                    autoComplete="current-password"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={isLoading || !username || !password}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  {t('auth.enter')}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="apikey">
              <form onSubmit={handleApiKeyLogin} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="apikey" className="text-gray-300">{t('auth.apiKey')}</Label>
                  <Input
                    id="apikey"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-xxxxxxxxxxxx"
                    className="bg-gray-800/50 border-gray-700 text-white placeholder:text-gray-500 focus:border-emerald-500 font-mono"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={isLoading || !apiKey}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  {t('auth.enter')}
                </Button>
              </form>
            </TabsContent>

          </Tabs>

          {/* API URL config */}
          <div className="mt-6 pt-4 border-t border-gray-800">
            <div className="space-y-2">
              <Label className="text-xs text-gray-500 flex items-center gap-1">
                <Server className="w-3 h-3" />
                API Server URL (optional)
              </Label>
              <Input
                value={apiUrl}
                onChange={(e) => {
                  setApiUrl(e.target.value);
                  localStorage.setItem('samba-api-url', e.target.value || '/api/v1');
                }}
                placeholder="http://127.0.0.1:8099/api/v1"
                className="bg-gray-800/50 border-gray-700 text-white placeholder:text-gray-500 text-xs font-mono"
              />
            </div>
          </div>
        </div>

       
      </div>
    </div>
  );
}
