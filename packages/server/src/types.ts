export interface MessageBlock {
  type: 'text' | 'thinking' | 'tool_use' | 'tool_result';
  content?: string;
  toolName?: string;
  toolUseId?: string;
  isError?: boolean;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'attachment';
  timestamp: string;
  summary: string;
  tokens?: number;
  subtype?: string;
  attachmentType?: string;
  model?: string;
  blocks?: MessageBlock[];
  rawEvent?: unknown;
}

export interface ActiveSession {
  pid: number;
  sessionId: string;
  cwd: string;
  startedAt: number;
  version: string;
  kind: string;
  entrypoint: string;
  status: string;
  updatedAt: number;
  waitingFor?: string;
  // 用户通过 /rename 显式命名，写入 ~/.claude/sessions/<pid>.json，优先级最高
  name?: string;
  // 服务端从首条有效用户消息派生的回退名，仅在 name 缺失时生效（VSCode 等场景常无 name）
  derivedName?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
}

export interface AgentMeta {
  name?: string;
  description?: string;
  subagentType?: string;
  prompt?: string;
}

export interface AgentResult {
  subagentTokens?: number;
  toolUses?: number;
  durationMs?: number;
  result?: string;
}

export interface SkillInfo {
  name: string;
  description: string;
}

export interface ToolCallEvent {
  sessionId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  toolUseId: string;
  timestamp: string;
  agentMeta?: AgentMeta;
  agentResult?: AgentResult;
}

export interface SessionState {
  session: ActiveSession;
  model: string;
  cumulativeUsage: TokenUsage;
  contextUsage: number;
  contextLimit: number;
  toolCalls: ToolCallEvent[];
  messages: TranscriptMessage[];
  skills: SkillInfo[];
  messageCount: number;
}

export interface ModelConfig {
  contextWindow: number;
  maxOutput: number;
}

export interface HistorySession {
  sessionId: string;
  project: string;
  projectName: string;
  title: string;
  model: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  toolCallCount: number;
  messageCount: number;
  isActive: boolean;
  version: string;
}

export interface HistoryResponse {
  sessions: HistorySession[];
  total: number;
  page: number;
  pageSize: number;
  projects: string[];
  lastScanTime: string;
}

export type WSEventType =
  | 'session:added'
  | 'session:updated'
  | 'session:removed'
  | 'usage:update'
  | 'tool:call'
  | 'agent:result'
  | 'context:update'
  | 'skills:update'
  | 'message:new'
  | 'init:state';

export interface WSEvent {
  type: WSEventType;
  sessionId?: string;
  data: unknown;
}
