import { createReadStream } from 'fs';
import { readdir, stat } from 'fs/promises';
import { createInterface } from 'readline';
import { join } from 'path';
import { CLAUDE_HOME, decodePath, normalizeModelName } from '../config.js';
import type { HistorySession, HistoryResponse, TokenUsage } from '../types.js';

const PROJECTS_DIR = join(CLAUDE_HOME, 'projects');

interface ScanParams {
  page?: number;
  pageSize?: number;
  project?: string;
  sortBy?: string;
  sortOrder?: string;
  search?: string;
}

export class HistoryScanner {
  private cache = new Map<string, HistorySession>();
  private fileMtimes = new Map<string, number>();
  private refreshInterval: ReturnType<typeof setInterval> | null = null;
  private activeSessionIds = new Set<string>();
  lastScanTime = '';

  async start() {
    await this.fullScan();
    this.refreshInterval = setInterval(() => this.incrementalRefresh(), 60_000);
  }

  stop() {
    if (this.refreshInterval) clearInterval(this.refreshInterval);
  }

  setActiveSessionIds(ids: string[]) {
    this.activeSessionIds = new Set(ids);
    for (const [id, session] of this.cache) {
      session.isActive = this.activeSessionIds.has(id);
    }
  }

  async refresh() {
    await this.incrementalRefresh();
  }

  getAll(params: ScanParams): HistoryResponse {
    let sessions = Array.from(this.cache.values());

    if (params.project) {
      sessions = sessions.filter(s => s.project === params.project || s.projectName === params.project);
    }
    if (params.search) {
      const q = params.search.toLowerCase();
      sessions = sessions.filter(s => s.title.toLowerCase().includes(q));
    }

    const sortBy = params.sortBy || 'startedAt';
    const sortOrder = params.sortOrder || 'desc';
    sessions.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'startedAt': cmp = a.startedAt.localeCompare(b.startedAt); break;
        case 'endedAt': cmp = a.endedAt.localeCompare(b.endedAt); break;
        case 'tokens': cmp = (a.totalInputTokens + a.totalOutputTokens) - (b.totalInputTokens + b.totalOutputTokens); break;
        case 'duration': cmp = a.durationMs - b.durationMs; break;
        default: cmp = a.startedAt.localeCompare(b.startedAt);
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });

    const projects = [...new Set(Array.from(this.cache.values()).map(s => s.project))].sort();
    const total = sessions.length;
    const page = params.page || 1;
    const pageSize = params.pageSize || 50;
    const start = (page - 1) * pageSize;
    const paged = sessions.slice(start, start + pageSize);

    return { sessions: paged, total, page, pageSize, projects, lastScanTime: this.lastScanTime };
  }

  private async fullScan() {
    console.log('[HistoryScanner] Starting full scan...');
    try {
      const dirs = await readdir(PROJECTS_DIR);
      for (const dir of dirs) {
        if (dir === 'subagents') continue;
        await this.scanProjectDir(dir);
      }
    } catch (e) {
      console.log(`[HistoryScanner] Projects dir not found: ${e}`);
    }
    this.lastScanTime = new Date().toISOString();
    console.log(`[HistoryScanner] Scan complete. ${this.cache.size} sessions found.`);
  }

  private async incrementalRefresh() {
    try {
      const dirs = await readdir(PROJECTS_DIR);
      for (const dir of dirs) {
        if (dir === 'subagents') continue;
        await this.scanProjectDir(dir);
      }
    } catch {}
    this.lastScanTime = new Date().toISOString();
  }

  private async scanProjectDir(dirName: string) {
    const dirPath = join(PROJECTS_DIR, dirName);
    let entries: string[];
    try {
      entries = await readdir(dirPath);
    } catch {
      return;
    }

    const project = decodePath(dirName);
    const projectName = project.split(/[\\/]/).pop() || dirName;

    for (const file of entries) {
      if (!file.endsWith('.jsonl')) continue;
      const filePath = join(dirPath, file);

      try {
        const fileStat = await stat(filePath);
        const mtime = fileStat.mtimeMs;
        const cached = this.fileMtimes.get(filePath);
        if (cached && cached === mtime) continue;

        const sessionId = file.replace('.jsonl', '');
        const session = await this.parseTranscript(filePath, sessionId, project, projectName);
        if (session) {
          session.isActive = this.activeSessionIds.has(sessionId);
          this.cache.set(sessionId, session);
        }
        this.fileMtimes.set(filePath, mtime);
      } catch {}
    }
  }

  private parseTranscript(filePath: string, sessionId: string, project: string, projectName: string): Promise<HistorySession | null> {
    return new Promise((resolve) => {
      let firstTimestamp = '';
      let lastTimestamp = '';
      let title = '';
      let model = '';
      let version = '';
      let totalInput = 0;
      let totalOutput = 0;
      let totalCacheRead = 0;
      let totalCacheWrite = 0;
      let toolCallCount = 0;
      let messageCount = 0;

      const rl = createInterface({
        input: createReadStream(filePath, { encoding: 'utf-8' }),
        crlfDelay: Infinity,
      });

      rl.on('line', (line) => {
        if (!line.trim()) return;
        let event: any;
        try {
          event = JSON.parse(line);
        } catch {
          return;
        }

        if (event.timestamp) {
          if (!firstTimestamp) firstTimestamp = event.timestamp;
          lastTimestamp = event.timestamp;
        }

        if (event.version && !version) {
          version = event.version;
        }

        if (event.type === 'user' && !event.isMeta && !title) {
          const content = event.message?.content || '';
          if (typeof content === 'string' && content.length > 5) {
            const cleaned = content
              .replace(/<[^>]+>/g, '')
              .replace(/\s+/g, ' ')
              .trim();
            if (cleaned.length > 5 &&
                !cleaned.startsWith('Failed to') &&
                !cleaned.startsWith('/') &&
                !/^(plugin|mcp|clear|help|config|compact)\b/.test(cleaned)) {
              title = cleaned.slice(0, 100);
            }
          }
        }

        if (event.type === 'assistant' && event.message) {
          messageCount++;
          if (event.message.model) {
            model = event.message.model;
          }
          if (event.message.usage) {
            const u = event.message.usage;
            const usage: TokenUsage = {
              inputTokens: u.input_tokens || 0,
              outputTokens: u.output_tokens || 0,
              cacheReadInputTokens: u.cache_read_input_tokens || 0,
              cacheCreationInputTokens: u.cache_creation_input_tokens || 0,
            };
            totalInput += usage.inputTokens;
            totalOutput += usage.outputTokens;
            totalCacheRead += usage.cacheReadInputTokens;
            totalCacheWrite += usage.cacheCreationInputTokens;
          }
          if (event.message.content && Array.isArray(event.message.content)) {
            for (const block of event.message.content) {
              if (block.type === 'tool_use') toolCallCount++;
            }
          }
        }

        if (event.type === 'user' && !event.isMeta) {
          messageCount++;
        }
      });

      rl.on('close', () => {
        if (!firstTimestamp) {
          resolve(null);
          return;
        }
        const start = new Date(firstTimestamp).getTime();
        const end = new Date(lastTimestamp).getTime();
        resolve({
          sessionId,
          project,
          projectName,
          title: title || '(无标题)',
          model: normalizeModelName(model || 'unknown'),
          startedAt: firstTimestamp,
          endedAt: lastTimestamp,
          durationMs: end - start,
          totalInputTokens: totalInput,
          totalOutputTokens: totalOutput,
          totalCacheReadTokens: totalCacheRead,
          totalCacheWriteTokens: totalCacheWrite,
          toolCallCount,
          messageCount,
          isActive: false,
          version,
        });
      });

      rl.on('error', () => resolve(null));
    });
  }
}
