import { ref, computed, onMounted, onBeforeUnmount, watch, type Ref } from 'vue';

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

export interface ToolCallItem {
  sessionId: string;
  toolName: string;
  toolInput: Record<string, unknown>;
  toolUseId: string;
  timestamp: string;
  agentMeta?: AgentMeta;
  agentResult?: AgentResult;
}

export interface SessionState {
  session: {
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
    derivedName?: string;
  };
  model: string;
  cumulativeUsage: {
    inputTokens: number;
    outputTokens: number;
    cacheReadInputTokens: number;
    cacheCreationInputTokens: number;
  };
  contextUsage: number;
  contextLimit: number;
  toolCalls: ToolCallItem[];
  skills: SkillInfo[];
  messageCount: number;
}

export type MessageNewPayload = { sessionId: string; data: unknown };
export type MessageNewListener = (payload: MessageNewPayload) => void;

type Status = 'connected' | 'connecting' | 'disconnected';

function getWsUrl(): string {
  return import.meta.env.DEV
    ? `ws://${location.hostname}:3456`
    : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
}

// A connection helper shared by the two hooks below. Owns a single WebSocket
// instance plus its reconnect timer; opens it via openWith(scopeMessage) which
// is replayed on every reconnect so the server re-applies the scope filter.
interface Connection {
  status: Ref<Status>;
  connected: Ref<boolean>;
  send: (msg: unknown) => void;
  open: (
    scopeMessage: () => Record<string, unknown>,
    onMessage: (raw: any) => void,
  ) => void;
  close: () => void;
}

function createConnection(): Connection {
  const status = ref<Status>('disconnected');
  const connected = computed(() => status.value === 'connected');
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let scopeFactory: (() => Record<string, unknown>) | null = null;
  let handler: ((raw: any) => void) | null = null;

  function send(msg: unknown) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  function connect() {
    if (stopped) return;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    status.value = 'connecting';
    ws = new WebSocket(getWsUrl());

    ws.onopen = () => {
      status.value = 'connected';
      if (scopeFactory) send(scopeFactory());
    };

    ws.onclose = () => {
      if (stopped) {
        status.value = 'disconnected';
        return;
      }
      status.value = 'connecting';
      reconnectTimer = setTimeout(connect, 2000);
    };

    ws.onmessage = (event) => {
      if (!handler) return;
      try {
        handler(JSON.parse(event.data));
      } catch (e) {
        console.error('[useWebSocket] parse error:', e);
      }
    };
  }

  function open(
    scopeMessage: () => Record<string, unknown>,
    onMessage: (raw: any) => void,
  ) {
    scopeFactory = scopeMessage;
    handler = onMessage;
    stopped = false;
    connect();
  }

  function close() {
    stopped = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      try { ws.close(); } catch {}
      ws = null;
    }
    status.value = 'disconnected';
  }

  return { status, connected, send, open, close };
}

/**
 * Dashboard-scoped WebSocket: receives every session's events. The connection
 * is created on mount and torn down on unmount, so leaving `/` closes it.
 */
export function useDashboardWebSocket() {
  const sessions = ref<SessionState[]>([]);
  const conn = createConnection();

  function handle(msg: any) {
    switch (msg.type) {
      case 'init:state':
        sessions.value = msg.data;
        break;
      case 'session:added':
        sessions.value.push(msg.data);
        break;
      case 'session:updated': {
        const idx = sessions.value.findIndex(s => s.session.sessionId === msg.sessionId);
        if (idx >= 0) sessions.value[idx] = msg.data;
        break;
      }
      case 'session:removed':
        sessions.value = sessions.value.filter(s => s.session.sessionId !== msg.sessionId);
        break;
      case 'usage:update': {
        const s = sessions.value.find(s => s.session.sessionId === msg.sessionId);
        if (s) {
          s.model = msg.data.model;
          s.cumulativeUsage = msg.data.cumulative;
          s.contextUsage = msg.data.contextUsage;
          s.contextLimit = msg.data.contextLimit;
          s.messageCount = msg.data.messageCount;
        }
        break;
      }
      case 'tool:call': {
        const s = sessions.value.find(s => s.session.sessionId === msg.sessionId);
        if (s) {
          const existing = s.toolCalls.find(tc => tc.toolUseId === msg.data.toolUseId);
          if (existing) {
            if (msg.data.agentResult) existing.agentResult = msg.data.agentResult;
          } else {
            s.toolCalls.push(msg.data);
            if (s.toolCalls.length > 100) s.toolCalls.shift();
          }
        }
        break;
      }
      case 'skills:update': {
        const s = sessions.value.find(s => s.session.sessionId === msg.sessionId);
        if (s) s.skills = msg.data.skills;
        break;
      }
    }
  }

  onMounted(() => {
    conn.open(() => ({ type: 'scope', mode: 'dashboard' }), handle);
  });
  onBeforeUnmount(() => {
    conn.close();
  });

  return { sessions, connected: conn.connected, status: conn.status };
}

/**
 * Session-scoped WebSocket: receives only events for the active sessionId.
 * Re-opens whenever the getter changes (e.g. the user navigates between two
 * `/session/:id` routes) and closes on unmount.
 */
export function useSessionWebSocket(sessionId: () => string | undefined) {
  const session = ref<SessionState | null>(null);
  const conn = createConnection();
  const messageNewListeners = new Set<MessageNewListener>();

  function handle(msg: any) {
    switch (msg.type) {
      case 'init:state': {
        const arr = msg.data as SessionState[];
        session.value = arr.length > 0 ? arr[0] : null;
        break;
      }
      case 'session:added':
        session.value = msg.data;
        break;
      case 'session:updated':
        if (msg.sessionId === sessionId()) session.value = msg.data;
        break;
      case 'session:removed':
        if (msg.sessionId === sessionId()) session.value = null;
        break;
      case 'usage:update': {
        const s = session.value;
        if (s && s.session.sessionId === msg.sessionId) {
          s.model = msg.data.model;
          s.cumulativeUsage = msg.data.cumulative;
          s.contextUsage = msg.data.contextUsage;
          s.contextLimit = msg.data.contextLimit;
          s.messageCount = msg.data.messageCount;
        }
        break;
      }
      case 'tool:call': {
        const s = session.value;
        if (s && s.session.sessionId === msg.sessionId) {
          const existing = s.toolCalls.find(tc => tc.toolUseId === msg.data.toolUseId);
          if (existing) {
            if (msg.data.agentResult) existing.agentResult = msg.data.agentResult;
          } else {
            s.toolCalls.push(msg.data);
            if (s.toolCalls.length > 100) s.toolCalls.shift();
          }
        }
        break;
      }
      case 'skills:update': {
        const s = session.value;
        if (s && s.session.sessionId === msg.sessionId) s.skills = msg.data.skills;
        break;
      }
      case 'message:new':
        messageNewListeners.forEach(fn => fn(msg));
        break;
    }
  }

  function reopen() {
    conn.close();
    session.value = null;
    const id = sessionId();
    if (!id) return;
    conn.open(() => ({ type: 'scope', mode: 'session', sessionId: id }), handle);
  }

  function onMessageNew(listener: MessageNewListener): () => void {
    messageNewListeners.add(listener);
    return () => { messageNewListeners.delete(listener); };
  }

  onMounted(() => reopen());
  watch(sessionId, () => reopen());
  onBeforeUnmount(() => {
    messageNewListeners.clear();
    conn.close();
  });

  return { session, connected: conn.connected, status: conn.status, onMessageNew };
}
