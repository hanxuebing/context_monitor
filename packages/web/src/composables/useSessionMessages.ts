import { ref, onMounted, onUnmounted, watch } from 'vue';
import { onMessageNew, subscribeSession, unsubscribeSession } from './useWebSocket';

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

const API_BASE = import.meta.env.DEV ? `http://${location.hostname}:3456` : '';

export function useSessionMessages(sessionId: () => string | undefined) {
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

  let subscribedId: string | undefined;

  function applySubscription(newId: string | undefined) {
    if (newId === subscribedId) return;
    if (subscribedId) unsubscribeSession(subscribedId);
    if (newId) subscribeSession(newId);
    subscribedId = newId;
  }

  onMounted(() => {
    applySubscription(sessionId());
    fetchMessages();
    unsubscribe = onMessageNew((msg) => {
      if (msg.sessionId === sessionId()) {
        messages.value.unshift(msg.data as TranscriptMessage);
      }
    });
  });

  // Route changes (e.g. /clear swap) can swing sessionId() to a new value
  // mid-mount. Re-subscribe and refetch when that happens.
  watch(sessionId, (newId) => {
    applySubscription(newId);
    if (newId) fetchMessages();
    else messages.value = [];
  });

  onUnmounted(() => {
    unsubscribe?.();
    applySubscription(undefined);
  });

  return { messages, loading, total, fetchMessages, fetchMessageDetail };
}
