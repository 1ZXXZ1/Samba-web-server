'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RequirePermission } from '@/components/permissions/RequirePermission';
import api from '@/lib/api';
import AttributeViewer from '@/components/shared/AttributeViewer';
import ColumnCustomizer, { useColumnConfig, type ColumnDef } from '@/components/shared/ColumnCustomizer';
import { ResizeHandle } from '@/components/shared/ResizableTable';
import { FolderPlus, Trash2, UserPlus, UserMinus, Users, Search, RefreshCw, Loader2, Eye, Shield, PenLine, FolderInput } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';

import { toast } from 'sonner';
import { tryDecodeLdapValue, decodeLdapObject, safeToastMessage } from '@/lib/parsers';

interface GroupLdapObject {
  dn?: string;
  cn?: string;
  sAMAccountName?: string;
  description?: string | string[];
  member?: string | string[];
  memberOf?: string | string[];
  objectClass?: string | string[];
  groupType?: string | number;
  [key: string]: unknown;
}

/**
 * Decode a member entry that could be a string, base64 string, or an object.
 * Handles LDAP member objects like {dn: "Q049...", cn: "Q049..."} or plain strings.
 */
function decodeMemberEntry(m: unknown): string {
  if (typeof m === 'string') {
    // Try to decode base64-encoded LDAP values (e.g. Q0490KHQtdGA0LPQtdC5... → CN=Александр...)
    const decoded = tryDecodeLdapValue(m);
    return decoded;
  }
  if (m && typeof m === 'object' && !Array.isArray(m)) {
    const obj = m as Record<string, unknown>;
    // Try to find a readable name from the object
    const cn = typeof obj.cn === 'string' ? tryDecodeLdapValue(obj.cn) : '';
    const name = typeof obj.name === 'string' ? tryDecodeLdapValue(obj.name) : '';
    const username = typeof obj.username === 'string' ? tryDecodeLdapValue(obj.username) : '';
    const displayName = typeof obj.displayName === 'string' ? tryDecodeLdapValue(obj.displayName) : '';
    const dn = typeof obj.dn === 'string' ? tryDecodeLdapValue(obj.dn) : '';
    const sAMAccountName = typeof obj.sAMAccountName === 'string' ? tryDecodeLdapValue(obj.sAMAccountName) : '';
    // Prefer the most readable name
    return sAMAccountName || cn || displayName || name || username || dn || String(Object.values(obj)[0] || '');
  }
  return String(m);
}

/**
 * Parse member list from various API response formats.
 * Handles: string array, object array, text output, {members: [...]}, etc.
 */
function parseMemberList(data: unknown): string[] {
  if (!data) return [];
  // Text output
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const d = data as Record<string, unknown>;
    const outputText = d.output || (d.data && typeof d.data === 'object' ? (d.data as Record<string, unknown>).output : undefined);
    if (typeof outputText === 'string') {
      return outputText.split('\n').filter(Boolean).map((l: string) => tryDecodeLdapValue(l.trim()));
    }
  }
  // Array of members
  if (Array.isArray(data)) {
    return data.map(m => decodeMemberEntry(m));
  }
  // {members: [...]}
  if (typeof data === 'object' && data !== null) {
    const d = data as Record<string, unknown>;
    if (Array.isArray(d.members)) {
      return d.members.map(m => decodeMemberEntry(m));
    }
    if (Array.isArray(d.data)) {
      return d.data.map((m: unknown) => decodeMemberEntry(m));
    }
  }
  return [];
}

export default function GroupsPage() {
  const { t } = useTranslation();
  const [groups, setGroups] = useState<GroupLdapObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [groupDetail, setGroupDetail] = useState<GroupLdapObject | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newGroup, setNewGroup] = useState({
    groupname: '', description: '', group_scope: 'Global', group_type: 'Security',
  });
  const [membersDialogOpen, setMembersDialogOpen] = useState(false);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [addMembersInput, setAddMembersInput] = useState('');

  // Edit group dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editGroupName, setEditGroupName] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editAddMembersInput, setEditAddMembersInput] = useState('');
  const [editCurrentMembers, setEditCurrentMembers] = useState<string[]>([]);
  const [editNewParentDn, setEditNewParentDn] = useState('');

  const defaultColumns: ColumnDef[] = [
    { key: '#', label: '#', visible: true, removable: false },
    { key: 'sAMAccountName', label: t('groups.groupname'), visible: true },
    { key: 'description', label: t('common.description'), visible: true },
    { key: 'actions', label: t('common.actions'), visible: true, removable: false },
  ];
  const { columns: colConfig, setColumns: setColConfig, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth } = useColumnConfig('groups', defaultColumns);

  const groupDataKeys = useMemo(() => {
    const keySet = new Set<string>();
    groups.forEach(g => Object.keys(g).forEach(k => keySet.add(k)));
    return [...keySet].sort();
  }, [groups]);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      // Try /groups/full first (returns full LDAP objects)
      let response;
      try {
        response = await api.get('/groups/full');
      } catch {
        // Fallback to old endpoint
        response = await api.get('/groups/');
      }
      const data = response.data;

      // Handle {status: "ok", groups: [...]} format
      if (data?.groups && Array.isArray(data.groups)) {
        setGroups(data.groups);
      } else if (Array.isArray(data)) {
        setGroups(data);
      } else if (data?.data && Array.isArray(data.data)) {
        setGroups(data.data);
      } else if (data?.result && Array.isArray(data.result)) {
        setGroups(data.result);
      } else if (data?.output || data?.data?.output) {
        // Old text format — fallback to name-only list
        const outputText = data?.output || data?.data?.output;
        const lines = String(outputText).split('\n').filter((l: string) => l.trim());
        setGroups(lines.map((line: string) => ({ sAMAccountName: line.trim(), cn: line.trim() })));
      } else {
        setGroups([]);
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedLoad')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { loadGroups(); }, [loadGroups]);

  const showMembers = useCallback(async (groupname: string) => {
    setSelectedGroup(groupname);
    setMembersDialogOpen(true);
    setMembers([]);
    try {
      const response = await api.get(`/groups/${encodeURIComponent(groupname)}/members`);
      const data = response.data;
      setMembers(parseMemberList(data));
    } catch {
      toast.error(safeToastMessage(undefined, t('groups.failedMembers')));
    }
  }, [t]);

  const showGroupDetails = useCallback((groupname: string) => {
    setSelectedGroup(groupname);
    setDetailsDialogOpen(true);
    // Find the group from already-loaded data by sAMAccountName or cn
    const found = groups.find(g =>
      g.sAMAccountName === groupname || g.cn === groupname
    );
    if (found) {
      setGroupDetail(decodeLdapObject(found as Record<string, unknown>) as GroupLdapObject);
    } else {
      setGroupDetail(null);
    }
  }, [groups]);

  const createGroup = useCallback(async () => {
    try {
      await api.post('/groups/', newGroup);
      toast.success(`${t('groups.groupCreated')}: ${newGroup.groupname}`);
      setCreateDialogOpen(false);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedCreate')));
    }
  }, [newGroup, t]);

  const addMembers = useCallback(async () => {
    if (!selectedGroup || !addMembersInput) return;
    try {
      const memberList = addMembersInput.split(',').map(m => m.trim()).filter(Boolean);
      await api.post(`/groups/${encodeURIComponent(selectedGroup)}/members`, {
        members: memberList,
      });
      toast.success(`${t('groups.membersAdded')}: ${selectedGroup}`);
      setAddMembersInput('');
      showMembers(selectedGroup);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedAddMembers')));
    }
  }, [selectedGroup, addMembersInput, showMembers, t]);

  // Open edit dialog for a group
  const openEditDialog = useCallback(async (groupname: string) => {
    setEditGroupName(groupname);
    setEditAddMembersInput('');
    setEditNewParentDn('');
    setEditCurrentMembers([]);
    setEditDialogOpen(true);

    // Load current members
    try {
      const response = await api.get(`/groups/${encodeURIComponent(groupname)}/members`);
      const data = response.data;
      setEditCurrentMembers(parseMemberList(data));
    } catch {
      // Silently fail — members will be empty
    }
  }, []);

  // Edit group: add members
  const handleEditAddMembers = useCallback(async () => {
    if (!editGroupName || !editAddMembersInput) return;
    setEditLoading(true);
    try {
      const memberList = editAddMembersInput.split(',').map(m => m.trim()).filter(Boolean);
      await api.post(`/groups/${encodeURIComponent(editGroupName)}/members`, {
        members: memberList,
      });
      toast.success(t('groups.membersAdded'));
      setEditAddMembersInput('');
      // Refresh member list
      try {
        const response = await api.get(`/groups/${encodeURIComponent(editGroupName)}/members`);
        const data = response.data;
        setEditCurrentMembers(parseMemberList(data));
      } catch { /* ignore */ }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedAddMembers')));
    } finally { setEditLoading(false); }
  }, [editGroupName, editAddMembersInput, t]);

  // Edit group: remove a member
  const handleEditRemoveMember = useCallback(async (member: string) => {
    if (!editGroupName) return;
    setEditLoading(true);
    try {
      await api.delete(`/groups/${encodeURIComponent(editGroupName)}/members`, {
        data: { members: [member] },
      });
      toast.success(t('groups.memberRemoved'));
      setEditCurrentMembers(prev => prev.filter(m => m !== member));
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedRemoveMember')));
    } finally { setEditLoading(false); }
  }, [editGroupName, t]);

  // Edit group: move
  const handleEditMove = useCallback(async () => {
    if (!editGroupName || !editNewParentDn) return;
    setEditLoading(true);
    try {
      await api.post(`/groups/${encodeURIComponent(editGroupName)}/move`, {
        new_parent_dn: editNewParentDn,
      });
      toast.success(t('groups.groupMoved'));
      setEditNewParentDn('');
      setEditDialogOpen(false);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('groups.failedMove')));
    } finally { setEditLoading(false); }
  }, [editGroupName, editNewParentDn, loadGroups, t]);

  const filteredGroups = groups.filter(g => {
    if (!searchQuery) return true;
    const name = g.sAMAccountName || g.cn || '';
    const desc = Array.isArray(g.description) ? g.description.join(' ') : (g.description || '');
    return name.toLowerCase().includes(searchQuery.toLowerCase()) ||
           desc.toLowerCase().includes(searchQuery.toLowerCase());
  });

  // Get display name for a group
  const getGroupName = (g: GroupLdapObject): string => {
    return g.sAMAccountName || g.cn || '';
  };

  // Get description for a group
  const getGroupDesc = (g: GroupLdapObject): string => {
    if (Array.isArray(g.description)) return g.description.join(', ');
    return g.description || '';
  };

  const visibleColCount = colConfig.filter(c => c.visible).length;

  return (
    <RequirePermission permission="group.list">
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex items-center gap-2">
          <RequirePermission permission="group.create">
            <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                  <FolderPlus className="w-4 h-4 mr-1" />
                  {t('groups.createGroup')}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('groups.createGroup')}</DialogTitle>
                  <DialogDescription className="sr-only">{t('groups.createGroup')}</DialogDescription>
                </DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('groups.groupname')} *</Label>
                    <Input value={newGroup.groupname} onChange={(e) => setNewGroup(p => ({ ...p, groupname: e.target.value }))} className="h-8" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('common.description')}</Label>
                    <Input value={newGroup.description} onChange={(e) => setNewGroup(p => ({ ...p, description: e.target.value }))} className="h-8" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t('groups.groupScope')}</Label>
                      <Select value={newGroup.group_scope} onValueChange={(v) => setNewGroup(p => ({ ...p, group_scope: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="DomainLocal">Domain Local</SelectItem>
                          <SelectItem value="Global">Global</SelectItem>
                          <SelectItem value="Universal">Universal</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t('groups.groupType')}</Label>
                      <Select value={newGroup.group_type} onValueChange={(v) => setNewGroup(p => ({ ...p, group_type: v }))}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Security">Security</SelectItem>
                          <SelectItem value="Distribution">Distribution</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <Button onClick={createGroup} disabled={!newGroup.groupname} className="w-full">{t('groups.createGroup')}</Button>
                </div>
              </DialogContent>
            </Dialog>
          </RequirePermission>

          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('groups.searchGroups')}
              className="h-8 text-sm pl-8"
            />
          </div>

          <div className="flex-1" />

          <ColumnCustomizer
            entityType="groups"
            columns={colConfig}
            onColumnsChange={setColConfig}
            dataKeys={groupDataKeys}
          />

          <Button variant="outline" size="sm" onClick={loadGroups} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </Button>
        </div>

        {/* Groups table */}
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
                  {isColumnVisible('sAMAccountName') && <TableHead style={{ width: getColumnWidth('sAMAccountName') || undefined }} className="relative">
                    {t('groups.groupname')}
                    <ResizeHandle onResize={(d) => setColumnWidth('sAMAccountName', (getColumnWidth('sAMAccountName') || 150) + d)} />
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
                  <TableRow><TableCell colSpan={visibleColCount} className="text-center py-8"><Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" /></TableCell></TableRow>
                ) : filteredGroups.length === 0 ? (
                  <TableRow><TableCell colSpan={visibleColCount} className="text-center py-8 text-muted-foreground">{t('common.noData')}</TableCell></TableRow>
                ) : (
                  filteredGroups.map((group, i) => {
                    const name = getGroupName(group);
                    const desc = getGroupDesc(group);
                    return (
                      <TableRow key={i} className="group">
                        {isColumnVisible('#') && <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>}
                        {isColumnVisible('sAMAccountName') && (
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <Shield className="w-4 h-4 text-blue-400 flex-shrink-0" />
                              <span className="font-medium truncate max-w-[200px]" title={name}>{name}</span>
                            </div>
                          </TableCell>
                        )}
                        {isColumnVisible('description') && (
                          <TableCell className="text-sm text-muted-foreground">
                            <span className="truncate max-w-[300px] block" title={desc}>{desc}</span>
                          </TableCell>
                        )}
                        {extraVisibleColumns.map(col => (
                          <TableCell key={col.key} className="text-xs">
                            <span className="truncate max-w-[150px] block">
                              {group[col.key] !== undefined ? (Array.isArray(group[col.key]) ? (group[col.key] as unknown[]).join(', ') : String(group[col.key])) : ''}
                            </span>
                          </TableCell>
                        ))}
                        {isColumnVisible('actions') && (
                          <TableCell>
                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                              <RequirePermission permission="group.list">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showGroupDetails(name)} title={t('common.show')}>
                                  <Eye className="w-3 h-3" />
                                </Button>
                              </RequirePermission>
                              <RequirePermission permission="group.listmembers">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => openEditDialog(name)} title={t('common.edit')}>
                                  <PenLine className="w-3 h-3 text-blue-400" />
                                </Button>
                              </RequirePermission>
                              <RequirePermission permission="group.listmembers">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showMembers(name)} title={t('groups.members')}>
                                  <Users className="w-3 h-3" />
                                </Button>
                              </RequirePermission>
                              <RequirePermission permission="group.delete">
                                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={async () => {
                                  if (!confirm(`${t('groups.confirmDelete')}: ${name}?`)) return;
                                  try { await api.delete(`/groups/${encodeURIComponent(name)}`); toast.success(`${t('groups.groupDeleted')}: ${name}`); }
                                  catch (err: unknown) { const error = err as { response?: { data?: { detail?: string; message?: string } } }; toast.error(safeToastMessage(error?.response?.data?.detail || error?.message, t('common.error'))); }
                                }}>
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

        {/* Members dialog */}
        <Dialog open={membersDialogOpen} onOpenChange={setMembersDialogOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Users className="w-4 h-4" />
                {t('groups.members')}: {selectedGroup}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('groups.members')}: {selectedGroup}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <RequirePermission permission="group.addmembers">
                <div className="flex gap-2">
                  <Input
                    value={addMembersInput}
                    onChange={(e) => setAddMembersInput(e.target.value)}
                    placeholder="user1, user2, user3"
                    className="h-8 text-sm"
                  />
                  <Button size="sm" onClick={addMembers}>
                    <UserPlus className="w-4 h-4" />
                  </Button>
                </div>
              </RequirePermission>
              <ScrollArea className="max-h-64">
                <div className="space-y-1">
                  {members.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">{t('common.noData')}</p>
                  ) : (
                    members.map((member, i) => (
                      <div key={i} className="flex items-center justify-between py-1 px-2 rounded hover:bg-accent text-sm">
                        <span className="truncate">{member}</span>
                        <RequirePermission permission="group.removemembers">
                          <Button variant="ghost" size="icon" className="h-6 w-6 flex-shrink-0" onClick={async () => {
                            try {
                              await api.delete(`/groups/${encodeURIComponent(selectedGroup || '')}/members`, { data: { members: [member] } });
                              toast.success(`${member} ${t('groups.memberRemoved')}`);
                              if (selectedGroup) showMembers(selectedGroup);
                            } catch { toast.error(safeToastMessage(undefined, t('groups.failedRemoveMember'))); }
                          }}>
                            <UserMinus className="w-3 h-3 text-red-400" />
                          </Button>
                        </RequirePermission>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            </div>
          </DialogContent>
        </Dialog>

        {/* Group Details dialog */}
        <Dialog open={detailsDialogOpen} onOpenChange={setDetailsDialogOpen}>
          <DialogContent className="max-w-2xl max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-400" />
                {selectedGroup}
              </DialogTitle>
              <DialogDescription className="sr-only">{selectedGroup}</DialogDescription>
            </DialogHeader>
            {groupDetail ? (
              <ScrollArea className="max-h-[65vh]">
                <AttributeViewer
                  entityType="groups"
                  data={groupDetail as Record<string, unknown>}
                  keyInfoKeys={['cn', 'sAMAccountName', 'description', 'groupType', 'status']}
                  showCustomize={true}
                />
              </ScrollArea>
            ) : (
              <p className="text-sm text-muted-foreground py-4">{t('common.noData')}</p>
            )}
          </DialogContent>
        </Dialog>

        {/* Edit Group Dialog */}
        <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
          <DialogContent className="max-w-lg max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <PenLine className="w-4 h-4 text-blue-400" />
                {t('groups.editGroup')}: {editGroupName}
              </DialogTitle>
              <DialogDescription className="sr-only">{t('groups.editGroup')}: {editGroupName}</DialogDescription>
            </DialogHeader>
            <ScrollArea className="max-h-[70vh]">
              <Tabs defaultValue="members" className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="members">{t('groups.members')}</TabsTrigger>
                  <TabsTrigger value="move">{t('groups.moveGroup')}</TabsTrigger>
                </TabsList>

                {/* Members Tab */}
                <TabsContent value="members" className="space-y-3 mt-3">
                  <div className="flex gap-2">
                    <Input
                      value={editAddMembersInput}
                      onChange={(e) => setEditAddMembersInput(e.target.value)}
                      placeholder="user1, user2, user3"
                      className="h-8 text-sm"
                    />
                    <Button size="sm" onClick={handleEditAddMembers} disabled={!editAddMembersInput || editLoading}>
                      {editLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                    </Button>
                  </div>
                  <ScrollArea className="max-h-48">
                    <div className="space-y-1">
                      {editCurrentMembers.length === 0 ? (
                        <p className="text-sm text-muted-foreground text-center py-4">{t('common.noData')}</p>
                      ) : (
                        editCurrentMembers.map((member, i) => (
                          <div key={i} className="flex items-center justify-between py-1 px-2 rounded hover:bg-accent text-sm">
                            <span className="truncate">{member}</span>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 flex-shrink-0"
                              onClick={() => handleEditRemoveMember(member)}
                              disabled={editLoading}
                            >
                              <UserMinus className="w-3 h-3 text-red-400" />
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  </ScrollArea>
                </TabsContent>

                {/* Move Tab */}
                <TabsContent value="move" className="space-y-3 mt-3">
                  <div className="space-y-1">
                    <Label className="text-xs">{t('groups.newParentDN')} *</Label>
                    <Input
                      value={editNewParentDn}
                      onChange={(e) => setEditNewParentDn(e.target.value)}
                      className="h-8 text-sm"
                      autoComplete="off"
                      placeholder="OU=Groups,DC=example,DC=com"
                    />
                  </div>
                  <Button
                    onClick={handleEditMove}
                    disabled={!editNewParentDn || editLoading}
                    className="w-full"
                  >
                    {editLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <FolderInput className="w-4 h-4 mr-1" />}
                    {t('groups.moveGroup')}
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
