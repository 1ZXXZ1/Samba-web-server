// ─── AI API Service ───────────────────────────────────────────────────────
// Функции для общения с AI-бэкендом (/api/v1/ai/*)

import api from '@/lib/api';
import type { AIRequest, AIResponse, AIConfig, AISchema, AIAgentRequest, AIAgentResponse } from '@/types/ai';
import type { ETLStep } from '@/types';

// ─── Санитизация контекста (Safe Mode на стороне фронтенда) ───────────────
// В Safe Mode затираем значения параметров, оставляем только структуру,
// чтобы реальные пароли/имена не уходили на AI-бэкенд
const sanitizeContext = (steps: ETLStep[]): Record<string, unknown> => {
  return {
    steps: steps.map(step => ({
      id: step.id,
      method: step.method,
      category: step.category,
      label: step.label,
      linkedFrom: step.linkedFrom ? {
        stepId: step.linkedFrom.stepId,
        fieldMap: step.linkedFrom.fieldMap,
      } : undefined,
      params: Object.keys(step.params || {}).reduce((acc, key) => {
        const val = step.params[key];
        // Булевы значения оставляем как есть — они не чувствительны
        if (typeof val === 'boolean') {
          acc[key] = val;
        } else if (typeof val === 'number') {
          acc[key] = val;
        } else {
          // Все строковые значения заменяем на плейсхолдер
          acc[key] = '<string>';
        }
        return acc;
      }, {} as Record<string, unknown>),
      fieldMappingsCount: step.fieldMappings?.length || 0,
    })),
  };
};

// ─── Контекст для агента (без санитизации — агент выполняет реальные действия) ──
const buildAgentContext = (steps: ETLStep[]): Record<string, unknown> => {
  return {
    pipeline_steps: steps.length,
    pipeline_summary: steps.map(s => `${s.method} ${s.label}`).join(', '),
  };
};

// ─── Таймауты для AI-запросов ────────────────────────────────────────────
// AI-ассистент может думать до 5 минут
// AI-агент: 1 шаг = 1 минута, 50 шагов = до 50 минут
const AI_ASSISTANT_TIMEOUT = 5 * 60 * 1000;   // 5 минут
const AI_AGENT_STEP_TIMEOUT = 60 * 1000;      // 1 минута на шаг
const AI_AGENT_DEFAULT_STEPS = 50;            // дефолтное кол-во шагов

// ─── API методы ──────────────────────────────────────────────────────────

export const aiAPI = {
  /** Получение конфига AI с бэкенда */
  getConfig: async (): Promise<AIConfig> => {
    const res = await api.get('/ai/config');
    return res.data;
  },

  /** Получение схемы API */
  getSchema: async (): Promise<AISchema> => {
    const res = await api.get('/ai/schema');
    return res.data;
  },

  /** Отправка промпта AI-ассистенту (режим конструктора — добавляет ноды в пайплайн) */
  sendPrompt: async (
    prompt: string,
    currentSteps: ETLStep[],
    safeMode: boolean,
    modelOverride?: string,
  ): Promise<AIResponse> => {
    // В Safe Mode — контекст без чувствительных данных
    const context = safeMode
      ? sanitizeContext(currentSteps)
      : { steps: currentSteps };

    const body: AIRequest = {
      prompt,
      context,
      safe_mode: safeMode,
      ...(modelOverride ? { model_override: modelOverride } : {}),
    };

    const res = await api.post('/ai/assistant', body, {
      timeout: AI_ASSISTANT_TIMEOUT,
    });
    return res.data;
  },

  /** Отправка промпта AI-агенту (режим выполнения — агент сам выполняет API-запросы) */
  sendAgentPrompt: async (
    prompt: string,
    currentSteps: ETLStep[],
    modelOverride?: string,
    maxSteps?: number,
  ): Promise<AIAgentResponse> => {
    const context = buildAgentContext(currentSteps);

    const body: AIAgentRequest = {
      prompt,
      context,
      ...(modelOverride ? { model_override: modelOverride } : {}),
      ...(maxSteps ? { max_steps: maxSteps } : {}),
    };

    // 1 шаг = 1 минута. 50 шагов = 50 минут.
    const steps = maxSteps || AI_AGENT_DEFAULT_STEPS;
    const dynamicTimeout = steps * AI_AGENT_STEP_TIMEOUT;

    const res = await api.post('/ai/agent', body, {
      timeout: dynamicTimeout,
    });
    return res.data;
  },
};
