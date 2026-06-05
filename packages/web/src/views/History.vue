<template>
  <div>
    <div class="flex items-center justify-between mb-6">
      <h2 class="text-2xl font-bold">历史记录</h2>
      <div class="flex items-center gap-3">
        <span class="text-xs text-muted">最后扫描: {{ lastScanTime }}</span>
        <button @click="doRefresh" :disabled="loading"
          class="px-3 py-1 rounded text-sm bg-primary/20 text-primary hover:bg-primary/30 transition disabled:opacity-50">
          {{ loading ? '扫描中...' : '刷新' }}
        </button>
      </div>
    </div>

    <!-- Filters -->
    <div class="flex flex-wrap gap-3 mb-6">
      <select v-model="filters.project"
        class="bg-card border border-gray-700 rounded px-3 py-1.5 text-sm focus:border-primary outline-none">
        <option value="">所有项目</option>
        <option v-for="p in projects" :key="p" :value="p">{{ shortPath(p) }}</option>
      </select>
      <input v-model="filters.search" placeholder="搜索标题..."
        class="bg-card border border-gray-700 rounded px-3 py-1.5 text-sm focus:border-primary outline-none w-64" />
      <select v-model="filters.sortBy"
        class="bg-card border border-gray-700 rounded px-3 py-1.5 text-sm focus:border-primary outline-none">
        <option value="startedAt">按时间</option>
        <option value="tokens">按 Token</option>
        <option value="duration">按时长</option>
      </select>
      <button @click="toggleOrder"
        class="bg-card border border-gray-700 rounded px-3 py-1.5 text-sm hover:border-primary transition">
        {{ filters.sortOrder === 'desc' ? '↓ 降序' : '↑ 升序' }}
      </button>
    </div>

    <!-- Table -->
    <div class="bg-card rounded-xl border border-gray-700 overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead class="bg-gray-800/50">
            <tr>
              <th class="text-left px-4 py-3 font-medium text-muted">状态</th>
              <th class="text-left px-4 py-3 font-medium text-muted">标题</th>
              <th class="text-left px-4 py-3 font-medium text-muted">项目</th>
              <th class="text-left px-4 py-3 font-medium text-muted">模型</th>
              <th class="text-right px-4 py-3 font-medium text-muted">时长</th>
              <th class="text-right px-4 py-3 font-medium text-muted">消息</th>
              <th class="text-right px-4 py-3 font-medium text-muted">Token</th>
              <th class="text-right px-4 py-3 font-medium text-muted">时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in sessions" :key="s.sessionId"
              class="border-t border-gray-700/50 hover:bg-gray-800/30 transition cursor-pointer"
              :class="{ 'bg-success/5': s.isActive }"
              @click="onRowClick(s)">
              <td class="px-4 py-3">
                <span class="w-2.5 h-2.5 rounded-full inline-block"
                  :class="s.isActive ? 'bg-success' : 'bg-gray-600'"></span>
              </td>
              <td class="px-4 py-3 max-w-xs truncate" :title="s.title">{{ s.title }}</td>
              <td class="px-4 py-3 text-muted">{{ s.projectName }}</td>
              <td class="px-4 py-3">
                <span class="px-1.5 py-0.5 rounded text-xs bg-primary/10 text-primary">{{ s.model }}</span>
              </td>
              <td class="px-4 py-3 text-right text-muted">{{ formatDuration(s.durationMs) }}</td>
              <td class="px-4 py-3 text-right">{{ s.messageCount }}</td>
              <td class="px-4 py-3 text-right">{{ formatTokens(s.totalInputTokens + s.totalOutputTokens) }}</td>
              <td class="px-4 py-3 text-right text-muted text-xs">{{ formatTime(s.startedAt) }}</td>
            </tr>
            <tr v-if="sessions.length === 0 && !loading">
              <td colspan="8" class="px-4 py-12 text-center text-muted">暂无历史会话数据</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Pagination -->
    <div v-if="total > pageSize" class="flex items-center justify-between mt-4">
      <span class="text-sm text-muted">共 {{ total }} 条记录</span>
      <div class="flex gap-2">
        <button @click="goPage(filters.page - 1)" :disabled="filters.page <= 1"
          class="px-3 py-1 rounded text-sm bg-card border border-gray-700 hover:border-primary disabled:opacity-30">
          上一页
        </button>
        <span class="px-3 py-1 text-sm">{{ filters.page }} / {{ totalPages }}</span>
        <button @click="goPage(filters.page + 1)" :disabled="filters.page >= totalPages"
          class="px-3 py-1 rounded text-sm bg-card border border-gray-700 hover:border-primary disabled:opacity-30">
          下一页
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, watch, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';

interface HistorySession {
  sessionId: string;
  project: string;
  projectName: string;
  title: string;
  model: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheReadTokens: number;
  totalCacheWriteTokens: number;
  toolCallCount: number;
  messageCount: number;
  isActive: boolean;
  version: string;
}

const router = useRouter();
const sessions = ref<HistorySession[]>([]);
const total = ref(0);
const projects = ref<string[]>([]);
const lastScanTime = ref('');
const loading = ref(false);
const pageSize = 50;

const filters = reactive({
  project: '',
  search: '',
  sortBy: 'startedAt',
  sortOrder: 'desc',
  page: 1,
});

const totalPages = computed(() => Math.ceil(total.value / pageSize));

const apiBase = import.meta.env.DEV ? `http://${location.hostname}:3456` : '';

async function fetchHistory() {
  loading.value = true;
  try {
    const params = new URLSearchParams({
      page: String(filters.page),
      pageSize: String(pageSize),
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    });
    if (filters.project) params.set('project', filters.project);
    if (filters.search) params.set('search', filters.search);

    const res = await fetch(`${apiBase}/api/history?${params}`);
    const data = await res.json();
    sessions.value = data.sessions;
    total.value = data.total;
    projects.value = data.projects;
    lastScanTime.value = data.lastScanTime ? new Date(data.lastScanTime).toLocaleString() : '';
  } catch (e) {
    console.error('Failed to fetch history:', e);
  } finally {
    loading.value = false;
  }
}

async function doRefresh() {
  loading.value = true;
  try {
    await fetch(`${apiBase}/api/history/refresh`, { method: 'POST' });
    await fetchHistory();
  } finally {
    loading.value = false;
  }
}

function toggleOrder() {
  filters.sortOrder = filters.sortOrder === 'desc' ? 'asc' : 'desc';
}

function goPage(p: number) {
  filters.page = p;
}

function onRowClick(s: HistorySession) {
  if (s.isActive) {
    router.push(`/session/${s.sessionId}`);
  }
}

function shortPath(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts.slice(-2).join('/');
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return String(n);
}

function formatDuration(ms: number): string {
  if (ms < 60_000) return Math.round(ms / 1000) + 's';
  if (ms < 3_600_000) return Math.round(ms / 60_000) + 'm';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.round((ms % 3_600_000) / 60_000);
  return `${h}h${m}m`;
}

function formatTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: '2-digit', day: '2-digit' }) + ' ' +
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => [filters.project, filters.search, filters.sortBy, filters.sortOrder], () => {
  filters.page = 1;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(fetchHistory, 300);
});
watch(() => filters.page, fetchHistory);

onMounted(fetchHistory);
</script>
