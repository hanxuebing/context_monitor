<template>
  <div class="flex flex-col h-full">
    <!-- Header -->
    <div class="shrink-0 flex items-center gap-2 px-4 py-2 border-b border-gray-700">
      <h3 class="text-sm font-semibold">工具调用</h3>
      <span class="text-xs text-muted">({{ tools.length }})</span>
      <!-- Filter -->
      <input v-model="filter" placeholder="筛选工具..."
        class="ml-auto w-32 px-2 py-1 text-xs rounded bg-surface border border-gray-600 text-text placeholder-muted focus:outline-none focus:border-primary" />
    </div>

    <!-- Tool list -->
    <div class="flex-1 overflow-y-auto">
      <div v-if="filteredTools.length === 0" class="flex items-center justify-center py-8">
        <span class="text-muted text-sm">暂无工具调用</span>
      </div>
      <div v-else class="divide-y divide-gray-700/50">
        <div v-for="tool in filteredTools" :key="tool.toolUseId"
          class="py-2 px-4 transition-colors"
          :class="tool.toolName === 'Agent'
            ? 'cursor-pointer border-l-2 border-purple-500/50 hover:bg-purple-500/5'
            : 'hover:bg-surface/50'"
          @click="tool.toolName === 'Agent' && $emit('openAgent', tool)">
          <template v-if="tool.toolName === 'Agent'">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-purple-400 text-xs">&#9670;</span>
                <span class="font-mono text-sm text-purple-400">{{ tool.toolName }}</span>
                <span v-if="tool.agentMeta?.subagentType"
                  class="px-1.5 py-0.5 rounded text-xs bg-purple-500/15 text-purple-300 shrink-0">
                  {{ tool.agentMeta.subagentType }}
                </span>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span v-if="tool.agentResult" class="text-xs text-success">
                  {{ formatTokens(tool.agentResult.subagentTokens || 0) }} tok
                </span>
                <span class="text-xs text-muted">{{ formatTime(tool.timestamp) }}</span>
              </div>
            </div>
            <div v-if="agentSummary(tool)" class="mt-1 pl-4 text-xs text-muted line-clamp-2">
              {{ agentSummary(tool) }}
            </div>
          </template>
          <div v-else class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="font-mono text-sm text-primary">{{ tool.toolName }}</span>
              <span v-if="toolSummary(tool)" class="text-xs text-muted truncate">
                {{ toolSummary(tool) }}
              </span>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="text-xs text-muted">{{ formatTime(tool.timestamp) }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { ToolCallItem } from '@/composables/useWebSocket';

const props = defineProps<{
  tools: ToolCallItem[];
}>();

defineEmits<{
  openAgent: [tool: ToolCallItem];
}>();

const filter = ref('');

const filteredTools = computed(() => {
  const reversed = [...props.tools].reverse();
  if (!filter.value) return reversed;
  const q = filter.value.toLowerCase();
  return reversed.filter(t =>
    t.toolName.toLowerCase().includes(q) ||
    t.agentMeta?.description?.toLowerCase().includes(q)
  );
});

function toolSummary(tool: ToolCallItem): string {
  const input = tool.toolInput;
  if (tool.toolName === 'Bash' || tool.toolName === 'PowerShell') return (input.command as string || '').slice(0, 60);
  if (tool.toolName === 'Read') return (input.file_path as string || '').split(/[\\/]/).pop() || '';
  if (tool.toolName === 'Edit' || tool.toolName === 'Write') return (input.file_path as string || '').split(/[\\/]/).pop() || '';
  if (tool.toolName === 'Grep') return (input.pattern as string || '').slice(0, 40);
  if (tool.toolName === 'Glob') return (input.pattern as string || '').slice(0, 40);
  if (tool.toolName === 'Skill') return input.skill as string || '';
  return '';
}

function agentSummary(tool: ToolCallItem): string {
  const meta = tool.agentMeta;
  if (!meta) return '';
  if (meta.description) return meta.description;
  if (meta.name) return meta.name;
  if (meta.prompt) return meta.prompt.slice(0, 80);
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
