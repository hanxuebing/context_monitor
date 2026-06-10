<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="visible" class="fixed inset-0 z-50 flex justify-end" @click.self="$emit('close')">
        <div class="w-[640px] max-w-[85vw] h-full bg-surface border-l border-gray-700 shadow-2xl overflow-y-auto text-text">
          <!-- Header -->
          <div class="sticky top-0 bg-card border-b border-gray-700 px-6 py-5 flex items-center justify-between">
            <div class="flex items-center gap-3">
              <span class="text-xl font-bold text-text">子代理详情</span>
              <span v-if="tool.agentMeta?.subagentType"
                class="px-2.5 py-1 rounded text-xs font-medium bg-primary/15 text-primary">
                {{ tool.agentMeta.subagentType }}
              </span>
            </div>
            <button @click="$emit('close')" class="text-muted hover:text-text text-2xl leading-none">&times;</button>
          </div>

          <div class="p-6 space-y-6">
            <!-- 基本信息 -->
            <div class="bg-card rounded-xl p-5 border border-gray-700 space-y-3">
              <h4 class="text-sm font-semibold text-muted uppercase tracking-wide">基本信息</h4>
              <div class="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span class="text-muted">名称：</span>
                  <span class="font-mono text-text">{{ tool.agentMeta?.name || '(未命名)' }}</span>
                </div>
                <div>
                  <span class="text-muted">类型：</span>
                  <span class="font-mono text-text">{{ tool.agentMeta?.subagentType || 'general-purpose' }}</span>
                </div>
                <div class="col-span-2">
                  <span class="text-muted">描述：</span>
                  <span class="text-text">{{ tool.agentMeta?.description || '-' }}</span>
                </div>
                <div class="col-span-2">
                  <span class="text-muted">时间：</span>
                  <span class="text-text">{{ formatTime(tool.timestamp) }}</span>
                </div>
              </div>
            </div>

            <!-- 执行统计 -->
            <div class="bg-card rounded-xl p-5 border border-gray-700 space-y-3">
              <h4 class="text-sm font-semibold text-muted uppercase tracking-wide">执行统计</h4>
              <div v-if="tool.agentResult" class="grid grid-cols-3 gap-4">
                <div class="text-center">
                  <p class="text-2xl font-bold text-primary">{{ formatTokens(tool.agentResult.subagentTokens || 0) }}</p>
                  <p class="text-xs text-muted mt-1">Tokens</p>
                </div>
                <div class="text-center">
                  <p class="text-2xl font-bold text-success">{{ tool.agentResult.toolUses ?? '-' }}</p>
                  <p class="text-xs text-muted mt-1">工具调用</p>
                </div>
                <div class="text-center">
                  <p class="text-2xl font-bold text-warning">{{ formatDuration(tool.agentResult.durationMs) }}</p>
                  <p class="text-xs text-muted mt-1">耗时</p>
                </div>
              </div>
              <div v-else class="flex items-center gap-3 text-sm text-muted">
                <span class="relative flex h-2.5 w-2.5">
                  <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary/60"></span>
                  <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary"></span>
                </span>
                <span class="animate-pulse">等待执行完成...</span>
              </div>
            </div>

            <!-- Prompt -->
            <div class="bg-card rounded-xl p-5 border border-gray-700 space-y-3">
              <div class="flex items-center justify-between">
                <h4 class="text-sm font-semibold text-muted uppercase tracking-wide">Prompt</h4>
                <button @click="promptExpanded = !promptExpanded" class="text-xs text-primary hover:underline">
                  {{ promptExpanded ? '收起' : '展开' }}
                </button>
              </div>
              <div class="relative" :class="promptExpanded ? '' : 'max-h-40 overflow-hidden'">
                <div v-if="promptHtml" class="markdown-body text-sm" v-html="promptHtml"></div>
                <pre v-else class="text-sm font-mono whitespace-pre-wrap break-words text-text/90 m-0">{{ tool.agentMeta?.prompt || '(无)' }}</pre>
                <div v-if="!promptExpanded && (tool.agentMeta?.prompt?.length || 0) > 200"
                  class="absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-card to-transparent pointer-events-none"></div>
              </div>
            </div>

            <!-- 返回结果 -->
            <div v-if="tool.agentResult?.result" class="bg-card rounded-xl p-5 border border-gray-700 space-y-3">
              <div class="flex items-center justify-between">
                <h4 class="text-sm font-semibold text-muted uppercase tracking-wide">返回结果</h4>
                <div class="flex items-center gap-3">
                  <button @click="copyResult" class="text-xs text-primary hover:underline">
                    {{ copied ? '已复制' : '复制' }}
                  </button>
                  <button @click="resultExpanded = !resultExpanded" class="text-xs text-primary hover:underline">
                    {{ resultExpanded ? '收起' : '展开' }}
                  </button>
                </div>
              </div>
              <div class="relative" :class="resultExpanded ? '' : 'max-h-60 overflow-hidden'">
                <div v-if="resultHtml" class="markdown-body text-sm" v-html="resultHtml"></div>
                <pre v-else class="text-sm font-mono whitespace-pre-wrap break-words text-text/90 m-0">{{ tool.agentResult.result }}</pre>
                <div v-if="!resultExpanded && (tool.agentResult.result?.length || 0) > 300"
                  class="absolute bottom-0 left-0 right-0 h-10 bg-gradient-to-t from-card to-transparent pointer-events-none"></div>
              </div>
            </div>

            <!-- MCP 工具提示 -->
            <div v-if="mcpHints.length" class="bg-card rounded-xl p-5 border border-gray-700 space-y-3">
              <h4 class="text-sm font-semibold text-muted uppercase tracking-wide">可用 MCP 工具</h4>
              <div class="flex flex-wrap gap-2">
                <span v-for="mcp in mcpHints" :key="mcp"
                  class="px-2.5 py-1 bg-primary/10 text-primary rounded text-xs font-mono">
                  {{ mcp }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue';
import type { ToolCallItem } from '@/composables/useWebSocket';
import { renderMarkdown, looksLikeMarkdown } from '@/composables/useMarkdown';

const props = defineProps<{
  visible: boolean;
  tool: ToolCallItem;
}>();

defineEmits<{
  close: [];
}>();

const promptExpanded = ref(true);
const resultExpanded = ref(false);
const copied = ref(false);

async function copyResult() {
  const text = props.tool.agentResult?.result;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
    setTimeout(() => { copied.value = false; }, 1500);
  } catch {}
}

const promptHtml = computed(() => {
  const text = props.tool.agentMeta?.prompt;
  if (!text) return '';
  return looksLikeMarkdown(text) ? renderMarkdown(text) : '';
});

const resultHtml = computed(() => {
  const text = props.tool.agentResult?.result;
  if (!text) return '';
  return looksLikeMarkdown(text) ? renderMarkdown(text) : '';
});

const mcpHints = computed(() => {
  const prompt = props.tool.agentMeta?.prompt || '';
  const matches = prompt.match(/mcp__\w+/g);
  return matches ? [...new Set(matches)] : [];
});

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function formatDuration(ms?: number): string {
  if (!ms) return '-';
  if (ms >= 60_000) return (ms / 60_000).toFixed(1) + 'm';
  return (ms / 1000).toFixed(1) + 's';
}

function formatTime(ts: string): string {
  return new Date(ts).toLocaleTimeString();
}
</script>

<style scoped>
.drawer-enter-active,
.drawer-leave-active {
  transition: all 0.3s ease;
}
.drawer-enter-active > div:last-child,
.drawer-leave-active > div:last-child {
  transition: transform 0.3s ease;
}
.drawer-enter-from,
.drawer-leave-to {
  background-color: transparent;
}
.drawer-enter-from > div:last-child,
.drawer-leave-to > div:last-child {
  transform: translateX(100%);
}
</style>
