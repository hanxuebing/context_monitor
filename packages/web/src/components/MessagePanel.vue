<template>
  <div class="flex flex-col h-full">
    <!-- Filter bar -->
    <div class="shrink-0 flex items-center gap-2 px-4 py-2 border-b border-gray-700">
      <button v-for="role in roles" :key="role.value"
        class="px-2 py-1 rounded text-xs font-medium transition-colors"
        :class="activeRoles.has(role.value) ? role.activeClass : 'bg-surface text-muted hover:text-text'"
        @click="toggleRole(role.value)">
        {{ role.label }}
      </button>
      <span class="ml-auto text-xs text-muted">{{ filteredMessages.length }} / {{ messages.length }}</span>
    </div>

    <!-- Message list -->
    <div ref="listRef" class="flex-1 overflow-y-auto" @scroll="onScroll">
      <div v-if="loading" class="flex items-center justify-center py-8">
        <span class="text-muted animate-pulse">加载消息中...</span>
      </div>
      <div v-else-if="filteredMessages.length === 0" class="flex items-center justify-center py-8">
        <span class="text-muted">暂无消息</span>
      </div>
      <div v-else class="divide-y divide-gray-700/50">
        <template v-for="msg in filteredMessages" :key="msg.id">
          <div :class="{ 'opacity-40': isStale(msg) }">
            <MessageItem
              :message="msg"
              :fetch-detail="fetchMessageDetail"
              @open-agent="$emit('openAgent', $event)"
            />
          </div>
          <div
            v-if="isBoundary(msg)"
            class="px-4 py-2 bg-amber-500/10 border-y border-amber-500/30 text-xs text-amber-300/90 text-center"
          >
            ↓ 以下消息已被 /compact 压缩，对当前对话不再生效
          </div>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onMounted } from 'vue';
import MessageItem from './MessageItem.vue';
import type { TranscriptMessage, MessageBlock } from '@/composables/useSessionMessages';

const props = defineProps<{
  messages: TranscriptMessage[];
  loading: boolean;
  fetchMessageDetail: (id: string) => Promise<TranscriptMessage | null>;
}>();

defineEmits<{
  openAgent: [block: MessageBlock];
}>();

const roles = [
  { value: 'user', label: 'User', activeClass: 'bg-blue-500/20 text-blue-400' },
  { value: 'assistant', label: 'Assistant', activeClass: 'bg-purple-500/20 text-purple-400' },
  { value: 'system', label: 'System', activeClass: 'bg-gray-500/20 text-gray-300' },
  { value: 'attachment', label: 'Attachment', activeClass: 'bg-green-500/20 text-green-400' },
];

const activeRoles = ref(new Set(['user', 'assistant', 'system', 'attachment']));
const listRef = ref<HTMLElement | null>(null);
const autoScroll = ref(true);

function toggleRole(role: string) {
  if (activeRoles.value.has(role)) {
    activeRoles.value.delete(role);
  } else {
    activeRoles.value.add(role);
  }
}

const filteredMessages = computed(() =>
  props.messages
    .filter(m => activeRoles.value.has(m.role))
    .slice()
    .sort((a, b) => {
      const ta = new Date(a.timestamp).getTime();
      const tb = new Date(b.timestamp).getTime();
      if (tb !== ta) return tb - ta;
      // 时间戳相同时保持原数组顺序（数组里靠前的更"新"，因为 WS 是 unshift）
      return props.messages.indexOf(a) - props.messages.indexOf(b);
    })
);

const compactBoundaryTs = computed(() => {
  // filteredMessages 已经按时间戳从新到旧排，find 命中即最近一次 compact_boundary
  const b = filteredMessages.value.find(
    m => m.role === 'system' && m.subtype === 'compact_boundary'
  );
  return b ? new Date(b.timestamp).getTime() : null;
});

function isBoundary(m: TranscriptMessage): boolean {
  return m.role === 'system' && m.subtype === 'compact_boundary';
}

function isStale(m: TranscriptMessage): boolean {
  if (compactBoundaryTs.value === null) return false;
  if (isBoundary(m)) return false;
  return new Date(m.timestamp).getTime() < compactBoundaryTs.value;
}

function onScroll() {
  if (!listRef.value) return;
  autoScroll.value = listRef.value.scrollTop < 50;
}

watch(() => props.messages.length, () => {
  if (autoScroll.value) {
    nextTick(() => {
      if (listRef.value) {
        listRef.value.scrollTop = 0;
      }
    });
  }
});
</script>
