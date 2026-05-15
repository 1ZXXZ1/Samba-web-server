'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useETLStore } from '@/stores/etl-store';
import { aiAPI } from '@/lib/api-ai';
import type { AIChatMessage, AIAction, AIConfig, AIAgentStep, AIChatMode } from '@/types/ai';
import {
  Sparkles, Send, Loader2, ShieldCheck, ShieldOff,
  Trash2, ChevronDown, ChevronUp, Bot, User, Zap,
  Settings2, AlertCircle, CheckCircle2, XCircle, Info,
  X, Play, Wrench, Eye, EyeOff, ListChecks, Cpu, GripHorizontal,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import { AnimatePresence, motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// ─── AI Action Badge ──────────────────────────────────────────────────────
function ActionBadge({ action, t }: { action: AIAction; t: (key: string) => string }) {
  const typeColors: Record<string, string> = {
    add_api_node: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    connect_nodes: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
    set_param: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    remove_node: 'bg-red-500/20 text-red-400 border-red-500/30',
    info: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  };
  const typeLabels: Record<string, string> = {
    add_api_node: `+ ${t('ai.nodeAdded')}`,
    connect_nodes: t('ai.nodesConnected'),
    set_param: t('ai.paramSet'),
    remove_node: 'Remove',
    info: 'Info',
  };

  const payload = action.payload as Record<string, unknown>;
  const color = typeColors[action.type] || typeColors.info;
  const label = typeLabels[action.type] || action.type;

  let detail = '';
  if (action.type === 'add_api_node') {
    detail = `${(payload.method as string) || ''} ${(payload.path as string) || ''}`;
  } else if (action.type === 'connect_nodes') {
    detail = `${payload.from_node_id} → ${payload.to_node_id}`;
  } else if (action.type === 'set_param') {
    detail = `${payload.node_id}.${payload.param_name} = ${String(payload.param_value ?? '')}`;
  }

  return (
    <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] border ${color} font-mono`}>
      <span className="font-semibold">{label}</span>
      {detail && <span className="opacity-70 truncate max-w-[180px]">{detail}</span>}
    </div>
  );
}

// ─── Agent Step Card ────────────────────────────────────────────────────
function AgentStepCard({ step, t }: { step: AIAgentStep; t: (key: string) => string }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={`rounded border text-[10px] ${
      step.success
        ? 'border-emerald-500/20 bg-emerald-500/5'
        : 'border-red-500/20 bg-red-500/5'
    }`}>
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full px-2 py-1.5 flex items-center gap-1.5 text-left hover:bg-white/5 transition-colors"
      >
        {step.success ? (
          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
        ) : (
          <XCircle className="w-3 h-3 text-red-400 shrink-0" />
        )}
        <span className="font-semibold text-muted-foreground">#{step.step}</span>
        <span className="font-mono text-foreground truncate">{step.tool_name}</span>
        {step.tool_args.method && step.tool_args.path && (
          <span className="text-muted-foreground truncate">
            {String(step.tool_args.method)} {String(step.tool_args.path)}
          </span>
        )}
        <ChevronDown className={`w-3 h-3 ml-auto text-muted-foreground transition-transform shrink-0 ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="px-2 pb-2 space-y-1.5 border-t border-border/30">
          {step.tool_args && Object.keys(step.tool_args).length > 0 && (
            <div>
              <p className="text-muted-foreground font-medium mb-0.5">{t('ai.agentStepArgs')}:</p>
              <pre className="bg-background/50 rounded p-1.5 overflow-x-auto text-[9px] font-mono text-foreground/80 max-h-24">
                {JSON.stringify(step.tool_args, null, 2)}
              </pre>
            </div>
          )}
          <div>
            <p className="text-muted-foreground font-medium mb-0.5">{t('ai.agentStepResult')}:</p>
            <pre className="bg-background/50 rounded p-1.5 overflow-x-auto text-[9px] font-mono text-foreground/80 max-h-32 whitespace-pre-wrap break-words">
              {step.result_preview}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main AIAssistant Component ──────────────────────────────────────────
export default function AIAssistant() {
  const { t } = useTranslation();
  const steps = useETLStore((s) => s.steps);
  const applyAIActions = useETLStore((s) => s.applyAIActions);

  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<AIChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [safeMode, setSafeMode] = useState(true);
  const [loading, setLoading] = useState(false);
  const [aiConfig, setAiConfig] = useState<AIConfig | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [chatMode, setChatMode] = useState<AIChatMode>('agent');
  const [maxSteps, setMaxSteps] = useState(50);

  // ─── Draggable position state ──────────────────────────────────────
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragOffset = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Load AI config on first open
  useEffect(() => {
    if (isOpen && !aiConfig) {
      aiAPI.getConfig().then(setAiConfig).catch(() => {});
    }
  }, [isOpen, aiConfig]);

  // Auto-scroll chat
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Focus on input when opened
  useEffect(() => {
    if (isOpen && !isMinimized) {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isOpen, isMinimized]);

  // ─── Drag handlers ───────────────────────────────────────────────────
  const handleDragMouseDown = useCallback((e: React.MouseEvent) => {
    // Don't drag if clicking on a button inside the header
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    dragOffset.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
    setIsDragging(true);
  }, []);

  useEffect(() => {
    if (!isDragging) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newX = e.clientX - dragOffset.current.x;
      const newY = e.clientY - dragOffset.current.y;
      // Clamp to viewport
      const clampedX = Math.max(0, Math.min(window.innerWidth - 100, newX));
      const clampedY = Math.max(0, Math.min(window.innerHeight - 50, newY));
      setPanelPos({ x: clampedX, y: clampedY });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // ─── Send message ──────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const prompt = input.trim();
    if (!prompt || loading) return;

    const userMsg: AIChatMessage = {
      id: `msg_${Date.now()}_user`,
      role: 'user',
      content: prompt,
      timestamp: new Date().toISOString(),
      mode: chatMode,
    };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      if (chatMode === 'agent') {
        // ─── Agent mode ────────────────────────────────────────────
        const response = await aiAPI.sendAgentPrompt(prompt, steps, undefined, maxSteps);

        if (response.error) {
          const errMsg: AIChatMessage = {
            id: `msg_${Date.now()}_err`,
            role: 'system',
            content: response.error,
            timestamp: new Date().toISOString(),
            error: response.error,
            mode: 'agent',
          };
          setMessages(prev => [...prev, errMsg]);
          toast.error(response.error);
          return;
        }

        const aiMsg: AIChatMessage = {
          id: `msg_${Date.now()}_ai`,
          role: 'assistant',
          content: response.message || t('ai.noResponse'),
          timestamp: new Date().toISOString(),
          agentSteps: response.steps || [],
          totalSteps: response.total_steps,
          model_used: response.model_used,
          tokens_used: response.tokens_used,
          mode: 'agent',
        };
        setMessages(prev => [...prev, aiMsg]);

        // Summary message
        if (response.steps && response.steps.length > 0) {
          const successCount = response.steps.filter(s => s.success).length;
          const failCount = response.steps.length - successCount;
          const summaryMsg: AIChatMessage = {
            id: `msg_${Date.now()}_result`,
            role: 'system',
            content: t('ai.agentTotalSteps', { count: response.total_steps }) +
              (failCount > 0 ? ` (${failCount} ${t('ai.agentFailed').toLowerCase()})` : ''),
            timestamp: new Date().toISOString(),
            mode: 'agent',
          };
          setMessages(prev => [...prev, summaryMsg]);
          toast.success(t('ai.agentTotalSteps', { count: response.total_steps }));
        }
      } else {
        // ─── Assistant mode (constructor) ──────────────────────────
        const response = await aiAPI.sendPrompt(prompt, steps, safeMode);

        if (response.error) {
          const errMsg: AIChatMessage = {
            id: `msg_${Date.now()}_err`,
            role: 'system',
            content: response.error,
            timestamp: new Date().toISOString(),
            error: response.error,
            mode: 'assistant',
          };
          setMessages(prev => [...prev, errMsg]);
          toast.error(response.error);
          return;
        }

        const aiMsg: AIChatMessage = {
          id: `msg_${Date.now()}_ai`,
          role: 'assistant',
          content: response.message || t('ai.noResponse'),
          timestamp: new Date().toISOString(),
          actions: response.actions || [],
          model_used: response.model_used,
          tokens_used: response.tokens_used,
          mode: 'assistant',
        };
        setMessages(prev => [...prev, aiMsg]);

        // Apply actions and add result message
        if (response.actions && response.actions.length > 0) {
          applyAIActions(response.actions);
          toast.success(t('ai.actionsApplied', { count: response.actions.length }));

          const resultMsg: AIChatMessage = {
            id: `msg_${Date.now()}_result`,
            role: 'system',
            content: t('ai.resultApplied') + ` (${response.actions.length})`,
            timestamp: new Date().toISOString(),
            actions: response.actions,
            mode: 'assistant',
          };
          setMessages(prev => [...prev, resultMsg]);
        }
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { detail?: string } }; message?: string };
      const errMsg = error?.response?.data?.detail || error?.message || 'Network error';

      const sysMsg: AIChatMessage = {
        id: `msg_${Date.now()}_sys`,
        role: 'system',
        content: `${t('ai.error')}: ${errMsg}`,
        timestamp: new Date().toISOString(),
        error: errMsg,
        mode: chatMode,
      };
      setMessages(prev => [...prev, sysMsg]);
      toast.error(errMsg);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }, [input, loading, steps, safeMode, chatMode, maxSteps, applyAIActions, t]);

  // ─── Quick prompts ─────────────────────────────────────────────────────
  const quickPrompts = [
    { label: t('ai.quick.users'), prompt: 'показать всех пользователей' },
    { label: t('ai.quick.groups'), prompt: 'показать все группы' },
    { label: t('ai.quick.computers'), prompt: 'показать все компьютеры' },
    { label: t('ai.quick.createUser'), prompt: 'создать нового пользователя' },
    { label: t('ai.quick.dns'), prompt: 'показать DNS зоны' },
    { label: t('ai.quick.domain'), prompt: 'показать информацию о домене' },
  ];

  // ─── Clear chat ────────────────────────────────────────────────────────
  const handleClearChat = useCallback(() => {
    setMessages([]);
  }, []);

  // ─── Render agent steps ──────────────────────────────────────────────
  const renderAgentSteps = (agentSteps: AIAgentStep[]) => {
    const successCount = agentSteps.filter(s => s.success).length;
    const failCount = agentSteps.length - successCount;

    return (
      <div className="mt-2 space-y-1">
        <div className="flex items-center gap-1.5">
          <ListChecks className="w-3 h-3 text-blue-400" />
          <span className="text-[10px] text-muted-foreground font-medium">
            {t('ai.agentTotalSteps', { count: agentSteps.length })}
          </span>
          {successCount > 0 && (
            <Badge variant="outline" className="text-[9px] px-1 py-0 border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
              {successCount} OK
            </Badge>
          )}
          {failCount > 0 && (
            <Badge variant="outline" className="text-[9px] px-1 py-0 border-red-500/30 text-red-400 bg-red-500/10">
              {failCount} fail
            </Badge>
          )}
        </div>
        <div className="space-y-0.5 max-h-64 overflow-y-auto">
          {agentSteps.map((step) => (
            <AgentStepCard key={step.step} step={step} t={t} />
          ))}
        </div>
      </div>
    );
  };

  // ─── Render single message ─────────────────────────────────────────────
  const renderMessage = (msg: AIChatMessage) => {
    const isUser = msg.role === 'user';
    const isSystem = msg.role === 'system';
    const isResult = isSystem && ((msg.actions && msg.actions.length > 0) || (msg.agentSteps && msg.agentSteps.length > 0));
    const isAgent = msg.mode === 'agent';
    const isAssistant = msg.role === 'assistant';

    return (
      <div
        key={msg.id}
        className={`flex gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
      >
        {!isUser && (
          <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
            isResult
              ? 'bg-emerald-500/20 text-emerald-400'
              : isSystem && msg.error
                ? 'bg-red-500/20 text-red-400'
                : isAgent
                  ? 'bg-purple-500/20 text-purple-400'
                  : 'bg-blue-500/20 text-blue-400'
          }`}>
            {isResult ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : isSystem && msg.error ? (
              <AlertCircle className="w-3.5 h-3.5" />
            ) : isAgent ? (
              <Cpu className="w-3.5 h-3.5" />
            ) : (
              <Bot className="w-3.5 h-3.5" />
            )}
          </div>
        )}

        <div className={`max-w-[85%] rounded-lg px-3 py-2 text-xs ${
          isUser
            ? 'bg-primary text-primary-foreground'
            : isResult
              ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
              : isSystem && msg.error
                ? 'bg-red-500/10 text-red-300 border border-red-500/20'
                : 'bg-muted'
        }`}>
          {/* Mode badge for assistant messages */}
          {isAssistant && msg.mode && (
            <div className="mb-1">
              <Badge variant="outline" className={`text-[9px] px-1.5 py-0 ${
                msg.mode === 'agent'
                  ? 'border-purple-500/30 text-purple-400 bg-purple-500/10'
                  : 'border-blue-500/30 text-blue-400 bg-blue-500/10'
              }`}>
                {msg.mode === 'agent' ? t('ai.modeAgent') : t('ai.modeAssistant')}
              </Badge>
            </div>
          )}

          {/* Message content — render markdown for assistant, plain for others */}
          {isAssistant ? (
            <div className="md-prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          ) : (
            <p className="whitespace-pre-wrap break-words">{msg.content}</p>
          )}

          {/* Agent steps */}
          {msg.agentSteps && msg.agentSteps.length > 0 && renderAgentSteps(msg.agentSteps)}

          {/* Assistant actions */}
          {msg.actions && msg.actions.length > 0 && (
            <div className="mt-2 space-y-1">
              <p className="text-[10px] text-muted-foreground font-medium">
                {t('ai.actions')}
              </p>
              <div className="flex flex-wrap gap-1">
                {msg.actions.map((action, idx) => (
                  <ActionBadge key={idx} action={action} t={t} />
                ))}
              </div>
            </div>
          )}

          {/* Metadata */}
          {isAssistant && (msg.model_used || msg.tokens_used) && (
            <div className="mt-1.5 flex items-center gap-2 text-[10px] text-muted-foreground/60">
              {msg.model_used && <span>{msg.model_used}</span>}
              {msg.tokens_used !== undefined && (
                <span>{msg.tokens_used} tokens</span>
              )}
              {msg.totalSteps !== undefined && msg.totalSteps > 0 && (
                <span>{msg.totalSteps} steps</span>
              )}
            </div>
          )}
        </div>

        {isUser && (
          <div className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center shrink-0 mt-0.5">
            <User className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* ─── Floating toggle button (when panel is closed) ──────────────── */}
      <AnimatePresence>
        {!isOpen && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            onClick={() => setIsOpen(true)}
            className="fixed bottom-6 right-6 z-50 w-12 h-12 rounded-full bg-blue-600 hover:bg-blue-700 shadow-lg shadow-blue-500/25 flex items-center justify-center text-white transition-colors"
          >
            <Sparkles className="w-5 h-5" />
          </motion.button>
        )}
      </AnimatePresence>

      {/* ─── AI Chat Panel ──────────────────────────────────────────────── */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={panelPos ? {
              left: panelPos.x,
              top: panelPos.y,
              bottom: 'auto',
              right: 'auto',
            } : undefined}
            className={`fixed z-50 flex flex-col bg-background border border-border shadow-2xl shadow-black/40 rounded-xl overflow-hidden ${
              isMinimized
                ? panelPos ? 'w-96 h-12' : 'bottom-6 right-6 h-12'
                : panelPos ? 'w-96 h-[600px]' : 'bottom-6 right-6 w-96 h-[600px]'
            } ${isDragging ? 'cursor-grabbing select-none' : ''}`}
          >
            {/* ─── Header bar (draggable) ────────────────────────────────── */}
            <div
              className={`h-11 px-3 border-b bg-muted/30 flex items-center justify-between shrink-0 ${
                isDragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              onMouseDown={handleDragMouseDown}
            >
              <div className="flex items-center gap-2">
                <GripHorizontal className="w-3.5 h-3.5 text-muted-foreground/40" />
                <div className="w-6 h-6 rounded-full bg-blue-500/20 flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                </div>
                <span className="font-semibold text-sm">{t('ai.title')}</span>
                {aiConfig?.enabled ? (
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/30 text-emerald-400 bg-emerald-500/10">
                    {t('ai.on')}
                  </Badge>
                ) : aiConfig && !aiConfig.enabled ? (
                  <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-gray-500/30 text-gray-400">
                    {t('ai.off')}
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setShowConfig(!showConfig)}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    {t('ai.config')}
                  </TooltipContent>
                </Tooltip>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => setIsMinimized(!isMinimized)}
                >
                  {isMinimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </Button>
                {panelPos && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setPanelPos(null)}
                    title={t('ai.resetPosition') || 'Reset position'}
                  >
                    <Eye className="w-3 h-3" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={() => { setIsOpen(false); setPanelPos(null); }}
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {/* ─── Config panel (collapsible) ─────────────────────────── */}
            {!isMinimized && showConfig && aiConfig && (
              <div className="px-3 py-2 border-b bg-background/50 text-[10px] font-mono space-y-0.5 shrink-0">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('ai.model')}:</span>
                  <span>{aiConfig.default_model}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('ai.endpoints')}:</span>
                  <span>{aiConfig.schema_endpoints}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('ai.maxTokens')}:</span>
                  <span>{aiConfig.max_tokens}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t('ai.temperature')}:</span>
                  <span>{aiConfig.temperature}</span>
                </div>
              </div>
            )}

            {/* ─── Mode toggle + Safe Mode bar ────────────────────────── */}
            {!isMinimized && (
              <div className="px-3 py-1.5 border-b shrink-0 flex items-center justify-between bg-background/30 gap-2">
                {/* Mode toggle */}
                <div className="flex items-center gap-1 bg-muted/50 rounded-md p-0.5">
                  <button
                    onClick={() => setChatMode('agent')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                      chatMode === 'agent'
                        ? 'bg-purple-500/20 text-purple-400 border border-purple-500/30'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Cpu className="w-3 h-3" />
                    {t('ai.modeAgent')}
                  </button>
                  <button
                    onClick={() => setChatMode('assistant')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                      chatMode === 'assistant'
                        ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Wrench className="w-3 h-3" />
                    {t('ai.modeAssistant')}
                  </button>
                </div>

                {/* Safe mode toggle (only in assistant mode) */}
                {chatMode === 'assistant' && (
                  <div className="flex items-center gap-1.5">
                    {safeMode ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <ShieldOff className="w-3 h-3 text-amber-400" />
                    )}
                    <span className="text-[10px] text-muted-foreground">
                      {t('ai.safeMode')}
                    </span>
                    <Switch
                      checked={safeMode}
                      onCheckedChange={setSafeMode}
                      disabled={loading}
                      className="scale-75"
                    />
                  </div>
                )}

                {/* Max steps (only in agent mode) */}
                {chatMode === 'agent' && (
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground">{t('ai.maxSteps')}:</span>
                    <input
                      type="number"
                      value={maxSteps}
                      onChange={(e) => setMaxSteps(Math.max(1, parseInt(e.target.value) || 50))}
                      className="w-12 h-5 text-[10px] bg-background/50 border border-border/50 rounded px-1 text-center"
                      min={1}
                      max={200}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ─── Messages area ──────────────────────────────────────── */}
            {!isMinimized && (
              <ScrollArea className="flex-1 min-h-0">
                <div className="px-3 py-2 space-y-3">
                  {/* Welcome message */}
                  {messages.length === 0 && (
                    <div className="text-center py-6 space-y-4">
                      <div className="w-12 h-12 rounded-full bg-blue-500/15 flex items-center justify-center mx-auto">
                        <Bot className="w-6 h-6 text-blue-400" />
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed px-2">
                        {t('ai.welcome')}
                      </p>
                      <div className="flex items-center justify-center gap-2 text-[10px] text-muted-foreground/60">
                        <span className={chatMode === 'agent' ? 'text-purple-400 font-medium' : ''}>
                          {t('ai.modeAgent')}: {t('ai.modeAgentDesc')}
                        </span>
                        <span>|</span>
                        <span className={chatMode === 'assistant' ? 'text-blue-400 font-medium' : ''}>
                          {t('ai.modeAssistant')}: {t('ai.modeAssistantDesc')}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Messages */}
                  {messages.map(renderMessage)}

                  {/* Loading indicator */}
                  {loading && (
                    <div className="flex gap-2 justify-start">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                        chatMode === 'agent' ? 'bg-purple-500/20' : 'bg-blue-500/20'
                      }`}>
                        {chatMode === 'agent' ? (
                          <Cpu className="w-3.5 h-3.5 text-purple-400" />
                        ) : (
                          <Bot className="w-3.5 h-3.5 text-blue-400" />
                        )}
                      </div>
                      <div className="bg-muted rounded-lg px-3 py-2">
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          {t('ai.thinking')}
                          {chatMode === 'agent' && maxSteps > 0 && (
                            <span className="text-[10px] text-muted-foreground/50">
                              (до {maxSteps} {t('ai.maxSteps').toLowerCase()})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              </ScrollArea>
            )}

            {/* ─── Bottom panel: pipeline status + quick actions + input ── */}
            {!isMinimized && (
              <div className="border-t shrink-0 bg-background">
                {/* Pipeline status */}
                {steps.length > 0 && (
                  <div className="px-3 py-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Zap className="w-3 h-3 text-amber-400" />
                    <span>{steps.length} {t('ai.pipeline')}</span>
                  </div>
                )}

                {/* Quick action buttons (show when no messages or few) */}
                {messages.length <= 2 && (
                  <div className="px-3 py-1.5 flex flex-wrap gap-1">
                    {quickPrompts.map((qp, idx) => (
                      <Button
                        key={idx}
                        variant="outline"
                        size="sm"
                        className="h-6 text-[10px] px-2"
                        onClick={() => {
                          setInput(qp.prompt);
                          inputRef.current?.focus();
                        }}
                      >
                        {qp.label}
                      </Button>
                    ))}
                  </div>
                )}

                {/* Message count + clear */}
                {messages.length > 0 && (
                  <div className="px-3 pt-1 flex items-center justify-between">
                    <span className="text-[10px] text-muted-foreground">
                      {messages.length} {t('ai.messages')}
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-5 text-[10px] px-1.5 text-muted-foreground hover:text-red-400"
                      onClick={handleClearChat}
                    >
                      <Trash2 className="w-3 h-3 mr-1" />
                      {t('ai.clearChat')}
                    </Button>
                  </div>
                )}

                {/* Input field */}
                <div className="px-3 py-2 flex gap-1.5">
                  <Input
                    ref={inputRef}
                    placeholder={t('ai.placeholder')}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    disabled={loading}
                    className="h-8 text-xs flex-1"
                  />
                  <Button
                    size="icon"
                    className={`h-8 w-8 shrink-0 ${
                      chatMode === 'agent'
                        ? 'bg-purple-600 hover:bg-purple-700'
                        : 'bg-primary hover:bg-primary/90'
                    }`}
                    onClick={handleSend}
                    disabled={loading || !input.trim()}
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
