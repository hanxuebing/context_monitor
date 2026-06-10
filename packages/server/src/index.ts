import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { SessionWatcher } from './watcher/session-watcher.js';
import { TranscriptWatcher } from './watcher/transcript-watcher.js';
import { HistoryScanner } from './services/history-scanner.js';
import { getContextLimit } from './services/cost-calculator.js';
import { SERVER_PORT } from './config.js';
import type { ActiveSession, SessionState, SkillInfo, TokenUsage, ToolCallEvent, TranscriptMessage, WSEvent } from './types.js';

const app = express();
app.use(cors());
app.use(express.json());

const server = createServer(app);
const wss = new WebSocketServer({ server });

const sessionStates = new Map<string, SessionState>();
const sessionMessages = new Map<string, TranscriptMessage[]>();
const sessionWatcher = new SessionWatcher();
const transcriptWatcher = new TranscriptWatcher();
const historyScanner = new HistoryScanner();

const MAX_MESSAGES = 500;

// Per-connection subscriptions for session-scoped events (e.g. message:new).
const wsSubscriptions = new WeakMap<WebSocket, Set<string>>();

// Per-connection scope. Dashboard scope receives every session event; session
// scope only receives events whose sessionId matches the declared one.
// Connections without a scope are treated as dashboard for backward compatibility.
type WSScope = { mode: 'dashboard' } | { mode: 'session'; sessionId: string };
const wsScope = new WeakMap<WebSocket, WSScope>();

function broadcast(event: WSEvent) {
  const data = JSON.stringify(event);
  wss.clients.forEach((client) => {
    if (client.readyState !== WebSocket.OPEN) return;
    const scope = wsScope.get(client);
    if (!scope || scope.mode === 'dashboard') {
      client.send(data);
      return;
    }
    if (event.sessionId && event.sessionId === scope.sessionId) {
      client.send(data);
    }
  });
}

function broadcastToSubscribers(sessionId: string, event: WSEvent) {
  const data = JSON.stringify(event);
  wss.clients.forEach((client) => {
    if (client.readyState !== WebSocket.OPEN) return;
    const scope = wsScope.get(client);
    if (scope && scope.mode === 'session') {
      if (scope.sessionId === sessionId) client.send(data);
      return;
    }
    const subs = wsSubscriptions.get(client);
    if (subs && subs.has(sessionId)) {
      client.send(data);
    }
  });
}

function getOrCreateState(session: ActiveSession): SessionState {
  let state = sessionStates.get(session.sessionId);
  if (!state) {
    state = {
      session,
      model: 'unknown',
      cumulativeUsage: { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
      contextUsage: 0,
      contextLimit: 128_000,
      toolCalls: [],
      messages: [],
      skills: [],
      messageCount: 0,
    };
    sessionStates.set(session.sessionId, state);
  }
  return state;
}

sessionWatcher.on('session:added', (session: ActiveSession) => {
  const state = getOrCreateState(session);
  sessionMessages.set(session.sessionId, []);
  transcriptWatcher.startWatching(session);
  historyScanner.setActiveSessionIds(sessionWatcher.getActiveSessions().map(s => s.sessionId));
  broadcast({ type: 'session:added', sessionId: session.sessionId, data: state });
  console.log(`[+] Session online: ${session.sessionId} (${session.cwd})`);
});

sessionWatcher.on('session:updated', (session: ActiveSession) => {
  const state = getOrCreateState(session);
  state.session = session;
  broadcast({ type: 'session:updated', sessionId: session.sessionId, data: state });
});

sessionWatcher.on('session:removed', (sessionId: string) => {
  transcriptWatcher.stopWatching(sessionId);
  sessionStates.delete(sessionId);
  sessionMessages.delete(sessionId);
  historyScanner.setActiveSessionIds(sessionWatcher.getActiveSessions().map(s => s.sessionId));
  broadcast({ type: 'session:removed', sessionId, data: null });
  console.log(`[-] Session offline: ${sessionId}`);
});

transcriptWatcher.on('usage:update', (event: { sessionId: string; model: string; usage: TokenUsage; timestamp: string }) => {
  const state = sessionStates.get(event.sessionId);
  if (!state) return;

  state.model = event.model;
  state.cumulativeUsage.inputTokens += event.usage.inputTokens;
  state.cumulativeUsage.outputTokens += event.usage.outputTokens;
  state.cumulativeUsage.cacheReadInputTokens += event.usage.cacheReadInputTokens;
  state.cumulativeUsage.cacheCreationInputTokens += event.usage.cacheCreationInputTokens;
  state.contextUsage =
    event.usage.inputTokens +
    event.usage.cacheReadInputTokens +
    event.usage.cacheCreationInputTokens;
  state.contextLimit = getContextLimit(event.model);
  state.messageCount++;

  broadcast({ type: 'usage:update', sessionId: event.sessionId, data: {
    model: event.model,
    usage: event.usage,
    cumulative: state.cumulativeUsage,
    contextUsage: state.contextUsage,
    contextLimit: state.contextLimit,
    messageCount: state.messageCount,
    timestamp: event.timestamp,
  }});
});

transcriptWatcher.on('tool:call', (toolCall: ToolCallEvent) => {
  const state = sessionStates.get(toolCall.sessionId);
  if (!state) return;

  state.toolCalls.push(toolCall);
  if (state.toolCalls.length > 200) state.toolCalls.shift();

  broadcast({ type: 'tool:call', sessionId: toolCall.sessionId, data: toolCall });
});

transcriptWatcher.on('agent:result', (event: { sessionId: string; toolUseId: string; agentResult: any }) => {
  const state = sessionStates.get(event.sessionId);
  if (!state) return;

  const toolCall = state.toolCalls.find(tc => tc.toolUseId === event.toolUseId);
  if (toolCall) {
    toolCall.agentResult = event.agentResult;
  }

  broadcast({ type: 'tool:call', sessionId: event.sessionId, data: { ...toolCall, agentResult: event.agentResult } });
});

transcriptWatcher.on('skills:update', (event: { sessionId: string; skills: SkillInfo[] }) => {
  const state = sessionStates.get(event.sessionId);
  if (!state) return;
  state.skills = event.skills;
  broadcast({ type: 'skills:update', sessionId: event.sessionId, data: { skills: event.skills } });
});

transcriptWatcher.on('message:new', (event: { sessionId: string; message: TranscriptMessage }) => {
  const { sessionId, message: msg } = event;
  const messages = sessionMessages.get(sessionId);
  if (!messages) return;

  messages.push(msg);
  if (messages.length > MAX_MESSAGES) messages.shift();

  const state = sessionStates.get(sessionId);
  if (
    state &&
    !state.session.name &&
    !state.session.derivedName &&
    msg.role === 'user'
  ) {
    const derived = deriveNameFromUserMessage(msg.summary);
    if (derived) {
      state.session.derivedName = derived;
      broadcast({ type: 'session:updated', sessionId, data: state });
    }
  }

  const { blocks, ...summary } = msg;
  broadcastToSubscribers(sessionId, { type: 'message:new', sessionId, data: summary });
});

function deriveNameFromUserMessage(summary: string): string | null {
  if (!summary) return null;
  const trimmed = summary.trim();
  if (!trimmed || trimmed === '(empty)') return null;
  if (trimmed.startsWith('[tool_result]')) return null;
  if (trimmed.startsWith('<command-') || trimmed.startsWith('<system-') || trimmed.startsWith('<local-command-')) return null;
  const flat = trimmed.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  return flat.length > 100 ? flat.slice(0, 100) + '…' : flat;
}

transcriptWatcher.on('status:change', (event: { sessionId: string; status: string }) => {
  const state = sessionStates.get(event.sessionId);
  if (!state) return;
  state.session.status = event.status;
  state.session.updatedAt = Date.now();
  broadcast({ type: 'session:updated', sessionId: event.sessionId, data: state });
});

// Heartbeat: track per-connection liveness; sweep every 30s to evict dead peers.
// Without this, half-open TCP connections (proxy/NAT drops, sleeping laptops)
// linger silently and consume broadcast slots until OS-level keepalive notices.
const HEARTBEAT_INTERVAL_MS = 30_000;
interface TrackedWebSocket extends WebSocket {
  isAlive?: boolean;
}

// Fallback timeout: legacy clients that never send a 'scope' message get the
// dashboard snapshot after this delay so the page isn't blank.
const SCOPE_FALLBACK_MS = 3_000;

function sendInitForScope(ws: WebSocket, scope: WSScope) {
  if (scope.mode === 'dashboard') {
    const states = Array.from(sessionStates.values());
    ws.send(JSON.stringify({ type: 'init:state', data: states }));
  } else {
    const state = sessionStates.get(scope.sessionId);
    ws.send(JSON.stringify({ type: 'init:state', data: state ? [state] : [] }));
  }
}

wss.on('connection', (ws: TrackedWebSocket) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  wsSubscriptions.set(ws, new Set());

  const fallbackTimer = setTimeout(() => {
    if (!wsScope.has(ws) && ws.readyState === WebSocket.OPEN) {
      const scope: WSScope = { mode: 'dashboard' };
      wsScope.set(ws, scope);
      sendInitForScope(ws, scope);
    }
  }, SCOPE_FALLBACK_MS);

  ws.on('message', (raw) => {
    let msg: { type?: string; sessionId?: string; mode?: string };
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'scope') {
      clearTimeout(fallbackTimer);
      let scope: WSScope;
      if (msg.mode === 'session' && typeof msg.sessionId === 'string') {
        scope = { mode: 'session', sessionId: msg.sessionId };
      } else {
        scope = { mode: 'dashboard' };
      }
      wsScope.set(ws, scope);
      sendInitForScope(ws, scope);
      return;
    }

    if (typeof msg.sessionId !== 'string') return;
    const subs = wsSubscriptions.get(ws);
    if (!subs) return;
    if (msg.type === 'subscribe') {
      subs.add(msg.sessionId);
    } else if (msg.type === 'unsubscribe') {
      subs.delete(msg.sessionId);
    }
  });

  ws.on('close', () => {
    clearTimeout(fallbackTimer);
    wsSubscriptions.delete(ws);
    wsScope.delete(ws);
  });
});

const heartbeatInterval = setInterval(() => {
  wss.clients.forEach((client) => {
    const c = client as TrackedWebSocket;
    if (c.isAlive === false) {
      c.terminate();
      return;
    }
    c.isAlive = false;
    c.ping();
  });
}, HEARTBEAT_INTERVAL_MS);

wss.on('close', () => {
  clearInterval(heartbeatInterval);
});

// REST API
app.get('/api/sessions', (_req, res) => {
  res.json(Array.from(sessionStates.values()));
});

app.get('/api/sessions/:id', (req, res) => {
  const state = sessionStates.get(req.params.id);
  if (!state) return res.status(404).json({ error: 'Not found' });
  res.json(state);
});

// Used by SessionDetail to find a /clear replacement session by PID when a
// session-scoped WebSocket can no longer observe other sessions' lifecycle events.
app.get('/api/sessions/find-by-pid/:pid', (req, res) => {
  const pid = Number(req.params.pid);
  const excludeId = typeof req.query.excludeId === 'string' ? req.query.excludeId : undefined;
  const found = Array.from(sessionStates.values()).find(
    s => s.session.pid === pid && s.session.sessionId !== excludeId,
  );
  res.json({ session: found ?? null });
});

app.get('/api/sessions/:id/messages', (req, res) => {
  const sessionId = req.params.id;
  const messages = sessionMessages.get(sessionId);
  if (!messages) {
    return res.status(404).json({ error: 'Session not found' });
  }

  const page = parseInt(req.query.page as string) || 1;
  const pageSize = parseInt(req.query.pageSize as string) || 100;
  const start = Math.max(0, messages.length - page * pageSize);
  const end = Math.max(0, messages.length - (page - 1) * pageSize);
  const slice = messages.slice(start, end).reverse();

  res.json({
    messages: slice.map(({ blocks, ...m }) => m),
    total: messages.length,
    page,
    pageSize,
  });
});

app.get('/api/sessions/:id/messages/:msgId', (req, res) => {
  const { id: sessionId, msgId } = req.params;
  const detail = transcriptWatcher.getMessageDetail(sessionId, msgId);
  if (!detail) return res.status(404).json({ error: 'Message not found' });
  res.json(detail);
});

app.get('/api/history', (req, res) => {
  const params = {
    page: parseInt(req.query.page as string) || 1,
    pageSize: parseInt(req.query.pageSize as string) || 50,
    project: req.query.project as string || '',
    sortBy: req.query.sortBy as string || 'startedAt',
    sortOrder: req.query.sortOrder as string || 'desc',
    search: req.query.search as string || '',
  };
  res.json(historyScanner.getAll(params));
});

app.post('/api/history/refresh', async (_req, res) => {
  await historyScanner.refresh();
  res.json({ ok: true, lastScanTime: historyScanner.lastScanTime });
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = join(__dirname, '../public');
if (existsSync(publicDir)) {
  app.use(express.static(publicDir));
  app.use((_req, res) => {
    res.sendFile(join(publicDir, 'index.html'));
  });
}

async function main() {
  await sessionWatcher.start();
  await historyScanner.start();
  historyScanner.setActiveSessionIds(sessionWatcher.getActiveSessions().map(s => s.sessionId));
  server.listen(SERVER_PORT, () => {
    console.log(`[ContextMonitor] Server running at http://localhost:${SERVER_PORT}`);
    console.log(`[ContextMonitor] WebSocket at ws://localhost:${SERVER_PORT}`);
  });
}

main().catch(console.error);
