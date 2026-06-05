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
  name?: string;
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
  skills: string[];
  mcpSkills: Record<string, string[]>;
  mcpTools: string[];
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
