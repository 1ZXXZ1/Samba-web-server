'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { RequirePermission } from '@/components/permissions/RequirePermission';
import api from '@/lib/api';
import AttributeViewer from '@/components/shared/AttributeViewer';
import ColumnCustomizer, { useColumnConfig, type ColumnDef } from '@/components/shared/ColumnCustomizer';
import { ResizeHandle } from '@/components/shared/ResizableTable';
import {
  Phone, Trash2, Eye, Search, RefreshCw, Plus, Loader2,
  FolderInput, PenLine, Mail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { safeToastMessage } from '@/lib/parsers';

interface ContactLdapObject {
  dn?: string;
  cn?: string;
  mail?: string | string[];
  telephoneNumber?: string | string[];
  description?: string | string[];
  objectClass?: string | string[];
  [key: string]: unknown;
}

export default function ContactsPage() {
  const { t } = useTranslation();
  const [contacts, setContacts] = useState<ContactLdapObject[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContact, setSelectedContact] = useState<string | null>(null);
  const [contactDetails, setContactDetails] = useState<ContactLdapObject | null>(null);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  const [renameContactName, setRenameContactName] = useState<string>('');
  const [moveContactName, setMoveContactName] = useState<string>('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState('');
  const [renameValue, setRenameValue] = useState('');
  const [newContact, setNewContact] = useState({
    contactname: '', contactou: '', surname: '', given_name: '',
    display_name: '', mail_address: '', telephone_number: '', description: '',
  });

  const defaultColumns: ColumnDef[] = [
    { key: '#', label: '#', visible: true, removable: false },
    { key: 'cn', label: t('contacts.name'), visible: true },
    { key: 'mail', label: t('contacts.email'), visible: true },
    { key: 'telephoneNumber', label: t('contacts.phone'), visible: true },
    { key: 'description', label: t('common.description'), visible: true },
    { key: 'actions', label: t('common.actions'), visible: true, removable: false },
  ];
  const { columns: colConfig, setColumns: setColConfig, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth } = useColumnConfig('contacts', defaultColumns);

  const contactDataKeys = useMemo(() => {
    const keySet = new Set<string>();
    contacts.forEach(c => Object.keys(c).forEach(k => keySet.add(k)));
    return [...keySet].sort();
  }, [contacts]);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      // Try /contacts/full first (returns full LDAP objects)
      let response;
      try {
        response = await api.get('/contacts/full');
      } catch {
        // Fallback to old endpoint
        response = await api.get('/contacts/');
      }
      const data = response.data;

      // Handle {status: "ok", contacts: [...]} format
      if (data?.contacts && Array.isArray(data.contacts)) {
        setContacts(data.contacts);
      } else if (Array.isArray(data)) {
        setContacts(data);
      } else if (data?.data && Array.isArray(data.data)) {
        setContacts(data.data);
      } else if (data?.result && Array.isArray(data.result)) {
        setContacts(data.result);
      } else if (data?.output || data?.data?.output) {
        // Old text format — fallback to name-only list
        const outputText = data?.output || data?.data?.output;
        const lines = String(outputText).split('\n').filter((l: string) => l.trim());
        setContacts(lines.map((line: string) => ({ cn: line.trim() })));
      } else {
        setContacts([]);
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('contacts.failedLoad')));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadContacts(); }, [loadContacts]);

  const showContact = useCallback((name: string) => {
    setSelectedContact(name);
    setDetailDialogOpen(true);
    // Find the contact from already-loaded data by cn
    const found = contacts.find(c => c.cn === name);
    setContactDetails(found || null);
  }, [contacts]);

  const createContact = useCallback(async () => {
    try {
      const body: Record<string, string> = {};
      if (newContact.contactname) body.contactname = newContact.contactname;
      if (newContact.contactou) body.contactou = newContact.contactou;
      if (newContact.surname) body.surname = newContact.surname;
      if (newContact.given_name) body.given_name = newContact.given_name;
      if (newContact.display_name) body.display_name = newContact.display_name;
      if (newContact.mail_address) body.mail_address = newContact.mail_address;
      if (newContact.telephone_number) body.telephone_number = newContact.telephone_number;
      if (newContact.description) body.description = newContact.description;
      await api.post('/contacts/', body);
      toast.success(t('contacts.contactCreated'));
      setCreateDialogOpen(false);
      setNewContact({
        contactname: '', contactou: '', surname: '', given_name: '',
        display_name: '', mail_address: '', telephone_number: '', description: '',
      });
      loadContacts();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('contacts.failedCreate')));
    }
  }, [newContact, loadContacts]);

  const deleteContact = useCallback(async (name: string) => {
    if (!confirm(t('contacts.confirmDelete', { name }))) return;
    try {
      await api.delete(`/contacts/${encodeURIComponent(name)}`);
      toast.success(t('contacts.contactDeleted'));
      loadContacts();
      if (selectedContact === name) { setSelectedContact(null); setDetailDialogOpen(false); }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('contacts.failedDelete')));
    }
  }, [loadContacts, selectedContact]);

  const moveContact = useCallback(async () => {
    if (!moveContactName || !moveTarget) return;
    try {
      await api.post(`/contacts/${encodeURIComponent(moveContactName)}/move`, { new_parent_dn: moveTarget });
      toast.success(`Contact moved to ${moveTarget}`);
      setMoveDialogOpen(false);
      setMoveTarget('');
      setMoveContactName('');
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('contacts.failedMove')));
    }
  }, [moveTarget]);

  const renameContact = useCallback(async () => {
    if (!renameContactName || !renameValue) return;
    try {
      await api.post(`/contacts/${encodeURIComponent(renameContactName)}/rename`, { new_name: renameValue });
      toast.success(`Contact renamed to ${renameValue}`);
      setRenameDialogOpen(false);
      setRenameValue('');
      setRenameContactName('');
      loadContacts();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string; message?: string } }; message?: string };
      toast.error(safeToastMessage(error?.response?.data?.detail || error?.response?.data?.message || error?.message, t('contacts.failedRename')));
    }
  }, [renameValue, loadContacts]);

  const filteredContacts = contacts.filter(c => {
    if (!searchQuery) return true;
    const name = c.cn || '';
    const email = getContactMail(c);
    const phone = getContactPhone(c);
    const desc = getContactDesc(c);
    return name.toLowerCase().includes(searchQuery.toLowerCase()) ||
           email.toLowerCase().includes(searchQuery.toLowerCase()) ||
           phone.toLowerCase().includes(searchQuery.toLowerCase()) ||
           desc.toLowerCase().includes(searchQuery.toLowerCase());
  });

  // Helper to get contact display values
  const getContactMail = (c: ContactLdapObject): string => {
    if (Array.isArray(c.mail)) return c.mail.join(', ');
    return c.mail || '';
  };

  const getContactPhone = (c: ContactLdapObject): string => {
    if (Array.isArray(c.telephoneNumber)) return c.telephoneNumber.join(', ');
    return c.telephoneNumber || '';
  };

  const getContactDesc = (c: ContactLdapObject): string => {
    if (Array.isArray(c.description)) return c.description.join(', ');
    return c.description || '';
  };

  const visibleColCount = colConfig.filter(c => c.visible).length;

  return (
    <RequirePermission permission="contact.list">
      <div className="space-y-4">
        {/* Toolbar */}
        <div className="flex items-center gap-2 flex-wrap">
          <RequirePermission permission="contact.create">
            <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700">
                  <Plus className="w-4 h-4 mr-1" />
                  {t('contacts.createContact')}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>{t('contacts.createContact')}</DialogTitle>
                </DialogHeader>
                <div className="grid gap-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.contactname')} *</Label>
                      <Input value={newContact.contactname} onChange={(e) => setNewContact(p => ({ ...p, contactname: e.target.value }))} className="h-8 text-sm" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.contactOU')}</Label>
                      <Input value={newContact.contactou} onChange={(e) => setNewContact(p => ({ ...p, contactou: e.target.value }))} className="h-8 text-sm" placeholder="OU=Contacts,DC=example,DC=com" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.givenName')}</Label>
                      <Input value={newContact.given_name} onChange={(e) => setNewContact(p => ({ ...p, given_name: e.target.value }))} className="h-8 text-sm" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.surname')}</Label>
                      <Input value={newContact.surname} onChange={(e) => setNewContact(p => ({ ...p, surname: e.target.value }))} className="h-8 text-sm" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('contacts.displayName')}</Label>
                    <Input value={newContact.display_name} onChange={(e) => setNewContact(p => ({ ...p, display_name: e.target.value }))} className="h-8 text-sm" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.email')}</Label>
                      <Input value={newContact.mail_address} onChange={(e) => setNewContact(p => ({ ...p, mail_address: e.target.value }))} className="h-8 text-sm" type="email" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">{t('contacts.phone')}</Label>
                      <Input value={newContact.telephone_number} onChange={(e) => setNewContact(p => ({ ...p, telephone_number: e.target.value }))} className="h-8 text-sm" type="tel" />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">{t('common.description')}</Label>
                    <Input value={newContact.description} onChange={(e) => setNewContact(p => ({ ...p, description: e.target.value }))} className="h-8 text-sm" />
                  </div>
                  <Button onClick={createContact} disabled={!newContact.contactname} className="w-full">
                    {t('contacts.createContact')}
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
              placeholder={t('contacts.searchContacts')}
              className="h-8 text-sm pl-8"
            />
          </div>

          <div className="flex-1" />

          <ColumnCustomizer
            entityType="contacts"
            columns={colConfig}
            onColumnsChange={setColConfig}
            dataKeys={contactDataKeys}
          />

          <Button variant="outline" size="sm" onClick={loadContacts} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </Button>
        </div>

        {/* Contacts table */}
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
                      {t('contacts.name')}
                      <ResizeHandle onResize={(d) => setColumnWidth('cn', (getColumnWidth('cn') || 150) + d)} />
                    </TableHead>}
                    {isColumnVisible('mail') && <TableHead style={{ width: getColumnWidth('mail') || undefined }} className="relative">
                      {t('contacts.email')}
                      <ResizeHandle onResize={(d) => setColumnWidth('mail', (getColumnWidth('mail') || 150) + d)} />
                    </TableHead>}
                    {isColumnVisible('telephoneNumber') && <TableHead style={{ width: getColumnWidth('telephoneNumber') || undefined }} className="relative">
                      {t('contacts.phone')}
                      <ResizeHandle onResize={(d) => setColumnWidth('telephoneNumber', (getColumnWidth('telephoneNumber') || 150) + d)} />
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
                  ) : filteredContacts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={visibleColCount} className="text-center py-8 text-muted-foreground">
                        {t('common.noData')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredContacts.map((contact, i) => {
                      const name = contact.cn || '';
                      const email = getContactMail(contact);
                      const phone = getContactPhone(contact);
                      const description = getContactDesc(contact);
                      return (
                        <TableRow key={i} className="group">
                          {isColumnVisible('#') && (
                            <TableCell className="text-xs text-muted-foreground">{i + 1}</TableCell>
                          )}
                          {isColumnVisible('cn') && (
                            <TableCell>
                              <div className="flex items-center gap-2">
                                <Phone className="w-4 h-4 text-violet-400" />
                                <span className="font-medium truncate max-w-[200px]" title={name}>{name}</span>
                              </div>
                            </TableCell>
                          )}
                          {isColumnVisible('mail') && (
                            <TableCell className="text-sm">
                              {email ? (
                                <div className="flex items-center gap-1">
                                  <Mail className="w-3 h-3 text-muted-foreground" />
                                  <span className="truncate max-w-[150px]">{email}</span>
                                </div>
                              ) : ''}
                            </TableCell>
                          )}
                          {isColumnVisible('telephoneNumber') && (
                            <TableCell className="text-sm">
                              {phone ? (
                                <div className="flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-muted-foreground" />
                                  <span>{phone}</span>
                                </div>
                              ) : ''}
                            </TableCell>
                          )}
                          {isColumnVisible('description') && (
                            <TableCell className="text-sm text-muted-foreground max-w-[200px] truncate">{description}</TableCell>
                          )}
                          {extraVisibleColumns.map(col => (
                            <TableCell key={col.key} className="text-xs">
                              <span className="truncate max-w-[150px] block">
                                {contact[col.key as keyof ContactLdapObject] !== undefined ? (Array.isArray(contact[col.key as keyof ContactLdapObject]) ? (contact[col.key as keyof ContactLdapObject] as unknown[]).join(', ') : String(contact[col.key as keyof ContactLdapObject])) : ''}
                              </span>
                            </TableCell>
                          ))}
                          {isColumnVisible('actions') && (
                            <TableCell>
                              <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <RequirePermission permission="contact.list">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => showContact(name)}>
                                    <Eye className="w-3 h-3" />
                                  </Button>
                                </RequirePermission>
                                <RequirePermission permission="contact.list">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setRenameContactName(name); setRenameValue(name); setRenameDialogOpen(true); }}>
                                    <PenLine className="w-3 h-3" />
                                  </Button>
                                </RequirePermission>
                                <RequirePermission permission="contact.list">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setMoveContactName(name); setMoveTarget(''); setMoveDialogOpen(true); }}>
                                    <FolderInput className="w-3 h-3" />
                                  </Button>
                                </RequirePermission>
                                <RequirePermission permission="contact.delete">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => deleteContact(name)}>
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

        {/* Contact Details Dialog */}
        <Dialog open={detailDialogOpen} onOpenChange={(open) => { setDetailDialogOpen(open); if (!open) setSelectedContact(null); }}>
          <DialogContent className="max-w-2xl max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-violet-400" />
                {selectedContact}
              </DialogTitle>
              <DialogDescription className="sr-only">{selectedContact}</DialogDescription>
            </DialogHeader>
            {contactDetails ? (
              <ScrollArea className="max-h-[65vh]">
                <AttributeViewer
                  entityType="contacts"
                  data={contactDetails as Record<string, unknown>}
                  keyInfoKeys={['cn', 'mail', 'telephoneNumber', 'description', 'displayName', 'status']}
                  showCustomize={true}
                />
              </ScrollArea>
            ) : (
              <div className="py-8 text-center">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-muted-foreground" />
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Move Contact Dialog */}
        <Dialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('contacts.moveContact')}</DialogTitle>
              <DialogDescription className="sr-only">{t('contacts.moveContact')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">{t('contacts.newParentDN')}: {moveContactName}</Label>
                <Input value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)} className="h-8 text-sm" placeholder="OU=Contacts,DC=example,DC=com" />
              </div>
              <Button onClick={moveContact} disabled={!moveTarget} className="w-full">{t('contacts.moveContact')}</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Rename Contact Dialog */}
        <Dialog open={renameDialogOpen} onOpenChange={setRenameDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('contacts.renameContact')}: {renameContactName}</DialogTitle>
              <DialogDescription className="sr-only">{t('contacts.renameContact')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">{t('contacts.newName')} *</Label>
                <Input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} className="h-8 text-sm" />
              </div>
              <Button onClick={renameContact} disabled={!renameValue} className="w-full">{t('contacts.renameContact')}</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </RequirePermission>
  );
}
