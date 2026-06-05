import { watch } from 'chokidar';
import { readFile, readdir } from 'fs/promises';
import { join } from 'path';
import { EventEmitter } from 'events';
import { exec } from 'child_process';
import { promisify } from 'util';
import { CLAUDE_HOME } from '../config.js';
import type { ActiveSession } from '../types.js';

const execAsync = promisify(exec);
const SESSIONS_DIR = join(CLAUDE_HOME, 'sessions');
const STATUS_POLL_INTERVAL = 3000;

export class SessionWatcher extends EventEmitter {
  private sessions = new Map<string, ActiveSession>();
  private pidCheckInterval: ReturnType<typeof setInterval> | null = null;
  private statusPollInterval: ReturnType<typeof setInterval> | null = null;

  async start() {
    await this.scanExisting();

    const watcher = watch(SESSIONS_DIR, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 200 },
    });

    watcher.on('add', (filePath) => this.onFileAdded(filePath));
    watcher.on('change', (filePath) => this.onFileChanged(filePath));
    watcher.on('unlink', (filePath) => this.onFileRemoved(filePath));

    this.pidCheckInterval = setInterval(() => this.checkPids(), 5000);
    this.statusPollInterval = setInterval(() => this.pollStatus(), STATUS_POLL_INTERVAL);
    console.log(`[SessionWatcher] Watching ${SESSIONS_DIR}`);
  }

  getActiveSessions(): ActiveSession[] {
    return Array.from(this.sessions.values());
  }

  private async scanExisting() {
    try {
      const files = await readdir(SESSIONS_DIR);
      console.log(`[SessionWatcher] Found ${files.length} files in sessions dir`);
      for (const file of files) {
        if (file.endsWith('.json')) {
          const session = await this.loadSession(join(SESSIONS_DIR, file));
          if (session) {
            this.emit('session:added', session);
          }
        }
      }
    } catch (e) {
      console.log(`[SessionWatcher] Sessions directory not found: ${e}`);
    }
  }

  private async loadSession(filePath: string): Promise<ActiveSession | null> {
    try {
      const content = await readFile(filePath, 'utf-8');
      const raw = JSON.parse(content);
      const session: ActiveSession = {
        ...raw,
        status: raw.status || 'idle',
        updatedAt: raw.updatedAt || raw.startedAt || Date.now(),
      };
      const isAlive = await this.isProcessAlive(session.pid);
      if (isAlive) {
        this.sessions.set(session.sessionId, session);
        return session;
      }
    } catch {}
    return null;
  }

  private async onFileAdded(filePath: string) {
    const session = await this.loadSession(filePath);
    if (session) {
      this.emit('session:added', session);
    }
  }

  private async onFileChanged(filePath: string) {
    const session = await this.loadSession(filePath);
    if (!session) return;

    // Detect sessionId change (e.g. after /clear) — same PID, new sessionId
    for (const [id, s] of this.sessions) {
      if (id !== session.sessionId && s.pid === session.pid) {
        this.sessions.delete(id);
        this.emit('session:removed', id);
        this.emit('session:added', session);
        return;
      }
    }

    this.emit('session:updated', session);
  }

  private onFileRemoved(filePath: string) {
    const fileName = filePath.split(/[\\/]/).pop()?.replace('.json', '');
    for (const [id, s] of this.sessions) {
      if (String(s.pid) === fileName) {
        this.sessions.delete(id);
        this.emit('session:removed', id);
        break;
      }
    }
  }

  private async checkPids() {
    for (const [id, session] of this.sessions) {
      const alive = await this.isProcessAlive(session.pid);
      if (!alive) {
        this.sessions.delete(id);
        this.emit('session:removed', id);
      }
    }
  }

  private async pollStatus() {
    for (const [id, session] of this.sessions) {
      try {
        const filePath = join(SESSIONS_DIR, `${session.pid}.json`);
        const content = await readFile(filePath, 'utf-8');
        const raw = JSON.parse(content);
        const fileStatus = raw.status || 'idle';
        if (fileStatus !== session.status) {
          session.status = fileStatus;
          session.updatedAt = Date.now();
          this.emit('session:updated', session);
        }
      } catch {}
    }
  }

  private async isProcessAlive(pid: number): Promise<boolean> {
    if (process.platform === 'win32') {
      try {
        const { stdout } = await execAsync(
          `"C:\\WINDOWS\\system32\\tasklist.exe" /FI "PID eq ${pid}" /NH`
        );
        return stdout.includes(String(pid));
      } catch {
        // Fallback: try process.kill signal 0
        try { process.kill(pid, 0); return true; } catch { return false; }
      }
    }
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  stop() {
    if (this.pidCheckInterval) clearInterval(this.pidCheckInterval);
    if (this.statusPollInterval) clearInterval(this.statusPollInterval);
  }
}
