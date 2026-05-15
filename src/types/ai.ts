// ─── AI Assistant Types ───────────────────────────────────────────────────
// Типы для работы с AI-ассистентом бэкенда (/api/v1/ai/*)

/** Пайлоуд действия добавления API-ноды на канвас */
export interface AIAddAPINodePayload {
  node_id: string;
  method: string;
  path: string;
  operationId: string;
  label: string;
  params: Record<string, unknown>;
}

/** Пайлоуд действия соединения двух нод */
export interface AIConnectNodesPayload {
  from_node_id: string;
  to_node_id: string;
  label?: string;
}

/** Пайлоуд действия установки параметра ноды */
export interface AISetParamPayload {
  node_id: string;
  param_name: string;
  param_value: unknown;
}

/** Действие, возвращаемое AI-ассистентом */
export interface AIAction {
  type: 'add_api_node' | 'connect_nodes' | 'set_param' | 'remove_node' | 'info';
  payload: AIAddAPINodePayload | AIConnectNodesPayload | AISetParamPayload | Record<string, unknown>;
}

/** Запрос к AI-ассистенту (режим конструктора) */
export interface AIRequest {
  prompt: string;
  context: Record<string, unknown>;
  safe_mode: boolean;
  model_override?: string;
}

/** Ответ AI-ассистента (режим конструктора) */
export interface AIResponse {
  status: 'success' | 'error' | 'partial';
  message: string | null;
  actions: AIAction[] | null;
  model_used: string;
  tokens_used: number;
  error: string | null;
  retries: number | null;
}

// ─── AI Agent Types (новый /ai/agent endpoint) ───────────────────────────

/** Один шаг выполнения AI-агента */
export interface AIAgentStep {
  step: number;
  tool_name: string;
  tool_args: {
    method?: string;
    path?: string;
    body_params?: Record<string, unknown>;
    query_params?: Record<string, unknown>;
    [key: string]: unknown;
  };
  result_preview: string;
  success: boolean;
}

/** Запрос к AI-агенту (режим выполнения) */
export interface AIAgentRequest {
  prompt: string;
  context: Record<string, unknown>;
  model_override?: string;
  max_steps?: number;
}

/** Ответ AI-агента (режим выполнения) */
export interface AIAgentResponse {
  status: 'success' | 'error' | 'partial';
  message: string | null;
  steps: AIAgentStep[] | null;
  total_steps: number;
  model_used: string;
  tokens_used: number;
  error: string | null;
}

// ─── Общие типы ─────────────────────────────────────────────────────────

/** Конфигурация AI на бэкенде */
export interface AIConfig {
  enabled: boolean;
  default_model: string;
  safe_mode_default: boolean;
  temperature: number;
  max_tokens: number;
  schema_loaded: boolean;
  schema_endpoints: number;
  rate_limit_retries: number;
  rate_limit_max_wait: number;
  fallback_models: string[];
  max_schema_chars: number;
}

/** Схема эндпоинта API (из /ai/schema) */
export interface AISchemaEndpoint {
  method: string;
  path: string;
  operation_id: string;
  summary: string;
  parameters: unknown[];
}

/** Полная схема API */
export interface AISchema {
  total_endpoints: number;
  schema_version: string;
  endpoints: AISchemaEndpoint[];
}

/** Режим чата AI */
export type AIChatMode = 'assistant' | 'agent';

/** Сообщение в истории чата AI */
export interface AIChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  actions?: AIAction[];
  agentSteps?: AIAgentStep[];
  totalSteps?: number;
  model_used?: string;
  tokens_used?: number;
  error?: string | null;
  mode?: AIChatMode;
}
