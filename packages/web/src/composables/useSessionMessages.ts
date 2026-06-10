import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import type { MessageNewListener } from './useWebSocket';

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

const API_BASE = import.meta.env.DEV ? `http://${location.hostname}:3456` : '';

/**
 * Loads + tails messages for a given sessionId.
 *
 * Initial backlog comes from REST; live appends come through `onMessageNew`
 * supplied by the caller (a session-scoped WebSocket hook). The connection
 * itself is now owned by the caller, so this composable no longer manages
 * subscriptions — the server filters by scope.
 */
export function useSessionMessages(
  sessionId: () => string | undefined,
  onMessageNew: (listener: MessageNewListener) => () => void,
) {
  const messages = ref<TranscriptMessage[]>([]);
  const loading = ref(false);
  const total = ref(0);

  let unsubscribe: (() => void) | null = null;

  async function fetchMessages() {
    const id = sessionId();
    if (!id) return;

    loading.value = true;
    try {
      const res = await fetch(`${API_BASE}/api/sessions/${id}/messages?pageSize=500`);
      if (res.ok) {
        const data = await res.json();
        messages.value = data.messages;
        total.value = data.total;
      }
    } catch (e) {
      console.error('[useSessionMessages] fetch error:', e);
    } finally {
      loading.value = false;
    }
  }

  async function fetchMessageDetail(msgId: string): Promise<TranscriptMessage | null> {
    const id = sessionId();
    if (!id) return null;

    try {
      const res = await fetch(`${API_BASE}/api/sessions/${id}/messages/${msgId}`);
      if (res.ok) return await res.json();
    } catch (e) {
      console.error('[useSessionMessages] detail fetch error:', e);
    }
    return null;
  }

  onMounted(() => {
    fetchMessages();
    unsubscribe = onMessageNew((msg) => {
      if (msg.sessionId === sessionId()) {
        messages.value.unshift(msg.data as TranscriptMessage);
      }
    });
  });

  watch(sessionId, (newId) => {
    if (newId) fetchMessages();
    else messages.value = [];
  });

  onBeforeUnmount(() => {
    unsubscribe?.();
  });

  return { messages, loading, total, fetchMessages, fetchMessageDetail };
}
