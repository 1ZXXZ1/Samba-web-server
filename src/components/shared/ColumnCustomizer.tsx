'use client';

import React, { useState, useMemo, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Settings2, Plus, X, Search, GripVertical, ArrowUp, ArrowDown } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export interface ColumnDef {
  key: string;        // attribute key
  label: string;      // display label
  visible: boolean;   // whether column is visible
  removable?: boolean; // whether column can be removed (default columns are not)
  width?: number;     // column width in pixels (for resizable columns)
}

function getStorageKey(entityType: string): string {
  return `samba-cols-${entityType}`;
}

function loadColumnPrefs(entityType: string, defaultColumns: ColumnDef[]): ColumnDef[] {
  try {
    const stored = localStorage.getItem(getStorageKey(entityType));
    if (stored) {
      const parsed = JSON.parse(stored) as { columns?: ColumnDef[] };
      if (parsed?.columns && Array.isArray(parsed.columns)) {
        const storedMap = new Map<string, ColumnDef>(parsed.columns.map((c) => [c.key, c]));
        // Start with defaults, overlay stored visibility and width and order
        const merged: ColumnDef[] = [];
        // First add items in stored order if they exist in defaults or are extra
        for (const sc of parsed.columns) {
          const dc = defaultColumns.find(d => d.key === sc.key);
          if (dc) {
            merged.push({ ...dc, visible: sc.visible ?? dc.visible, width: sc.width ?? dc.width });
          } else {
            merged.push({ key: sc.key, label: sc.label || sc.key, visible: sc.visible ?? true, removable: true, width: sc.width });
          }
        }
        // Add any default columns that weren't in storage
        for (const dc of defaultColumns) {
          if (!merged.find(m => m.key === dc.key)) {
            merged.push(dc);
          }
        }
        return merged;
      }
    }
  } catch { /* ignore */ }
  return defaultColumns;
}

function saveColumnPrefs(entityType: string, columns: ColumnDef[]) {
  try {
    localStorage.setItem(getStorageKey(entityType), JSON.stringify({
      columns: columns.map(c => ({ key: c.key, label: c.label, visible: c.visible, removable: c.removable, width: c.width })),
    }));
  } catch { /* ignore */ }
}

interface ColumnCustomizerProps {
  entityType: string;
  columns: ColumnDef[];
  onColumnsChange: (columns: ColumnDef[]) => void;
  dataKeys?: string[];  // All available keys from data for discovering new columns
}

export default function ColumnCustomizer({
  entityType,
  columns,
  onColumnsChange,
  dataKeys = [],
}: ColumnCustomizerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [addInput, setAddInput] = useState('');

  // Keys from data that aren't in columns yet
  const availableKeys = useMemo(() => {
    const existingKeys = new Set(columns.map(c => c.key));
    return dataKeys.filter(k => !existingKeys.has(k) && k !== '__typename');
  }, [columns, dataKeys]);

  const filteredAvailableKeys = useMemo(() => {
    if (!search) return availableKeys;
    return availableKeys.filter(k => k.toLowerCase().includes(search.toLowerCase()));
  }, [availableKeys, search]);

  const filteredColumns = useMemo(() => {
    if (!search) return columns;
    return columns.filter(c => c.label.toLowerCase().includes(search.toLowerCase()) || c.key.toLowerCase().includes(search.toLowerCase()));
  }, [columns, search]);

  const toggleColumn = (key: string) => {
    const updated = columns.map(c =>
      c.key === key ? { ...c, visible: !c.visible } : c
    );
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  const addColumn = (key: string) => {
    if (columns.some(c => c.key === key)) return;
    const updated = [...columns, { key, label: key, visible: true, removable: true }];
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  const removeColumn = (key: string) => {
    const updated = columns.filter(c => c.key !== key);
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  const addCustomColumn = () => {
    const key = addInput.trim();
    if (!key || columns.some(c => c.key === key)) return;
    addColumn(key);
    setAddInput('');
  };

  const showAll = () => {
    const updated = columns.map(c => ({ ...c, visible: true }));
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  const hideAllExtras = () => {
    const updated = columns.map(c => ({ ...c, visible: !c.removable }));
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  // Move column up/down for reordering
  const moveColumn = (key: string, direction: 'up' | 'down') => {
    const idx = columns.findIndex(c => c.key === key);
    if (idx < 0) return;
    const newIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (newIdx < 0 || newIdx >= columns.length) return;
    const updated = [...columns];
    const temp = updated[idx];
    updated[idx] = updated[newIdx];
    updated[newIdx] = temp;
    onColumnsChange(updated);
    saveColumnPrefs(entityType, updated);
  };

  return (
    <>
      <Button variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={() => setOpen(true)}>
        <Settings2 className="w-3.5 h-3.5" />
        {t('customizer.button', 'Настроить')}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md max-h-[85vh] p-0 overflow-hidden">
          <DialogHeader className="p-4 pb-2">
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Settings2 className="w-4 h-4" />
              {t('customizer.title', 'Настройка столбцов')}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t('customizer.title', 'Настройка столбцов')}
            </DialogDescription>
          </DialogHeader>
          <div className="px-4 pb-2 space-y-2">
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="text-[10px] h-6 flex-1" onClick={showAll}>
                {t('customizer.showAll', 'Показать все')}
              </Button>
              <Button variant="outline" size="sm" className="text-[10px] h-6 flex-1" onClick={hideAllExtras}>
                {t('customizer.hideAll', 'Скрыть все')}
              </Button>
            </div>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('customizer.search', 'Поиск столбцов...')}
                className="h-7 text-xs pl-7"
              />
            </div>
          </div>
          <ScrollArea className="max-h-[50vh]">
            <div className="px-4 pb-2 space-y-0.5">
              {filteredColumns.map((col, idx) => (
                <div key={col.key} className="flex items-center gap-1.5 py-1 px-2 rounded hover:bg-accent group">
                  <div className="flex flex-col gap-0 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      className="h-3 w-3 flex items-center justify-center hover:text-foreground text-muted-foreground"
                      onClick={() => moveColumn(col.key, 'up')}
                      disabled={idx === 0}
                    >
                      <ArrowUp className="w-2.5 h-2.5" />
                    </button>
                    <button
                      className="h-3 w-3 flex items-center justify-center hover:text-foreground text-muted-foreground"
                      onClick={() => moveColumn(col.key, 'down')}
                      disabled={idx === filteredColumns.length - 1}
                    >
                      <ArrowDown className="w-2.5 h-2.5" />
                    </button>
                  </div>
                  <Checkbox
                    checked={col.visible}
                    onCheckedChange={() => toggleColumn(col.key)}
                    className="h-3.5 w-3.5"
                  />
                  <Label className="text-xs cursor-pointer flex-1 font-mono truncate">{col.label}</Label>
                  {col.removable && (
                    <Button variant="ghost" size="icon" className="h-4 w-4 opacity-0 group-hover:opacity-100" onClick={() => removeColumn(col.key)}>
                      <X className="w-2.5 h-2.5 text-red-400" />
                    </Button>
                  )}
                </div>
              ))}
              {filteredAvailableKeys.length > 0 && (
                <>
                  <div className="text-[10px] text-muted-foreground uppercase mt-2 mb-1 px-2">
                    {t('customizer.available', 'Доступные из данных')} ({filteredAvailableKeys.length})
                  </div>
                  {filteredAvailableKeys.slice(0, 30).map(key => (
                    <div key={key} className="flex items-center gap-2 py-1 px-2 rounded hover:bg-accent">
                      <Button variant="ghost" size="sm" className="h-5 text-[10px] gap-1 font-mono" onClick={() => addColumn(key)}>
                        <Plus className="w-2.5 h-2.5" />
                        {key}
                      </Button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </ScrollArea>
          <div className="p-4 pt-2 border-t">
            <div className="flex gap-2">
              <Input
                value={addInput}
                onChange={(e) => setAddInput(e.target.value)}
                placeholder={t('customizer.addColumn', 'Добавить столбец...')}
                className="h-7 text-xs"
                onKeyDown={(e) => { if (e.key === 'Enter') addCustomColumn(); }}
              />
              <Button size="sm" className="h-7" onClick={addCustomColumn} disabled={!addInput.trim()}>
                <Plus className="w-3 h-3" />
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// Hook for managing column config with localStorage persistence
export function useColumnConfig(entityType: string, defaultColumns: ColumnDef[]) {
  const [columns, setColumns] = useState<ColumnDef[]>(() => loadColumnPrefs(entityType, defaultColumns));

  const visibleColumnKeys = useMemo(() =>
    new Set(columns.filter(c => c.visible).map(c => c.key)),
    [columns]
  );

  const isColumnVisible = useCallback((key: string) => visibleColumnKeys.has(key), [visibleColumnKeys]);

  // Get extra (non-default) visible columns for rendering at the end of the table
  const extraVisibleColumns = useMemo(() =>
    columns.filter(c => c.visible && c.removable),
    [columns]
  );

  // Get width for a column key
  const getColumnWidth = useCallback((key: string): number | undefined => {
    const col = columns.find(c => c.key === key);
    return col?.width;
  }, [columns]);

  // Set width for a column key
  const setColumnWidth = useCallback((key: string, width: number) => {
    setColumns(prev => {
      const updated = prev.map(c => c.key === key ? { ...c, width } : c);
      saveColumnPrefs(entityType, updated);
      return updated;
    });
  }, [entityType]);

  return { columns, setColumns, visibleColumnKeys, isColumnVisible, extraVisibleColumns, getColumnWidth, setColumnWidth };
}
