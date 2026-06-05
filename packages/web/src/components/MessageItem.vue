<template>
  <div class="flex items-start gap-3 px-4 py-3 rounded-lg cursor-pointer transition-colors"
    :class="[
      expanded ? 'bg-surface/80' : 'hover:bg-surface/50',
      roleClasses
    ]"
    @click="toggleExpand">
    <!-- Role badge -->
    <div class="shrink-0 mt-0.5">
      <span class="inline-flex items-center justify-center w-6 h-6 rounded text-xs font-bold"
        :class="badgeClass">
        {{ roleIcon }}
      </span>
    </div>

    <!-- Content -->
    <div class="flex-1 min-w-0">
      <div class="flex items-center gap-2 mb-0.5">
        <span class="text-xs font-medium" :class="labelClass">{{ roleLabel }}</span>
        <span v-if="message.subtype" class="text-xs text-muted">{{ message.subtype }}</span>
        <span v-if="message.attachmentType" class="text-xs text-muted">{{ message.attachmentType }}</span>
        <span v-if="message.model" class="text-xs px-1.5 py-0.5 rounded border" :class="modelTagClass">{{ message.model }}</span>
      </div>

      <!-- Summary -->
      <p v-if="!expanded" class="text-sm text-text/80 truncate">{{ message.summary }}</p>

      <!-- Expanded content -->
      <div v-else class="text-sm space-y-2 mt-1">
        <div v-if="detailLoading" class="text-muted animate-pulse">加载中...</div>
        <div v-else-if="detail?.blocks">
          <div v-for="(block, i) in detail.blocks" :key="i" class="rounded p-2"
            :class="blockBgClass(block.type)">
            <div class="flex items-center gap-1 mb-1" v-if="block.type !== 'text'">
              <span class="text-xs font-medium opacity-60">{{ blockLabel(block) }}</span>
            </div>
            <pre class="whitespace-pre-wrap break-words text-xs leading-relaxed max-h-60 overflow-y-auto">{{ block.content }}</pre>
          </div>
        </div>
        <p v-else class="text-text/80">{{ message.summary }}</p>
      </div>
    </div>

    <!-- Right meta -->
    <div class="shrink-0 flex flex-col items-end gap-1">
      <span class="text-xs text-muted">{{ formatTime(message.timestamp) }}</span>
      <span v-if="message.tokens" class="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary">
        {{ formatTokens(message.tokens) }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { TranscriptMessage, MessageBlock } from '@/composables/useSessionMessages';

const props = defineProps<{
  message: TranscriptMessage;
  fetchDetail: (id: string) => Promise<TranscriptMessage | null>;
}>();

const expanded = ref(false);
const detail = ref<TranscriptMessage | null>(null);
const detailLoading = ref(false);

async function toggleExpand() {
  expanded.value = !expanded.value;
  if (expanded.value && !detail.value) {
    detailLoading.value = true;
    detail.value = await props.fetchDetail(props.message.id);
    detailLoading.value = false;
  }
}

const roleIcon = computed(() => {
  switch (props.message.role) {
    case 'user': return 'U';
    case 'assistant': return 'A';
    case 'system': return 'S';
    case 'attachment': return '+';
  }
});

const roleLabel = computed(() => {
  switch (props.message.role) {
    case 'user': return 'User';
    case 'assistant': return 'Assistant';
    case 'system': return 'System';
    case 'attachment': return 'Attachment';
  }
});

const badgeClass = computed(() => {
  switch (props.message.role) {
    case 'user': return 'bg-blue-500/20 text-blue-400';
    case 'assistant': return 'bg-purple-500/20 text-purple-400';
    case 'system': return 'bg-gray-500/20 text-gray-400';
    case 'attachment': return 'bg-green-500/20 text-green-400';
  }
});

const labelClass = computed(() => {
  switch (props.message.role) {
    case 'user': return 'text-blue-400';
    case 'assistant': return 'text-purple-400';
    case 'system': return 'text-gray-400';
    case 'attachment': return 'text-green-400';
  }
});

const modelTagClass = computed(() => {
  const m = (props.message.model || '').toLowerCase();
  if (m.includes('opus')) return 'border-orange-500/40 text-orange-300 bg-orange-500/10';
  if (m.includes('sonnet')) return 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10';
  if (m.includes('haiku')) return 'border-green-500/40 text-green-300 bg-green-500/10';
  return 'border-gray-500/40 text-muted bg-surface';
});

const roleClasses = computed(() => {
  if (props.message.role === 'system' && props.message.subtype === 'api_error') {
    return 'border-l-2 border-danger/50';
  }
  return '';
});

function blockBgClass(type: string) {
  switch (type) {
    case 'thinking': return 'bg-yellow-500/5 border border-yellow-500/20';
    case 'tool_use': return 'bg-primary/5 border border-primary/20';
    case 'tool_result': return 'bg-blue-500/5 border border-blue-500/20';
    default: return 'bg-surface';
  }
}

function blockLabel(block: MessageBlock) {
  if (block.type === 'thinking') return 'thinking';
  if (block.type === 'tool_use') return `tool: ${block.toolName}`;
  if (block.type === 'tool_result') return 'result';
  return '';
}

function formatTime(ts: string): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString();
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}
</script>
