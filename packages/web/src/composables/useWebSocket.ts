import { ref, onMounted, onUnmounted } from 'vue';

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

const sessions = ref<SessionState[]>([]);
const connected = ref(false);
let ws: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let refCount = 0;

// Subscriptions are kept module-scoped (not per-component) so reconnects can
// replay them. A ref-count per sessionId lets multiple consumers safely share.
const subscriptionCounts = new Map<string, number>();

type MessageNewPayload = { sessionId: string; data: unknown };
const messageNewListeners = new Set<(payload: MessageNewPayload) => void>();

export function onMessageNew(listener: (payload: MessageNewPayload) => void): () => void {
  messageNewListeners.add(listener);
  return () => { messageNewListeners.delete(listener); };
}

function sendSubscribe(sessionId: string) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'subscribe', sessionId }));
  }
}

function sendUnsubscribe(sessionId: string) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'unsubscribe', sessionId }));
  }
}

export function subscribeSession(sessionId: string) {
  const prev = subscriptionCounts.get(sessionId) ?? 0;
  subscriptionCounts.set(sessionId, prev + 1);
  if (prev === 0) sendSubscribe(sessionId);
}

export function unsubscribeSession(sessionId: string) {
  const prev = subscriptionCounts.get(sessionId) ?? 0;
  if (prev <= 0) return;
  if (prev === 1) {
    subscriptionCounts.delete(sessionId);
    sendUnsubscribe(sessionId);
  } else {
    subscriptionCounts.set(sessionId, prev - 1);
  }
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  const wsUrl = import.meta.env.DEV
    ? `ws://${location.hostname}:3456`
    : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    connected.value = true;
    // Replay subscriptions after (re)connect so server knows what to push.
    for (const sessionId of subscriptionCounts.keys()) {
      sendSubscribe(sessionId);
    }
  };

  ws.onclose = () => {
    connected.value = false;
    reconnectTimer = setTimeout(connect, 2000);
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    handleEvent(msg);
  };
}

function handleEvent(msg: any) {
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
      case 'message:new':
        messageNewListeners.forEach((fn) => fn(msg));
        break;
    case 'skills:update': {
      const s = sessions.value.find(s => s.session.sessionId === msg.sessionId);
      if (s) {
        s.skills = msg.data.skills;
      }
      break;
    }
  }
}

export function useWebSocket() {
  onMounted(() => {
    refCount++;
    connect();
  });
  onUnmounted(() => {
    refCount--;
    if (refCount === 0) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.onclose = null;
        ws.close();
        ws = null;
      }
      connected.value = false;
    }
  });

  return { sessions, connected };
}
