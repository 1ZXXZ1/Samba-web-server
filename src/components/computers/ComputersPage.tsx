'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RequirePermission } from '@/components/permissions/RequirePermission';
import api from '@/lib/api';
import AttributeViewer from '@/components/shared/AttributeViewer';
import ColumnCustomizer, { useColumnConfig, type ColumnDef } from '@/components/shared/ColumnCustomizer';
import { ResizeHandle } from '@/components/shared/ResizableTable';
import { Monitor, Trash2, Eye, Search, RefreshCw, Plus, Loader2, PenLine, FolderInput } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

import { toast } from 'sonner';
import { safeToastMessage } from '@/lib/parsers';

interface ComputerLdapObject {
  dn?: string;
  cn?: string;
  sAMAccountName?: string;
  description?: string | string[];
  operatingSystem?: string | string[];
  operatingSystemVersion?: string | string[];
  objectClass?: string | string[];
  servicePrincipalName?: string | string[];
  [key: string]: unknown;
}

export default function ComputersPage() {
  const { t } = useTranslation();
  const [computers, setComputers] = useState<ComputerLdapObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedComputer, setSelectedComputer] = useState<string | null>(null);
  const [computerDetails, setComputerDetails] = useState<ComputerLdapObject | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newComputer, setNewComputer] = useState({
    computername: '',
    description: '',
    computerou: '',
  });

  // Edit computer dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editComputerName, setEditComputerName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editNewOuDn, setEditNewOuDn] = useState('');

  const defaultColumns: ColumnDef[] = [
    { key: '#', label: '#', visible: true, removable: false },
    { key: 'cn', label: t('computers.computername'), visible: true },
    { key: 'operatingSystem', label: t('computers.os'), visible: true },
    { key: 'description', label: t('common.description'), visible: true },
    { key: 'actions', label: t('common.actions'), visible: true, removable: false },
  ];
  const { columns: colConfig, setColumns: setColConfig, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth } = useColumnConfig('computers', defaultColumns);

  const computerDataKeys = useMemo(() => {
    const keySet = new Set<string>();
    computers.forEach(c => Object.keys(c).forEach(k => keySet.add(k)));
    return [...keySet].sort();
  }, [computers]);

  const loadComputers = useCallback(async () => {
    setLoading(true);
    try {
      // Try /computers/full first (returns full LDAP objects)
      let response;
      try {
        response = await api.get('/computers/full');
      } catch {
        // Fallback to old endpoint
        response = await api.get('/computers/');
      }
      const data = response.data;

      // Handle {status: "ok", computers: [...]} format
      if (data?.computers && Array.isArray(data.computers)) {
        setComputers(data.computers);
      } else if (Array.isArray(data)) {
        setComputers(data);
      } else if (data?.data && Array.isArray(data.data)) {
        setComputers(data.data);
      } else if (data?.result && Array.isArray(data.result)) {
        setComputers(data.result);
      } else if (data?.output || data?.data?.output) {
        // Old text format — fallback to name-only list
        const outputText = data?.output || data?.data?.output;
        const lines = String(outputText).split('\n').filter((l: string) => l.trim());
        setComputers(lines.map((line: string) => ({ cn: line.trim(), sAMAccountName: line.trim() })));
      } else {
        setComputers([]);
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('computers.failedLoad')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadComputers(); }, [loadComputers]);

  const showComputer = useCallback((name: string) => {
    setSelectedComputer(name);
    setDetailsDialogOpen(true);
    // Find the computer from already-loaded data by cn or sAMAccountName
    const found = computers.find(c =>
      c.cn === name || c.sAMAccountName === name || c.sAMAccountName === name + '$' || c.cn === name + '$'
    );
    setComputerDetails(found || null);
  }, [computers]);

  const createComputer = useCallback(async () => {
    try {
      const body: Record<string, string> = { computername: newComputer.computername };
      if (newComputer.description) body.description = newComputer.description;
      if (newComputer.computerou) body.computerou = newComputer.computerou;
      await api.post('/computers/', body);
      toast.success(t('computers.computerCreated'));
      setCreateDialogOpen(false);
      setNewComputer({ computername: '', description: '', computerou: '' });
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message, t('computers.failedCreate')));
    }
  }, [newComputer, t]);

  const deleteComputer = useCallback(async (name: string) => {
    if (!confirm(t('computers.confirmDelete', { name }))) return;
    try {
      await api.delete(`/computers/${encodeURIComponent(name)}`);
      toast.success(t('computers.computerDeleted'));
      if (selectedComputer === name) setSelectedComputer(null);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message, t('computers.failedDelete')));
    }
  }, [selectedComputer]);

  // Open edit dialog for a computer
  const openEditDialog = useCallback((name: string) => {
    setEditComputerName(name);
    setEditNewOuDn('');
    setEditDialogOpen(true);
  }, []);

  // Edit computer: move
  const handleEditMove = useCallback(async () => {
    if (!editComputerName || !editNewOuDn) return;
    setEditLoading(true);
    try {
      await api.post(`/computers/${encodeURIComponent(editComputerName)}/move`, {
        new_ou_dn: editNewOuDn,
      });
      toast.success(t('computers.computerMoved'));
      setEditNewOuDn('');
      setEditDialogOpen(false);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message, t('computers.failedMove')));
    } finally { setEditLoading(false); }
  }, [editComputerName, editNewOuDn, t]);

  const filteredComputers = computers.filter(c => {
    if (!searchQuery) return true;
    const name = getComputerName(c);
    const desc = getComputerDesc(c);
    const os = getComputerOs(c);
    return name.toLowerCase().includes(searchQuery.toLowerCase()) ||
           desc.toLowerCase().includes(searchQuery.toLowerCase()) ||
           os.toLowerCase().includes(searchQuery.toLowerCase());
  });

  // Get display name for a computer (strip trailing $)
  const getComputerName = (c: ComputerLdapObject): string => {
    const raw = c.cn || c.sAMAccountName || '';
    return raw.endsWith('$') ? raw.slice(0, -1) : raw;
  };

  // Get description for a computer
  const getComputerDesc = (c: ComputerLdapObject): string => {
    if (Array.isArray(c.description)) return c.description.join(', ');
    return c.description || '';
  };

  // Get operating system
  const getComputerOs = (c: ComputerLdapObject): string => {
    if (Array.isArray(c.operatingSystem)) return c.operatingSystem.join(', ');
    return c.operatingSystem || '';
  };

  const visibleColCount = colConfig.filter(c => c.visible).length;

  return (
    <RequirePermission permission="computer.list">
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <RequirePermission permission="computer.create">
            <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                  <Plus className="w-4 h-4 mr-1" />
                  {t('computers.createComputer')}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('computers.createComputer')}</DialogTitle>
                  <DialogDescription className="sr-only">{t('computers.createComputer')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('computers.computername')} *</Label>
                    <Input
                      value={newComputer.computername}
                      onChange={(e) => setNewComputer(p => ({ ...p, computername: e.target.value }))}
                      className="h-8 text-sm"
                      placeholder="COMPUTER01"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('common.description')}</Label>
                    <Input
                      value={newComputer.description}
                      onChange={(e) => setNewComputer(p => ({ ...p, description: e.target.value }))}
                      className="h-8 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('computers.computerOU')}</Label>
                    <Input
                      value={newComputer.computerou}
                      onChange={(e) => setNewComputer(p => ({ ...p, computerou: e.target.value }))}
                      className="h-8 text-sm"
                      placeholder="OU=Computers,DC=example,DC=com"
                    />
                  </div>
                  <Button onClick={createComputer} disabled={!newComputer.computername} className="w-full">
                    {t('computers.createComputer')}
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
              placeholder={t('computers.searchComputers')}
              className="h-8 text-sm pl-8"
            />
          </div>

          <div className="flex-1" />

          <ColumnCustomizer
            entityType="computers"
            columns={colConfig}
            onColumnsChange={setColConfig}
            dataKeys={computerDataKeys}
          />

          <Button variant="outline" size="sm" onClick={loadComputers} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </Button>
        </div>

        {/* Computers table */}
        <Card className="overflow-hidden">
          <ScrollArea className="h-[calc(100vh-14rem)]">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {isColumnVisible('#') && <TableHead className="w-12 relative">
                      #
                      <ResizeHandle onResize={(d) => setColumnWidth('#', (getColumnWidth('#') || 48) + d)} />
                    </TableHead>}
                    {isColumnVisible('cn') && <TableHead style={{ width: getColumnWidth('cn') || undefined }} className="relative">
                      {t('computers.computername')}
                      <ResizeHandle onResize={(d) => setColumnWidth('cn', (getColumnWidth('cn') || 150) + d)} />
                    </TableHead>}
                    {isColumnVisible('operatingSystem') && <TableHead style={{ width: getColumnWidth('operatingSystem') || undefined }} className="relative">
                      {t('computers.os')}
                      <ResizeHandle onResize={(d) => setColumnWidth('operatingSystem', (getColumnWidth('operatingSystem') || 150) + d)} />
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
                  ) : filteredComputers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={visibleColCount} className="text-center py-8 text-muted-foreground">
                        {t('common.noData')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredComputers.map((computer, i) => {
                      const name = getComputerName(computer);
                      const os = getComputerOs(computer);
                      const description = getComputerDesc(computer);
                      // Use the raw cn/sAMAccountName for API calls
                      const rawName = computer.cn || computer.sAMAccountName || name;
                      return (
                        <TableRow key={i} className="group">
                          {isColumnVisible('#') && (
                            <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                          )}
                          {isColumnVisible('cn') && (
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Monitor className="w-4 h-4 text-orange-400" />
                                <span className="font-medium truncate max-w-[250px]" title={name}>{name}</span>
                              </div>
                            </TableCell>
                          )}
                          {isColumnVisible('operatingSystem') && (
                            <TableCell className="text-sm text-muted-foreground">
                              <span className="truncate max-w-[200px] block" title={os}>{os}</span>
                            </TableCell>
                          )}
                          {isColumnVisible('description') && (
                            <TableCell className="text-sm text-muted-foreground">
                              <span className="truncate max-w-[200px] block" title={description}>{description}</span>
                            </TableCell>
                          )}
                          {extraVisibleColumns.map(col => (
                            <TableCell key={col.key} className="text-xs">
                              <span className="truncate max-w-[150px] block">
                                {computer[col.key as keyof ComputerLdapObject] !== undefined ? (Array.isArray(computer[col.key as keyof ComputerLdapObject]) ? (computer[col.key as keyof ComputerLdapObject] as unknown[]).join(', ') : String(computer[col.key as keyof ComputerLdapObject])) : ''}
                              </span>
                            </TableCell>
                          ))}
                          {isColumnVisible('actions') && (
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <RequirePermission permission="computer.list">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showComputer(rawName)}>
                                    <Eye className="w-3 h-3" />
                                  </Button>
                                </RequirePermission>
                                <RequirePermission permission="computer.list">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(rawName)} title={t('common.edit')}>
                                    <PenLine className="w-3 h-3 text-blue-400" />
                                  </Button>
                                </RequirePermission>
                                <RequirePermission permission="computer.delete">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => deleteComputer(rawName)}>
                                    <Trash2 className="w-3 h-3 text-red-400" />
                                  </Button>
                                </RequirePermission>
                              </div>
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </ScrollArea>
        </Card>

        {/* Computer Details Dialog */}
        <Dialog open={detailsDialogOpen} onOpenChange={(open) => { setDetailsDialogOpen(open); if (!open) setSelectedComputer(null); }}>
          <DialogContent className="max-w-2xl max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-orange-400" />
                {selectedComputer}
              </DialogTitle>
              <DialogDescription className="sr-only">{selectedComputer}</DialogDescription>
            </DialogHeader>
            {computerDetails ? (
              <ScrollArea className="max-h-[65vh]">
                <AttributeViewer
                  entityType="computers"
                  data={computerDetails as Record<string, unknown>}
                  keyInfoKeys={['cn', 'sAMAccountName', 'operatingSystem', 'operatingSystemVersion', 'description', 'status']}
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

        {/* Edit Computer Dialog */}
        <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <PenLine className="w-4 h-4 text-blue-400" />
                {t('computers.editComputer')}: {editComputerName}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('computers.editComputer')}: {editComputerName}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">{t('computers.newOuDN')} *</Label>
                <Input
                  value={editNewOuDn}
                  onChange={(e) => setEditNewOuDn(e.target.value)}
                  className="h-8 text-sm"
                  autoComplete="off"
                  placeholder="OU=Computers,DC=example,DC=com"
                />
              </div>
              <Button
                onClick={handleEditMove}
                disabled={!editNewOuDn || editLoading}
                className="w-full"
              >
                {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <FolderInput className="w-4 h-4 mr-1" />}
                {t('computers.moveComputer')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </RequirePermission>
  );
}
