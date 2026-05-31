'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RequirePermission } from '@/components/permissions/RequirePermission';
import api from '@/lib/api';
import {
  FolderTree, Trash2, Eye, Search, RefreshCw, Plus, Loader2,
  ChevronRight, ChevronDown, FolderInput, PenLine, Users, Monitor, Shield,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { safeToastMessage } from '@/lib/parsers';
import AttributeViewer from '@/components/shared/AttributeViewer';
import ColumnCustomizer, { useColumnConfig, type ColumnDef } from '@/components/shared/ColumnCustomizer';
import { ResizeHandle } from '@/components/shared/ResizableTable';

interface OUTreeNode {
  name: string;
  dn?: string;
  description?: string;
  children?: OUTreeNode[];
  childCount?: number;
}

export default function OUsPage() {
  const { t } = useTranslation();
  const [ous, setOus] = useState<Record<string, string>[]>([]);
  const [ouTree, setOuTree] = useState<OUTreeNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOU, setSelectedOU] = useState<string | null>(null);
  const [ouDetails, setOuDetails] = useState<Record<string, unknown> | null>(null);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [renameOUName, setRenameOUName] = useState<string>('');
  const [moveOUName, setMoveOUName] = useState<string>('');
  const [ouStats, setOuStats] = useState<Record<string, unknown> | null>(null);
  const [ouObjects, setOuObjects] = useState<Record<string, string>[]>([]);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [newOU, setNewOU] = useState({ ouname: '', description: '' });

  const defaultColumns: ColumnDef[] = [
    { key: '#', label: '#', visible: true, removable: false },
    { key: 'ouname', label: t('ous.ouName'), visible: true },
    { key: 'description', label: t('common.description'), visible: true },
    { key: 'actions', label: t('common.actions'), visible: true, removable: false },
  ];
  const { columns: colConfig, setColumns: setColConfig, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth } = useColumnConfig('ous', defaultColumns);

  const ouDataKeys = useMemo(() => {
    const keySet = new Set<string>();
    ous.forEach(o => Object.keys(o).forEach(k => keySet.add(k)));
    return [...keySet].sort();
  }, [ous]);

  const loadOUs = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.get('/ous/');
      const data = response.data;
      let ouList: Record<string, string>[] = [];

      if (Array.isArray(data)) {
        ouList = data;
      } else if (data?.data && Array.isArray(data.data)) {
        ouList = data.data;
      } else if (data?.ous && Array.isArray(data.ous)) {
        ouList = data.ous;
      } else if (data?.items && Array.isArray(data.items)) {
        ouList = data.items;
      } else if (data?.output) {
        const lines = String(data.output).split('\n').filter((l: string) => l.trim());
        ouList = lines.map((line: string) => ({ ouname: line.trim() }));
      } else if (data?.data?.output) {
        const lines = String(data.data.output).split('\n').filter((l: string) => l.trim());
        ouList = lines.map((line: string) => ({ ouname: line.trim() }));
      } else if (data?.result) {
        if (Array.isArray(data.result)) {
          ouList = data.result;
        } else if (data.result?.output) {
          const lines = String(data.result.output).split('\n').filter((l: string) => l.trim());
          ouList = lines.map((line: string) => ({ ouname: line.trim() }));
        } else if (data.result?.items && Array.isArray(data.result.items)) {
          ouList = data.result.items;
        }
      }

      setOus(ouList);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('ous.failedLoad')));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadOUTree = useCallback(async () => {
    try {
      const response = await api.get('/ous/tree');
      const data = response.data;
      let treeData: OUTreeNode[] = [];

      if (Array.isArray(data)) {
        treeData = data;
      } else if (data?.data && Array.isArray(data.data)) {
        treeData = data.data;
      } else if (data?.tree && Array.isArray(data.tree)) {
        treeData = data.tree;
      } else if (data?.output) {
        // Parse text output into simple flat tree
        const lines = String(data.output).split('\n').filter((l: string) => l.trim());
        treeData = lines.map((line: string) => ({ name: line.trim() }));
      } else if (data?.data?.output) {
        const lines = String(data.data.output).split('\n').filter((l: string) => l.trim());
        treeData = lines.map((line: string) => ({ name: line.trim() }));
      }

      setOuTree(treeData);
    } catch {
      // Silently fail - tree is supplementary
    }
  }, []);

  useEffect(() => {
    loadOUs();
    loadOUTree();
  }, [loadOUs, loadOUTree]);

  const showOU = useCallback(async (ouName: string) => {
    setSelectedOU(ouName);
    setOuDetails(null);
    setOuStats(null);
    setOuObjects([]);
    setDetailDialogOpen(true);
    try {
      // Load OU details, stats, and child objects in parallel
      const [detailsRes, objectsRes] = await Promise.allSettled([
        api.get(`/ous/${encodeURIComponent(ouName)}`),
        api.get(`/ous/${encodeURIComponent(ouName)}/objects`),
      ]);

      // Also try to get stats (may use DN-based endpoint)
      const dn = ouName.includes('=') ? ouName : `OU=${ouName}`;
      api.get(`/ous/${encodeURIComponent(dn)}/stats`).then((statsRes) => {
        const sd = statsRes.data;
        setOuStats(sd.data || sd.result || sd);
      }).catch(() => { /* stats may fail */ });

      if (detailsRes.status === 'fulfilled') {
        const data = detailsRes.value.data;
        let raw: unknown = data;
        if (data?.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
          raw = data.data;
        } else if (data?.result && typeof data.result === 'object') {
          raw = data.result;
        }
        const outputStr = typeof raw?.output === 'string' ? raw.output : undefined;
        if (outputStr) {
          const parsed: Record<string, string> = {};
          for (const line of outputStr.split('\n')) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const colonIdx = trimmed.indexOf(':');
            if (colonIdx > 0) {
              const key = trimmed.slice(0, colonIdx).trim();
              const value = trimmed.slice(colonIdx + 1).trim();
              if (key) parsed[key] = value;
            }
          }
          setOuDetails(parsed);
        } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          const filtered = Object.fromEntries(
            Object.entries(raw as Record<string, unknown>).filter(([k]) => k !== 'status' && k !== 'message')
          );
          setOuDetails(filtered);
        } else {
          setOuDetails(raw as Record<string, unknown>);
        }
      }

      if (objectsRes.status === 'fulfilled') {
        const data = objectsRes.value.data;
        let objList: Record<string, string>[] = [];
        if (Array.isArray(data?.data)) objList = data.data;
        else if (Array.isArray(data)) objList = data;
        else if (data?.objects && Array.isArray(data.objects)) objList = data.objects;
        else if (data?.items && Array.isArray(data.items)) objList = data.items;
        else if (data?.output) {
          const lines = String(data.output).split('\n').filter((l: string) => l.trim());
          objList = lines.map((line: string) => ({ name: line.trim() }));
        }
        setOuObjects(objList);
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, 'Failed to load OU details'));
    }
  }, []);

  const createOU = useCallback(async () => {
    try {
      const body: Record<string, string> = { ouname: newOU.ouname };
      if (newOU.description) body.description = newOU.description;
      await api.post('/ous/', body);
      toast.success(t('ous.ouCreated'));
      setCreateDialogOpen(false);
      setNewOU({ ouname: '', description: '' });
      loadOUs();
      loadOUTree();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('ous.failedCreate')));
    }
  }, [newOU, loadOUs, loadOUTree]);

  const deleteOU = useCallback(async (ouName: string) => {
    if (!confirm(t('ous.confirmDelete', { name: ouName }))) return;
    try {
      await api.delete(`/ous/${encodeURIComponent(ouName)}`);
      toast.success(t('ous.ouDeleted'));
      loadOUs();
      loadOUTree();
      if (selectedOU === ouName) { setSelectedOU(null); setDetailDialogOpen(false); }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('ous.failedDelete')));
    }
  }, [loadOUs, loadOUTree, selectedOU]);

  const moveOU = useCallback(async () => {
    if (!moveOUName || !moveTarget) return;
    try {
      await api.post(`/ous/${encodeURIComponent(moveOUName)}/move`, { new_parent_dn: moveTarget });
      toast.success(`OU moved to ${moveTarget}`);
      setMoveDialogOpen(false);
      setMoveTarget('');
      setMoveOUName('');
      loadOUs();
      loadOUTree();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('ous.failedMove')));
    }
  }, [selectedOU, moveTarget, loadOUs, loadOUTree]);

  const renameOU = useCallback(async () => {
    if (!renameOUName || !renameValue) return;
    try {
      await api.post(`/ous/${encodeURIComponent(renameOUName)}/rename`, { new_name: renameValue });
      toast.success(`OU renamed to ${renameValue}`);
      setRenameDialogOpen(false);
      setRenameValue('');
      setRenameOUName('');
      loadOUs();
      loadOUTree();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('ous.failedRename')));
    }
  }, [selectedOU, renameValue, loadOUs, loadOUTree]);

  const toggleNode = useCallback((name: string) => {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const filteredOUs = ous.filter(ou =>
    !searchQuery || Object.values(ou).some(v => String(v).toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const renderTreeNode = (node: OUTreeNode, depth: number = 0) => {
    const hasChildren = node.children && node.children.length > 0;
    const isExpanded = expandedNodes.has(node.name);
    const isSelected = selectedOU === node.name;

    return (
      <div key={node.name}>
        <button
          onClick={() => {
            toggleNode(node.name);
            showOU(node.name);
          }}
          className={`w-full text-left flex items-center gap-1.5 py-1.5 px-2 rounded-md text-sm transition-colors ${
            isSelected ? 'bg-emerald-500/10 text-emerald-400' : 'hover:bg-accent'
          }`}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
        >
          {hasChildren ? (
            isExpanded ? <ChevronDown className="w-3 h-3 flex-shrink-0" /> : <ChevronRight className="w-3 h-3 flex-shrink-0" />
          ) : (
            <span className="w-3" />
          )}
          <FolderTree className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
          <span className="truncate">{node.name}</span>
          {node.childCount !== undefined && (
            <Badge variant="outline" className="text-[10px] ml-auto px-1">{node.childCount}</Badge>
          )}
        </button>
        {hasChildren && isExpanded && node.children!.map(child => renderTreeNode(child, depth + 1))}
      </div>
    );
  };

  // Get object type icon
  const getObjectIcon = (obj: Record<string, string>) => {
    const type = String(obj.type || obj.objectClass || '').toLowerCase();
    const dn = String(obj.dn || obj.name || '').toLowerCase();
    if (type.includes('user') || dn.includes('cn=users') || dn.includes(',cn=users,')) return <Users className="w-3 h-3 text-blue-400" />;
    if (type.includes('computer') || dn.includes('cn=computers')) return <Monitor className="w-3 h-3 text-orange-400" />;
    if (type.includes('group') || dn.includes('cn=groups')) return <Shield className="w-3 h-3 text-purple-400" />;
    if (type.includes('contact')) return <FolderTree className="w-3 h-3 text-violet-400" />;
    return <FolderTree className="w-3 h-3 text-amber-400" />;
  };

  return (
    <RequirePermission permission="ou.list">
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <RequirePermission permission="ou.create">
            <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                  <Plus className="w-4 h-4 mr-1" />
                  {t('ous.createOU')}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('ous.createOU')}</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('ous.ouName')} *</Label>
                    <Input value={newOU.ouname} onChange={(e) => setNewOU(p => ({ ...p, ouname: e.target.value }))} className="h-8 text-sm" placeholder="Organizational Unit" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('common.description')}</Label>
                    <Input value={newOU.description} onChange={(e) => setNewOU(p => ({ ...p, description: e.target.value }))} className="h-8 text-sm" />
                  </div>
                  <Button onClick={createOU} disabled={!newOU.ouname} className="w-full">
                    {t('ous.createOU')}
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
              placeholder={t('ous.searchOUs')}
              className="h-8 text-sm pl-8"
            />
          </div>

          <div className="flex-1" />

          <ColumnCustomizer
            entityType="ous"
            columns={colConfig}
            onColumnsChange={setColConfig}
            dataKeys={ouDataKeys}
          />

          <Button variant="outline" size="sm" onClick={() => { loadOUs(); loadOUTree(); }} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* OU Tree View */}
          {ouTree.length > 0 && (
            <Card className="lg:col-span-1">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderTree className="w-4 h-4 text-amber-400" />
                  {t('ous.treeView')}
                </CardTitle>
              </CardHeader>
              <ScrollArea className="max-h-[calc(100vh-16rem)]">
                <CardContent className="pt-0">
                  <div className="space-y-0.5">
                    {ouTree.map(node => renderTreeNode(node))}
                  </div>
                </CardContent>
              </ScrollArea>
            </Card>
          )}

          {/* OUs List */}
          <Card className={ouTree.length > 0 ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FolderTree className="w-4 h-4" />
                  {t('ous.organizationalUnits')}
                </CardTitle>
                <Badge variant="outline" className="text-xs">{filteredOUs.length}</Badge>
              </div>
            </CardHeader>
            <ScrollArea className="max-h-[calc(100vh-16rem)]">
              <CardContent className="pt-0">
                {loading ? (
                  <div className="py-8 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {isColumnVisible('#') && <TableHead className="w-12 relative">
                            #
                            <ResizeHandle onResize={(d) => setColumnWidth('#', (getColumnWidth('#') || 48) + d)} />
                          </TableHead>}
                          {isColumnVisible('ouname') && <TableHead style={{ width: getColumnWidth('ouname') || undefined }} className="relative">
                            {t('ous.ouName')}
                            <ResizeHandle onResize={(d) => setColumnWidth('ouname', (getColumnWidth('ouname') || 150) + d)} />
                          </TableHead>}
                          {isColumnVisible('description') && <TableHead style={{ width: getColumnWidth('description') || undefined }} className="relative">
                            {t('common.description')}
                            <ResizeHandle onResize={(d) => setColumnWidth('description', (getColumnWidth('description') || 150) + d)} />
                          </TableHead>}
                          {extraVisibleColumns.map(col => (
                            <TableHead key={col.key} style={{ width: getColumnWidth(col.key) || undefined }} className="text-xs relative">
                              {col.label}
                              <ResizeHandle onResize={(d) => setColumnWidth(col.key, (getColumnWidth(col.key) || 150) + d)} />
                            </TableHead>
                          ))}
                          {isColumnVisible('actions') && <TableHead className="w-44">{t('common.actions')}</TableHead>}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredOUs.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={colConfig.filter(c => c.visible).length} className="text-center py-8 text-muted-foreground">
                              {t('common.noData')}
                            </TableCell>
                          </TableRow>
                        ) : (
                          filteredOUs.map((ou, i) => {
                            const name = ou.ouname || ou.name || ou.cn || String(Object.values(ou)[0] || '');
                            const description = ou.description || '';
                            return (
                              <TableRow key={i} className="group">
                                {isColumnVisible('#') && <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>}
                                {isColumnVisible('ouname') && (
                                  <TableCell>
                                    <div className="flex items-center gap-2">
                                      <FolderTree className="w-4 h-4 text-amber-400" />
                                      <span className="font-medium">{name}</span>
                                    </div>
                                  </TableCell>
                                )}
                                {isColumnVisible('description') && <TableCell className="text-sm text-muted-foreground max-w-[250px] truncate">{description}</TableCell>}
                                {extraVisibleColumns.map(col => (
                                  <TableCell key={col.key} className="text-xs">
                                    <span className="truncate max-w-[150px] block">
                                      {ou[col.key] !== undefined ? String(ou[col.key]) : ''}
                                    </span>
                                  </TableCell>
                                ))}
                                {isColumnVisible('actions') && <TableCell>
                                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <RequirePermission permission="ou.list">
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showOU(name)}>
                                        <Eye className="w-3 h-3" />
                                      </Button>
                                    </RequirePermission>
                                    <RequirePermission permission="ou.list">
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setRenameOUName(name); setRenameValue(name); setRenameDialogOpen(true); }}>
                                        <PenLine className="w-3 h-3" />
                                      </Button>
                                    </RequirePermission>
                                    <RequirePermission permission="ou.list">
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setMoveOUName(name); setMoveTarget(''); setMoveDialogOpen(true); }}>
                                        <FolderInput className="w-3 h-3" />
                                      </Button>
                                    </RequirePermission>
                                    <RequirePermission permission="ou.delete">
                                      <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => deleteOU(name)}>
                                        <Trash2 className="w-3 h-3 text-red-400" />
                                      </Button>
                                    </RequirePermission>
                                  </div>
                                </TableCell>}
                              </TableRow>
                            );
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CardContent>
            </ScrollArea>
          </Card>
        </div>

        {/* OU Details Dialog */}
        <Dialog open={detailDialogOpen} onOpenChange={(open) => { setDetailDialogOpen(open); if (!open) setSelectedOU(null); }}>
          <DialogContent className="max-w-2xl max-h-[80vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FolderTree className="w-4 h-4 text-amber-400" />
                {selectedOU}
              </DialogTitle>
              <DialogDescription className="sr-only">{selectedOU}</DialogDescription>
            </DialogHeader>
              <ScrollArea className="max-h-[65vh]">
                <div className="space-y-4">
                  {/* Combine all data for AttributeViewer */}
                  <AttributeViewer
                    entityType="ous"
                    data={{
                      ...(ouDetails || {}),
                      // Flatten stats into the same view
                      ...Object.fromEntries(
                        Object.entries(ouStats || {}).filter(([k]) => k !== 'status' && k !== 'message').map(([k, v]) => [`stats.${k}`, v])
                      ),
                    }}
                    keyInfoKeys={['dn', 'ou', 'name', 'cn', 'description', 'status']}
                    showCustomize={true}
                  />
                  
                  {/* Child Objects still shown separately */}
                  {ouObjects.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">
                        {t('ous.childObjects')} ({ouObjects.length})
                      </h4>
                      <div className="space-y-1 max-h-48 overflow-y-auto">
                        {ouObjects.map((obj, idx) => {
                          const objName = obj.name || obj.cn || obj.dn || String(Object.values(obj)[0] || '');
                          return (
                            <div key={idx} className="flex items-center gap-2 text-sm py-1 border-b border-border/30">
                              {getObjectIcon(obj)}
                              <span className="truncate">{objName}</span>
                              {obj.type && <Badge variant="outline" className="text-[10px] ml-auto px-1">{obj.type}</Badge>}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {!ouDetails && !ouStats && ouObjects.length === 0 && (
                    <div className="py-8 text-center">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
                    </div>
                  )}
                </div>
              </ScrollArea>
            </DialogContent>
          </Dialog>

        {/* Move OU Dialog */}
        <Dialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('ous.moveOU')}: {moveOUName}</DialogTitle>
              <DialogDescription className="sr-only">{t('ous.moveOU')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">{t('ous.newParentDN')} *</Label>
                <Input value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} className="h-8 text-sm" placeholder="OU=Parent,DC=example,DC=com" />
              </div>
              <Button onClick={moveOU} disabled={!moveTarget} className="w-full">{t('ous.moveOU')}</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Rename OU Dialog */}
        <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('ous.renameOU')}: {renameOUName}</DialogTitle>
              <DialogDescription className="sr-only">{t('ous.renameOU')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">{t('ous.newName')} *</Label>
                <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} className="h-8 text-sm" />
              </div>
              <Button onClick={renameOU} disabled={!renameValue} className="w-full">{t('ous.renameOU')}</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </RequirePermission>
  );
}
