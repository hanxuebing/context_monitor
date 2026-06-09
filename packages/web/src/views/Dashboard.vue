<template>
  <div>
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-2xl font-bold">活跃会话</h2>
      <div class="flex items-center gap-2">
        <span class="w-2 h-2 rounded-full" :class="connected ? 'bg-success' : 'bg-danger'"></span>
        <span class="text-sm text-muted">{{ connected ? '已连接' : '已断开' }}</span>
      </div>
    </div>

    <!-- Common Environment Bar -->
    <div v-if="sessions.length && commonSkills.length" class="mb-6 p-4 bg-card rounded-xl border border-gray-700">
      <div class="flex items-center justify-between mb-2">
        <h3 class="text-sm font-semibold flex items-center gap-2">
          <span>公共环境</span>
          <span class="text-muted font-normal text-xs">{{ commonSkills.length }} skills · 所有活跃会话共享</span>
        </h3>
        <button @click="commonExpanded = !commonExpanded" class="text-xs text-muted hover:text-white">
          {{ commonExpanded ? '收起' : '展开' }}
        </button>
      </div>
      <div v-if="commonExpanded">
        <div class="flex items-center gap-3 mb-2 text-[10px] text-muted">
          <span class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-sm bg-success/60"></span>内置/用户
          </span>
          <span class="flex items-center gap-1">
            <span class="w-2 h-2 rounded-sm bg-blue-400/60"></span>插件
          </span>
        </div>
        <div class="flex flex-wrap gap-1">
          <span v-for="skill in commonSkills" :key="skill.name"
            @click.stop="showSkillTooltip(skill, $event)"
            class="px-1.5 py-0.5 rounded text-[10px] cursor-pointer hover:opacity-80"
            :class="skill.name.includes(':') ? 'bg-blue-500/10 text-blue-400' : 'bg-success/10 text-success'">
            {{ skill.name }}
          </span>
        </div>
      </div>
    </div>

    <div v-if="sessions.length === 0" class="text-center py-20 text-muted">
      <p class="text-lg">暂无活跃的 Claude Code 会话</p>
      <p class="text-sm mt-2">启动 Claude Code 会话以查看实时监控</p>
    </div>

    <TransitionGroup v-else name="kanban" tag="div" class="kanban-board">
      <div v-for="s in sortedSessions" :key="s.session.sessionId"
        class="kanban-card bg-card rounded-xl p-5 border border-gray-700 hover:border-primary transition-colors cursor-pointer"
        :class="{ 'border-warning/50': s.session.status === 'busy' }"
        @click="$router.push(`/session/${s.session.sessionId}`)">

        <div class="flex items-start justify-between mb-3">
          <h3 class="font-semibold text-base leading-tight pr-2 flex-1 min-w-0 truncate" :title="s.session.name || s.session.derivedName || projectName(s.session.cwd)">{{ s.session.name || s.session.derivedName || projectName(s.session.cwd) }}</h3>
          <span class="px-2 py-0.5 rounded text-xs font-medium shrink-0"
            :class="s.session.status === 'busy' ? 'bg-warning/20 text-warning' : 'bg-success/20 text-success'">
            {{ s.session.status }}
          </span>
        </div>

        <p class="text-xs text-muted mb-2 truncate">{{ s.session.cwd }}</p>

        <!-- Session Basic Info -->
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted mb-3">
          <span class="px-1.5 py-0.5 bg-gray-700/50 rounded font-mono" title="进程 ID">PID {{ s.session.pid }}</span>
          <span class="px-1.5 py-0.5 bg-gray-700/50 rounded font-mono" :title="`Session ID: ${s.session.sessionId}`">{{ shortId(s.session.sessionId) }}</span>
          <span v-if="s.session.version" class="px-1.5 py-0.5 bg-gray-700/50 rounded" title="Claude Code 版本">v{{ s.session.version }}</span>
          <span v-if="s.session.kind" class="px-1.5 py-0.5 bg-gray-700/50 rounded">{{ s.session.kind }}</span>
          <span :title="`启动于 ${new Date(s.session.startedAt).toLocaleString()}`">已运行 {{ formatDuration(Date.now() - s.session.startedAt) }}</span>
        </div>

        <!-- Context Gauge -->
        <div class="mb-3">
          <div class="flex justify-between text-xs mb-1">
            <span class="text-muted">上下文</span>
            <span>{{ formatTokens(s.contextUsage) }} / {{ formatTokens(s.contextLimit) }}</span>
          </div>
          <div class="h-2 bg-gray-700 rounded-full overflow-hidden">
            <div class="h-full rounded-full transition-all duration-500"
              :class="contextColor(s.contextUsage / s.contextLimit)"
              :style="{ width: `${Math.min(100, (s.contextUsage / s.contextLimit) * 100)}%` }">
            </div>
          </div>
        </div>

        <!-- Stats Row -->
        <div class="grid grid-cols-3 gap-2 text-center mb-3">
          <div>
            <p class="text-lg font-bold text-primary">{{ s.messageCount }}</p>
            <p class="text-[10px] text-muted">消息</p>
          </div>
          <div>
            <p class="text-lg font-bold text-success">{{ formatTokens(s.cumulativeUsage.inputTokens + s.cumulativeUsage.outputTokens) }}</p>
            <p class="text-[10px] text-muted">Token</p>
          </div>
          <div>
            <p class="text-lg font-bold text-warning">{{ s.toolCalls.length }}</p>
            <p class="text-[10px] text-muted">工具</p>
          </div>
        </div>

        <!-- Model & Platform -->
        <div class="flex items-center gap-2 text-xs text-muted mb-2">
          <span>{{ s.model }}</span>
          <span class="px-1.5 py-0.5 rounded text-[10px] font-medium"
            :class="platformStyle(s.session.entrypoint)">
            {{ platformLabel(s.session.entrypoint) }}
          </span>
        </div>

        <div class="border-t border-gray-700 mb-2"></div>

        <!-- Recent Tools -->
        <div v-if="s.toolCalls.length" class="pt-2">
          <div class="flex flex-wrap gap-1">
            <span v-for="tool in recentTools(s)" :key="tool"
              class="px-1.5 py-0.5 rounded text-[10px]"
              :class="tool.startsWith('Agent:') ? 'bg-purple-500/15 text-purple-300' : 'bg-primary/10 text-primary'">
              {{ tool }}
            </span>
          </div>
        </div>

        <!-- Session-specific Skills (diff vs common) -->
        <div v-if="cardSkills(s).length" class="mt-2">
          <div class="flex flex-wrap gap-1">
            <span v-for="skill in cardSkills(s)" :key="skill.name"
              @click.stop="showSkillTooltip(skill, $event)"
              class="px-1.5 py-0.5 rounded text-[10px] cursor-pointer hover:opacity-80"
              :class="skill.name.includes(':') ? 'bg-blue-500/10 text-blue-400' : 'bg-success/10 text-success'">
              {{ skill.name }}
            </span>
          </div>
        </div>
      </div>
    </TransitionGroup>

    <!-- Skill Tooltip -->
    <Teleport to="body">
      <div v-if="tooltipSkill"
        :style="{ left: tooltipPos.x + 'px', top: tooltipPos.y + 'px' }"
        @click.stop
        class="fixed z-50 max-w-md bg-gray-800 text-white p-3 rounded-lg shadow-xl text-sm border border-gray-600">
        <div class="font-mono font-bold mb-2 text-primary text-xs">{{ tooltipSkill.name }}</div>
        <div class="text-xs text-gray-300 whitespace-pre-wrap leading-relaxed">{{ tooltipSkill.description || '(无描述)' }}</div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue';
import { useWebSocket, type SessionState, type SkillInfo } from '@/composables/useWebSocket';

const { sessions, connected } = useWebSocket();

const commonExpanded = ref(true);

const commonSkills = computed<SkillInfo[]>(() => {
  if (sessions.value.length < 2) return [];
  const sets = sessions.value.map(s => new Set((s.skills || []).map(sk => sk.name)));
  return (sessions.value[0].skills || []).filter(sk => sets.every(set => set.has(sk.name)));
});

function cardSkills(s: SessionState): SkillInfo[] {
  const commonNames = new Set(commonSkills.value.map(sk => sk.name));
  return (s.skills || []).filter(sk => !commonNames.has(sk.name));
}

const tooltipSkill = ref<SkillInfo | null>(null);
const tooltipPos = ref({ x: 0, y: 0 });

function showSkillTooltip(skill: SkillInfo, e: MouseEvent) {
  e.stopPropagation();
  tooltipSkill.value = skill;
  const x = Math.min(e.clientX + 10, window.innerWidth - 420);
  const y = Math.min(e.clientY + 10, window.innerHeight - 240);
  tooltipPos.value = { x: Math.max(10, x), y: Math.max(10, y) };
}

function hideTooltip() {
  tooltipSkill.value = null;
}

onMounted(() => document.addEventListener('click', hideTooltip));
onUnmounted(() => document.removeEventListener('click', hideTooltip));

const statusChangeOrder = ref<Map<string, number>>(new Map());
let orderCounter = 0;

watch(sessions, (newSessions, oldSessions) => {
  if (!oldSessions) return;
  const oldMap = new Map(oldSessions.map(s => [s.session.sessionId, s.session.status]));
  for (const s of newSessions) {
    const oldStatus = oldMap.get(s.session.sessionId);
    if (oldStatus && oldStatus !== s.session.status) {
      statusChangeOrder.value.set(s.session.sessionId, ++orderCounter);
    }
  }
}, { deep: true });

const sortedSessions = computed(() =>
  [...sessions.value].sort((a, b) => {
    const orderA = statusChangeOrder.value.get(a.session.sessionId) || 0;
    const orderB = statusChangeOrder.value.get(b.session.sessionId) || 0;
    if (orderA !== orderB) return orderB - orderA;
    return b.session.updatedAt - a.session.updatedAt;
  })
);

function projectName(cwd: string): string {
  const parts = cwd.split(/[\\/]/);
  return parts[parts.length - 1] || cwd;
}

function shortId(id: string): string {
  if (!id) return '';
  return id.length > 8 ? id.slice(0, 8) : id;
}

function formatDuration(ms: number): string {
  if (ms < 0) ms = 0;
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  if (hr < 24) return remMin ? `${hr}h${remMin}m` : `${hr}h`;
  const day = Math.floor(hr / 24);
  const remHr = hr % 24;
  return remHr ? `${day}d${remHr}h` : `${day}d`;
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function contextColor(ratio: number): string {
  if (ratio > 0.8) return 'bg-danger';
  if (ratio > 0.6) return 'bg-warning';
  return 'bg-success';
}

function platformLabel(entrypoint: string): string {
  if (entrypoint === 'cli') return 'CLI';
  if (entrypoint === 'claude-vscode') return 'VSCode';
  if (entrypoint) return entrypoint;
  return '未知';
}

function platformStyle(entrypoint: string): string {
  if (entrypoint === 'cli') return 'bg-cyan-500/15 text-cyan-300';
  if (entrypoint === 'claude-vscode') return 'bg-indigo-500/15 text-indigo-300';
  return 'bg-gray-500/15 text-gray-300';
}

function recentTools(s: SessionState): string[] {
  const last = s.toolCalls.slice(-10);
  const counts = new Map<string, number>();
  for (const t of last) {
    const label = t.toolName === 'Agent'
      ? `Agent: ${t.agentMeta?.subagentType || t.agentMeta?.description || 'subagent'}`
      : t.toolName;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name]) => name);
}
</script>

<style scoped>
.kanban-board {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.kanban-card {
  width: 320px;
}

.kanban-move,
.kanban-enter-active,
.kanban-leave-active {
  transition: all 0.4s cubic-bezier(0.25, 0.8, 0.25, 1);
}

.kanban-enter-from {
  opacity: 0;
  transform: scale(0.9) translateY(-10px);
}

.kanban-leave-to {
  opacity: 0;
  transform: scale(0.9) translateY(10px);
}

.kanban-leave-active {
  position: absolute;
}
</style>
