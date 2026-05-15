'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RequirePermission } from '@/components/permissions/RequirePermission';
import api from '@/lib/api';
import { parseGpoList, extractOutputText, safeToastMessage } from '@/lib/parsers';
import AttributeViewer from '@/components/shared/AttributeViewer';
import ColumnCustomizer, { useColumnConfig, type ColumnDef } from '@/components/shared/ColumnCustomizer';
import { ResizeHandle } from '@/components/shared/ResizableTable';
import { FileText, Trash2, Eye, Search, RefreshCw, Plus, Loader2, PenLine, Link2, Unlink, Archive, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { toast } from 'sonner';

interface GpoEntry {
  gpo_id: string;
  displayname: string;
  dn?: string;
  cn?: string;
  displayName?: string;
  gPCFileSysPath?: string;
  versionNumber?: string | number;
  flags?: string | number;
  objectClass?: string | string[];
  status?: string;
  distinguishedName?: string;
  [key: string]: unknown;
}

export default function GPOPage() {
  const { t } = useTranslation();
  const [gpos, setGpos] = useState<GpoEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGpo, setSelectedGpo] = useState<string | null>(null);
  const [gpoDetails, setGpoDetails] = useState<GpoEntry | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newGpoName, setNewGpoName] = useState('');

  // Edit GPO dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editGpoId, setEditGpoId] = useState('');
  const [editGpoName, setEditGpoName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editContainerDn, setEditContainerDn] = useState('');
  const [editTargetDir, setEditTargetDir] = useState('');
  const [editBlockInheritance, setEditBlockInheritance] = useState(false);

  const defaultColumns: ColumnDef[] = [
    { key: '#', label: '#', visible: true, removable: false },
    { key: 'displayName', label: t('gpo.displayName'), visible: true },
    { key: 'cn', label: t('gpo.gpoId'), visible: true },
    { key: 'versionNumber', label: t('gpo.version'), visible: true },
    { key: 'status', label: t('common.status'), visible: true },
    { key: 'actions', label: t('common.actions'), visible: true, removable: false },
  ];
  const { columns: colConfig, setColumns: setColConfig, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth } = useColumnConfig('gpo', defaultColumns);

  const gpoDataKeys = useMemo(() => {
    const keySet = new Set<string>();
    gpos.forEach(g => Object.keys(g).forEach(k => keySet.add(k)));
    return [...keySet].sort();
  }, [gpos]);

  /**
   * Normalize a raw GPO object (from any API format) into a GpoEntry.
   * Ensures gpo_id and displayname are always populated.
   */
  const normalizeGpoEntry = (gpo: Record<string, unknown>): GpoEntry => {
    const cn = typeof gpo.cn === 'string' ? gpo.cn : '';
    const displayName = typeof gpo.displayName === 'string' ? gpo.displayName : '';
    const gpoId = cn || (typeof gpo.gpo_id === 'string' ? gpo.gpo_id : '') || (typeof gpo.GPO === 'string' ? gpo.GPO : '');
    const displayname = displayName || (typeof gpo.displayname === 'string' ? gpo.displayname : '') || (typeof gpo['display name'] === 'string' ? gpo['display name'] : '') || cn || gpoId;

    return {
      gpo_id: gpoId,
      displayname,
      ...gpo,
      // Ensure our normalized fields take precedence if the raw data was missing them
      ...(cn ? { cn } : {}),
      ...(displayName ? { displayName } : {}),
    };
  };

  const loadGpos = useCallback(async () => {
    setLoading(true);
    try {
      let gpoList: GpoEntry[] = [];

      // Strategy 1: Try /gpo/listall first (dedicated endpoint)
      try {
        const response = await api.get('/gpo/listall');
        const data = response.data;
        gpoList = parseGpoResponse(data);
      } catch {
        // fallback to next strategy
      }

      // Strategy 2: Try /gpo/ endpoint
      if (gpoList.length === 0) {
        try {
          const response = await api.get('/gpo/');
          const data = response.data;
          gpoList = parseGpoResponse(data);
        } catch {
          // fallback to next strategy
        }
      }

      // Strategy 3: Try /dashboard/full as fallback (returns pre-fetched LDAP objects)
      if (gpoList.length === 0) {
        try {
          const response = await api.get('/dashboard/full');
          const data = response.data;
          if (data?.gpos && Array.isArray(data.gpos)) {
            gpoList = data.gpos.map((gpo: Record<string, unknown>) => normalizeGpoEntry(gpo));
          }
        } catch {
          // fallback
        }
      }

      setGpos(gpoList);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedLoad')));
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Parse GPO data from various API response formats into GpoEntry[].
   * Handles all known response shapes from the Samba AD API.
   */
  const parseGpoResponse = (data: unknown): GpoEntry[] => {
    if (!data) return [];

    const d = data as Record<string, unknown>;

    // Handle {status: "ok", gpos: [...full LDAP objects...]}
    if (d.gpos && Array.isArray(d.gpos)) {
      return d.gpos.map((gpo: Record<string, unknown>) => normalizeGpoEntry(gpo));
    }

    // Handle array directly
    if (Array.isArray(d)) {
      return d.map((gpo: unknown) => {
        if (typeof gpo === 'string') {
          return { gpo_id: gpo, displayname: gpo };
        }
        if (typeof gpo === 'object' && gpo !== null) {
          return normalizeGpoEntry(gpo as Record<string, unknown>);
        }
        return { gpo_id: String(gpo), displayname: String(gpo) };
      });
    }

    // Try extracting samba-tool text output from various wrappers
    const outputText = extractOutputText(data);
    if (outputText) {
      const parsed = parseGpoList(outputText);
      if (parsed.length > 0) {
        return parsed.map(gpo => ({
          gpo_id: gpo.gpoId,
          displayname: gpo.displayname,
          dn: gpo.dn,
          gPCFileSysPath: gpo.path,
          versionNumber: gpo.version,
          flags: gpo.flags,
        }));
      }
    }

    // Handle data.data format
    if (d.data) {
      if (typeof d.data === 'object' && !Array.isArray(d.data)) {
        const inner = d.data as Record<string, unknown>;
        // Check if data.data has output (samba-tool text)
        if (typeof inner.output === 'string') {
          const parsed = parseGpoList(inner.output);
          if (parsed.length > 0) {
            return parsed.map(gpo => ({
              gpo_id: gpo.gpoId,
              displayname: gpo.displayname,
              dn: gpo.dn,
              gPCFileSysPath: gpo.path,
              versionNumber: gpo.version,
              flags: gpo.flags,
            }));
          }
        }
        // Check if data.data.gpos is an array (nested {data:{gpos:[...]}})
        if (inner.gpos && Array.isArray(inner.gpos)) {
          return inner.gpos.map((gpo: Record<string, unknown>) => normalizeGpoEntry(gpo));
        }
        // Check if data.data.items is an array
        if (inner.items && Array.isArray(inner.items)) {
          return inner.items.map((gpo: Record<string, unknown>) => normalizeGpoEntry(gpo));
        }
        // Object with GUID keys — skip known non-GPO keys
        const skipKeys = new Set(['output', 'status', 'message', 'gpos', 'items', 'data', 'count', 'total', 'error']);
        const entries: GpoEntry[] = [];
        for (const [guid, gpoData] of Object.entries(inner)) {
          if (skipKeys.has(guid)) continue;
          if (typeof gpoData === 'object' && gpoData !== null) {
            entries.push(normalizeGpoEntry({ ...gpoData as Record<string, unknown>, cn: guid }));
          } else {
            entries.push({ gpo_id: guid, displayname: String(gpoData) });
          }
        }
        return entries;
      } else if (Array.isArray(d.data)) {
        return parseGpoResponse(d.data);
      }
    }

    // Handle data.items
    if (d.items && Array.isArray(d.items)) {
      return parseGpoResponse(d.items);
    }

    // Handle data.result
    if (d.result) {
      if (Array.isArray(d.result)) {
        return parseGpoResponse(d.result);
      } else if (typeof d.result === 'object') {
        const result = d.result as Record<string, unknown>;
        // Try output text first
        if (typeof result.output === 'string') {
          const parsed = parseGpoList(result.output);
          if (parsed.length > 0) {
            return parsed.map(gpo => ({
              gpo_id: gpo.gpoId,
              displayname: gpo.displayname,
              dn: gpo.dn,
              gPCFileSysPath: gpo.path,
              versionNumber: gpo.version,
              flags: gpo.flags,
            }));
          }
        }
        // Check if result.gpos is an array
        if (result.gpos && Array.isArray(result.gpos)) {
          return result.gpos.map((gpo: Record<string, unknown>) => normalizeGpoEntry(gpo));
        }
        // Result could be an object with GUID keys — skip known non-GPO keys
        const skipKeys = new Set(['output', 'status', 'message', 'gpos', 'items', 'data', 'count', 'total', 'error']);
        const entries: GpoEntry[] = [];
        for (const [guid, gpoData] of Object.entries(result)) {
          if (skipKeys.has(guid)) continue;
          if (typeof gpoData === 'object' && gpoData !== null) {
            entries.push(normalizeGpoEntry({ ...gpoData as Record<string, unknown>, cn: guid }));
          } else {
            entries.push({ gpo_id: guid, displayname: String(gpoData) });
          }
        }
        return entries;
      }
    }

    return [];
  };

  useEffect(() => { loadGpos(); }, [loadGpos]);

  const showGpo = useCallback(async (gpoId: string) => {
    setSelectedGpo(gpoId);
    setDetailsDialogOpen(true);
    setDetailsLoading(true);
    setGpoDetails(null);

    // First try to find from already-loaded data by gpo_id, cn, or displayName
    const found = gpos.find(g => g.gpo_id === gpoId || g.cn === gpoId || g.displayName === gpoId);

    // Try to fetch full details from API
    try {
      const response = await api.get(`/gpo/${encodeURIComponent(gpoId)}`);
      const data = response.data;
      const outputText = extractOutputText(data);

      if (outputText) {
        // Parse samba-tool text output into a GpoEntry with all attributes
        const parsed = parseGpoList(outputText);
        if (parsed.length > 0) {
          const p = parsed[0];
          setGpoDetails({
            ...found,
            gpo_id: p.gpoId || gpoId,
            displayname: p.displayname || found?.displayname || '',
            dn: p.dn || found?.dn,
            gPCFileSysPath: p.path || found?.gPCFileSysPath,
            versionNumber: p.version !== undefined ? p.version : found?.versionNumber,
            flags: p.flags || found?.flags,
          } as GpoEntry);
          setDetailsLoading(false);
          return;
        }
      }

      // Try to unwrap structured data
      const unwrapped = data?.data ?? data?.result ?? data;
      if (typeof unwrapped === 'object' && unwrapped !== null && !Array.isArray(unwrapped)) {
        const merged = { ...found, ...unwrapped as Record<string, unknown> } as GpoEntry;
        // Ensure gpo_id and displayname are populated
        if (!merged.gpo_id) merged.gpo_id = gpoId;
        if (!merged.displayname) merged.displayname = merged.displayName || merged.cn || gpoId;
        setGpoDetails(merged);
        setDetailsLoading(false);
        return;
      }
    } catch {
      // API fetch failed — use local data
    }

    // Fallback to local data
    setGpoDetails(found || null);
    setDetailsLoading(false);
  }, [gpos]);

  const createGpo = useCallback(async () => {
    try {
      await api.post('/gpo/', { displayname: newGpoName });
      toast.success(`${t('gpo.gpoCreated')}: ${newGpoName}`);
      setCreateDialogOpen(false);
      setNewGpoName('');
      loadGpos();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedCreate')));
    }
  }, [newGpoName, loadGpos]);

  const deleteGpo = useCallback(async (gpoId: string) => {
    if (!confirm(`${t('gpo.confirmDelete')}: ${gpoId}?`)) return;
    try {
      const response = await api.delete(`/gpo/${encodeURIComponent(gpoId)}`);
      const data = response.data;
      if (data?.task_id) {
        toast.success(`${t('gpo.gpoDeleted')} (task: ${data.task_id})`);
      } else {
        toast.success(`${t('gpo.gpoDeleted')}: ${gpoId}`);
      }
      loadGpos();
      if (selectedGpo === gpoId) setSelectedGpo(null);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedDelete')));
    }
  }, [loadGpos, selectedGpo]);

  // Open edit dialog for a GPO
  const openEditDialog = useCallback((gpoId: string, gpoDisplayName: string) => {
    setEditGpoId(gpoId);
    setEditGpoName(gpoDisplayName);
    setEditContainerDn('');
    setEditTargetDir('');
    setEditBlockInheritance(false);
    setEditDialogOpen(true);
  }, []);

  // Edit GPO: link to container
  const handleLinkGpo = useCallback(async () => {
    if (!editGpoId || !editContainerDn) return;
    setEditLoading(true);
    try {
      await api.post(`/gpo/${encodeURIComponent(editGpoId)}/link`, {
        container_dn: editContainerDn,
      });
      toast.success(t('gpo.gpoLinked'));
      setEditContainerDn('');
      loadGpos();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedLink')));
    } finally { setEditLoading(false); }
  }, [editGpoId, editContainerDn, loadGpos, t]);

  // Edit GPO: unlink from container
  const handleUnlinkGpo = useCallback(async () => {
    if (!editGpoId || !editContainerDn) return;
    setEditLoading(true);
    try {
      await api.post(`/gpo/${encodeURIComponent(editGpoId)}/unlink`, {
        container_dn: editContainerDn,
      });
      toast.success(t('gpo.gpoUnlinked'));
      setEditContainerDn('');
      loadGpos();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedUnlink')));
    } finally { setEditLoading(false); }
  }, [editGpoId, editContainerDn, loadGpos, t]);

  // Edit GPO: backup
  const handleBackupGpo = useCallback(async () => {
    if (!editGpoId || !editTargetDir) return;
    setEditLoading(true);
    try {
      await api.post(`/gpo/${encodeURIComponent(editGpoId)}/backup`, {
        target_dir: editTargetDir,
      });
      toast.success(t('gpo.gpoBackedUp'));
      setEditTargetDir('');
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedBackup')));
    } finally { setEditLoading(false); }
  }, [editGpoId, editTargetDir, t]);

  // Edit GPO: set inheritance
  const handleSetInheritance = useCallback(async () => {
    if (!editGpoId) return;
    setEditLoading(true);
    try {
      await api.post(`/gpo/${encodeURIComponent(editGpoId)}/inherit`, {
        block: editBlockInheritance,
      });
      toast.success(t('gpo.inheritanceSet'));
      loadGpos();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('gpo.failedInherit')));
    } finally { setEditLoading(false); }
  }, [editGpoId, editBlockInheritance, loadGpos, t]);

  const filteredGpos = gpos.filter(g =>
    !searchQuery ||
    g.displayname.toLowerCase().includes(searchQuery.toLowerCase()) ||
    g.gpo_id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Build the attributes object for AttributeViewer, keeping ALL fields
  const buildDetailsData = (gpo: GpoEntry): Record<string, unknown> => {
    // Include ALL fields for the AttributeViewer
    const { ...rest } = gpo;
    return { ...rest } as Record<string, unknown>;
  };

  const visibleColCount = colConfig.filter(c => c.visible).length;

  return (
    <RequirePermission permission="gpo.list">
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <RequirePermission permission="gpo.create">
            <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                  <Plus className="w-4 h-4 mr-1" />
                  {t('gpo.createGPO')}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('gpo.createGPO')}</DialogTitle>
                  <DialogDescription className="sr-only">{t('gpo.createGPO')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('gpo.displayName')} *</Label>
                    <Input
                      value={newGpoName}
                      onChange={(e) => setNewGpoName(e.target.value)}
                      className="h-8 text-sm"
                      placeholder="My Group Policy"
                    />
                  </div>
                  <Button onClick={createGpo} disabled={!newGpoName} className="w-full">
                    {t('gpo.createGPO')}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </RequirePermission>

          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('gpo.searchGPOs')}
              className="h-8 text-sm pl-8"
            />
          </div>

          <div className="flex-1" />

          <ColumnCustomizer
            entityType="gpo"
            columns={colConfig}
            onColumnsChange={setColConfig}
            dataKeys={gpoDataKeys}
          />

          <Button variant="outline" size="sm" onClick={loadGpos} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </Button>
        </div>

        {/* GPO table */}
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <ScrollArea className="h-[calc(100vh-14rem)]">
              <Table>
                <TableHeader>
                  <TableRow>
                    {isColumnVisible('#') && <TableHead className="w-12 relative">
                      #
                      <ResizeHandle onResize={(d) => setColumnWidth('#', (getColumnWidth('#') || 48) + d)} />
                    </TableHead>}
                    {isColumnVisible('displayName') && <TableHead style={{ width: getColumnWidth('displayName') || undefined }} className="relative">
                      {t('gpo.displayName')}
                      <ResizeHandle onResize={(d) => setColumnWidth('displayName', (getColumnWidth('displayName') || 150) + d)} />
                    </TableHead>}
                    {isColumnVisible('cn') && <TableHead style={{ width: getColumnWidth('cn') || undefined, minWidth: '300px' }} className="relative">
                      {t('gpo.gpoId')}
                      <ResizeHandle onResize={(d) => setColumnWidth('cn', (getColumnWidth('cn') || 300) + d)} />
                    </TableHead>}
                    {isColumnVisible('versionNumber') && <TableHead style={{ width: getColumnWidth('versionNumber') || undefined }} className="relative">
                      {t('gpo.version')}
                      <ResizeHandle onResize={(d) => setColumnWidth('versionNumber', (getColumnWidth('versionNumber') || 96) + d)} />
                    </TableHead>}
                    {isColumnVisible('status') && <TableHead style={{ width: getColumnWidth('status') || undefined }} className="relative">
                      {t('common.status')}
                      <ResizeHandle onResize={(d) => setColumnWidth('status', (getColumnWidth('status') || 96) + d)} />
                    </TableHead>}
                    {extraVisibleColumns.map(col => (
                      <TableHead key={col.key} style={{ width: getColumnWidth(col.key) || undefined }} className="text-xs font-mono relative">
                        {col.label}
                        <ResizeHandle onResize={(d) => setColumnWidth(col.key, (getColumnWidth(col.key) || 150) + d)} />
                      </TableHead>
                    ))}
                    {isColumnVisible('actions') && <TableHead className="w-40">{t('common.actions')}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={visibleColCount} className="text-center py-8">
                        <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  ) : filteredGpos.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={visibleColCount} className="text-center py-8 text-muted-foreground">
                        {t('common.noData')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredGpos.map((gpo, i) => (
                      <TableRow key={gpo.gpo_id || i} className="group">
                        {isColumnVisible('#') && (
                          <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                        )}
                        {isColumnVisible('displayName') && (
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <FileText className="w-4 h-4 text-amber-400 flex-shrink-0" />
                              <span className="font-medium truncate max-w-[250px]" title={gpo.displayName || gpo.displayname}>
                                {gpo.displayName || gpo.displayname || '—'}
                              </span>
                            </div>
                          </TableCell>
                        )}
                        {isColumnVisible('cn') && (
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-xs whitespace-nowrap" title={gpo.gpo_id || gpo.cn}>
                              {gpo.gpo_id || gpo.cn || '—'}
                            </Badge>
                          </TableCell>
                        )}
                        {isColumnVisible('versionNumber') && (
                          <TableCell>
                            <span className="text-xs font-mono">{gpo.versionNumber !== undefined && gpo.versionNumber !== null ? String(gpo.versionNumber) : '—'}</span>
                          </TableCell>
                        )}
                        {isColumnVisible('status') && (
                          <TableCell>
                            {gpo.status ? (
                              <Badge variant={gpo.status === 'ok' ? 'default' : 'destructive'} className="text-[10px]">
                                {gpo.status}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        )}
                        {extraVisibleColumns.map(col => (
                          <TableCell key={col.key} className="text-xs font-mono max-w-[200px] truncate">
                            {gpo[col.key] !== undefined && gpo[col.key] !== null ? String(gpo[col.key]) : '—'}
                          </TableCell>
                        ))}
                        {isColumnVisible('actions') && (
                          <TableCell>
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <RequirePermission permission="gpo.list">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showGpo(gpo.gpo_id || gpo.cn || '')}>
                                  <Eye className="w-3 h-3" />
                                </Button>
                              </RequirePermission>
                              <RequirePermission permission="gpo.list">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(gpo.gpo_id || gpo.cn || '', gpo.displayname || gpo.displayName || '')} title={t('common.edit')}>
                                  <PenLine className="w-3 h-3 text-blue-400" />
                                </Button>
                              </RequirePermission>
                              <RequirePermission permission="gpo.delete">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => deleteGpo(gpo.gpo_id || gpo.cn || '')}>
                                  <Trash2 className="w-3 h-3 text-red-400" />
                                </Button>
                              </RequirePermission>
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </ScrollArea>
          </div>
        </Card>

        {/* GPO Details Dialog - uses AttributeViewer */}
        <Dialog open={detailsDialogOpen} onOpenChange={(open) => { setDetailsDialogOpen(open); if (!open) { setSelectedGpo(null); setGpoDetails(null); } }}>
          <DialogContent className="max-w-2xl max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-amber-400" />
                {gpoDetails?.displayName || gpoDetails?.displayname || selectedGpo || ''}
              </DialogTitle>
              <DialogDescription className="sr-only">{gpoDetails?.displayName || gpoDetails?.displayname || selectedGpo || ''}</DialogDescription>
            </DialogHeader>
            {detailsLoading ? (
              <div className="py-8 text-center">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
              </div>
            ) : gpoDetails ? (
              <ScrollArea className="max-h-[65vh]">
                <AttributeViewer
                  entityType="gpo"
                  data={buildDetailsData(gpoDetails)}
                  keyInfoKeys={['displayName', 'displayname', 'cn', 'gPCFileSysPath', 'versionNumber', 'flags', 'dn', 'distinguishedName', 'gPCFunctionalityVersion', 'status']}
                  showCustomize={true}
                />
              </ScrollArea>
            ) : (
              <div className="py-8 text-center">
                <p className="text-sm text-muted-foreground">{t('common.noData')}</p>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Edit GPO Dialog */}
        <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
          <DialogContent className="max-w-lg max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <PenLine className="w-4 h-4 text-blue-400" />
                {t('gpo.editGPO')}: {editGpoName || editGpoId}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('gpo.editGPO')}: {editGpoName || editGpoId}</DialogDescription>
            </DialogHeader>
            <ScrollArea className="max-h-[70vh]">
              <Tabs defaultValue="link" className="w-full">
                <TabsList className="grid w-full grid-cols-4">
                  <TabsTrigger value="link" className="text-xs">{t('gpo.linkGpo')}</TabsTrigger>
                  <TabsTrigger value="unlink" className="text-xs">{t('gpo.unlinkGpo')}</TabsTrigger>
                  <TabsTrigger value="backup" className="text-xs">{t('gpo.backupGpo')}</TabsTrigger>
                  <TabsTrigger value="inherit" className="text-xs">{t('gpo.inheritance')}</TabsTrigger>
                </TabsList>

                {/* Link Tab */}
                <TabsContent value="link" className="space-y-3 mt-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('gpo.containerDn')} *</Label>
                    <Input
                      value={editContainerDn}
                      onChange={(e) => setEditContainerDn(e.target.value)}
                      className="h-8 text-sm"
                      autoComplete="off"
                      placeholder="OU=Computers,DC=example,DC=com"
                    />
                  </div>
                  <Button
                    onClick={handleLinkGpo}
                    disabled={!editContainerDn || editLoading}
                    className="w-full"
                  >
                    {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Link2 className="w-4 h-4 mr-1" />}
                    {t('gpo.linkGpo')}
                  </Button>
                </TabsContent>

                {/* Unlink Tab */}
                <TabsContent value="unlink" className="space-y-3 mt-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('gpo.containerDn')} *</Label>
                    <Input
                      value={editContainerDn}
                      onChange={(e) => setEditContainerDn(e.target.value)}
                      className="h-8 text-sm"
                      autoComplete="off"
                      placeholder="OU=Computers,DC=example,DC=com"
                    />
                  </div>
                  <Button
                    variant="destructive"
                    onClick={handleUnlinkGpo}
                    disabled={!editContainerDn || editLoading}
                    className="w-full"
                  >
                    {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Unlink className="w-4 h-4 mr-1" />}
                    {t('gpo.unlinkGpo')}
                  </Button>
                </TabsContent>

                {/* Backup Tab */}
                <TabsContent value="backup" className="space-y-3 mt-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('gpo.targetDir')} *</Label>
                    <Input
                      value={editTargetDir}
                      onChange={(e) => setEditTargetDir(e.target.value)}
                      className="h-8 text-sm"
                      autoComplete="off"
                      placeholder="/var/backups/gpo"
                    />
                  </div>
                  <Button
                    onClick={handleBackupGpo}
                    disabled={!editTargetDir || editLoading}
                    className="w-full"
                  >
                    {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Archive className="w-4 h-4 mr-1" />}
                    {t('gpo.backupGpo')}
                  </Button>
                </TabsContent>

                {/* Inheritance Tab */}
                <TabsContent value="inherit" className="space-y-3 mt-3">
                  <div className="flex items-center gap-2">
                    <Switch checked={editBlockInheritance} onCheckedChange={setEditBlockInheritance} />
                    <Label className="text-xs">{t('gpo.blockInheritance')}</Label>
                  </div>
                  <Button
                    onClick={handleSetInheritance}
                    disabled={editLoading}
                    className="w-full"
                  >
                    {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <ShieldCheck className="w-4 h-4 mr-1" />}
                    {t('gpo.setInheritance')}
                  </Button>
                </TabsContent>
              </Tabs>
            </ScrollArea>
          </DialogContent>
        </Dialog>
      </div>
    </RequirePermission>
  );
}
