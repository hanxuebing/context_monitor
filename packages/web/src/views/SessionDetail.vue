<template>
  <div v-if="session" class="h-[calc(100vh-3.5rem)] flex flex-col">
    <!-- Header -->
    <div class="shrink-0 flex items-center gap-4 px-6 py-3 border-b border-gray-700 bg-card">
      <router-link to="/" class="text-muted hover:text-text text-sm">&larr; 返回</router-link>
      <h2 class="font-bold text-lg">{{ projectName }}</h2>
      <span class="px-2 py-0.5 rounded text-xs font-medium inline-flex items-center gap-1"
        :class="statusLabelClass(session.session.status)">
        <span v-if="session.session.status === 'waiting'" class="status-waiting-dot"></span>
        {{ session.session.status }}
      </span>
      <span class="text-sm text-muted">{{ session.model }}</span>
      <span class="text-sm text-muted">{{ session.messageCount }} msgs</span>
      <span class="text-sm text-muted">{{ uptime }}</span>

      <!-- Context bar (compact) -->
      <div class="ml-auto flex items-center gap-2">
        <span class="text-xs text-muted">上下文</span>
        <div class="w-32 h-2 bg-gray-700 rounded-full overflow-hidden">
          <div class="h-full rounded-full transition-all duration-500"
            :class="contextColor"
            :style="{ width: `${Math.min(100, contextPercent)}%` }">
          </div>
        </div>
        <span class="text-xs text-muted">
          {{ formatTokens(session.contextUsage) }} / {{ formatTokens(session.contextLimit) }}
        </span>
        <span class="text-xs" :class="contextPercent > 80 ? 'text-danger' : 'text-muted'">
          {{ contextPercent.toFixed(0) }}%
        </span>
        <button @click="showStats = !showStats"
          class="text-xs text-muted hover:text-text px-2 py-1 rounded hover:bg-surface">
          {{ showStats ? '收起' : '详情' }}
        </button>
      </div>
    </div>

    <!-- Collapsible stats -->
    <div v-if="showStats" class="shrink-0 px-6 py-3 border-b border-gray-700 bg-card/50">
      <div class="grid grid-cols-4 gap-4 text-sm">
        <div><span class="text-muted">输入：</span>{{ formatTokens(session.cumulativeUsage.inputTokens) }}</div>
        <div><span class="text-muted">输出：</span>{{ formatTokens(session.cumulativeUsage.outputTokens) }}</div>
        <div><span class="text-muted">缓存读取：</span>{{ formatTokens(session.cumulativeUsage.cacheReadInputTokens) }}</div>
        <div><span class="text-muted">缓存写入：</span>{{ formatTokens(session.cumulativeUsage.cacheCreationInputTokens) }}</div>
      </div>
    </div>

    <!-- Messages (full width) -->
    <div class="flex-1 overflow-hidden">
      <MessagePanel
        :messages="messages"
        :loading="messagesLoading"
        :fetch-message-detail="fetchMessageDetail"
        @open-agent="onOpenAgentFromMessage"
      />
    </div>

    <!-- Agent Drawer -->
    <AgentDrawer v-if="selectedAgent" :visible="drawerVisible" :tool="selectedAgent" @close="drawerVisible = false" />
  </div>

  <div v-else class="text-center py-20 text-muted">
    <template v-if="redirecting">
      <p>当前会话已结束，正在查找新会话…</p>
    </template>
    <template v-else>
      <p>会话未找到或已结束</p>
      <router-link to="/" class="text-primary mt-4 inline-block">返回仪表盘</router-link>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useSessionWebSocket } from '@/composables/useWebSocket';
import { useSessionMessages } from '@/composables/useSessionMessages';
import type { ToolCallItem } from '@/composables/useWebSocket';
import type { MessageBlock } from '@/composables/useSessionMessages';
import MessagePanel from '@/components/MessagePanel.vue';
import AgentDrawer from '@/components/AgentDrawer.vue';

const route = useRoute();
const router = useRouter();

const API_BASE = import.meta.env.DEV ? `http://${location.hostname}:3456` : '';

const redirecting = ref(false);
let redirectTimer: ReturnType<typeof setTimeout> | null = null;

const { session, onMessageNew } = useSessionWebSocket(
  () => route.params.id as string
);

const { messages, loading: messagesLoading, fetchMessageDetail } = useSessionMessages(
  () => route.params.id as string,
  onMessageNew,
);

// Agent drawer
const drawerVisible = ref(false);
const selectedAgent = ref<ToolCallItem | null>(null);
function openAgentDrawer(tool: ToolCallItem) {
  selectedAgent.value = tool;
  drawerVisible.value = true;
}

function onOpenAgentFromMessage(block: MessageBlock) {
  if (!block.toolUseId) return;
  const existing = session.value?.toolCalls.find((tc: ToolCallItem) => tc.toolUseId === block.toolUseId);
  if (existing) {
    openAgentDrawer(existing);
    return;
  }
  let parsedInput: Record<string, unknown> = {};
  try {
    parsedInput = block.content ? JSON.parse(block.content) : {};
  } catch {}
  const fallback: ToolCallItem = {
    sessionId: session.value?.session.sessionId ?? '',
    toolName: block.toolName ?? 'Agent',
    toolInput: parsedInput,
    toolUseId: block.toolUseId,
    timestamp: '',
    agentMeta: {
      name: parsedInput.name as string | undefined,
      description: parsedInput.description as string | undefined,
      subagentType: parsedInput.subagent_type as string | undefined,
      prompt: parsedInput.prompt as string | undefined,
    },
  };
  openAgentDrawer(fallback);
}

// Stats toggle
const showStats = ref(false);

// Computed
const projectName = computed(() => {
  if (!session.value) return '';
  if (session.value.session.name) return session.value.session.name;
  if (session.value.session.derivedName) return session.value.session.derivedName;
  const parts = session.value.session.cwd.split(/[\\/]/);
  return parts[parts.length - 1];
});

const contextPercent = computed(() =>
  session.value ? (session.value.contextUsage / session.value.contextLimit) * 100 : 0
);

const contextColor = computed(() => {
  const p = contextPercent.value;
  if (p > 80) return 'bg-danger';
  if (p > 60) return 'bg-warning';
  return 'bg-success';
});

// Uptime
const uptime = ref('');
let timer: ReturnType<typeof setInterval>;
function updateUptime() {
  if (!session.value) return;
  const ms = Date.now() - session.value.session.startedAt;
  const mins = Math.floor(ms / 60000);
  const hrs = Math.floor(mins / 60);
  uptime.value = hrs > 0 ? `${hrs}h ${mins % 60}m` : `${mins}m`;
}
onMounted(() => { updateUptime(); timer = setInterval(updateUptime, 10000); });
onUnmounted(() => {
  clearInterval(timer);
  if (redirectTimer) clearTimeout(redirectTimer);
});

// /clear 检测：当前 session 消失时，按 PID 调 REST 找重生 session，否则回 dashboard
// session-scoped 连接看不到其他 session 的 added 事件，必须走 REST。
async function findReplacement(pid: number, excludeId: string) {
  try {
    const res = await fetch(`${API_BASE}/api/sessions/find-by-pid/${pid}?excludeId=${excludeId}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.session as { session: { sessionId: string } } | null;
  } catch {
    return null;
  }
}

watch(session, async (newVal, oldVal) => {
  if (newVal) {
    if (redirectTimer) {
      clearTimeout(redirectTimer);
      redirectTimer = null;
    }
    redirecting.value = false;
    return;
  }
  if (!oldVal) return;
  const pid = oldVal.session.pid;
  const oldId = oldVal.session.sessionId;

  const immediate = await findReplacement(pid, oldId);
  if (immediate) {
    router.replace(`/session/${immediate.session.sessionId}`);
    return;
  }

  redirecting.value = true;
  if (redirectTimer) clearTimeout(redirectTimer);
  redirectTimer = setTimeout(async () => {
    redirectTimer = null;
    const replacement = await findReplacement(pid, oldId);
    if (replacement) {
      router.replace(`/session/${replacement.session.sessionId}`);
    } else {
      router.replace('/');
    }
  }, 1200);
});

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function statusLabelClass(status: string): string {
  if (status === 'busy') return 'bg-warning/20 text-warning';
  if (status === 'waiting') return 'bg-pink-500/20 text-pink-300 status-waiting';
  return 'bg-success/20 text-success';
}
</script>

<style scoped>
/* waiting 状态:呼吸式脉冲,提醒用户该会话正在等待输入 */
@keyframes waiting-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(236, 72, 153, 0.45); }
  50% { box-shadow: 0 0 7px 2px rgba(236, 72, 153, 0.65); }
}
.status-waiting {
  animation: waiting-pulse 1.2s ease-in-out infinite;
}

@keyframes waiting-dot-blink {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.35; transform: scale(0.7); }
}
.status-waiting-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background-color: currentColor;
  animation: waiting-dot-blink 1s ease-in-out infinite;
}
</style>
