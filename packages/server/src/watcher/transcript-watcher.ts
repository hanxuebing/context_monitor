import { createReadStream, statSync, watch as fsWatch, existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { EventEmitter } from 'events';
import { CLAUDE_HOME, encodePath } from '../config.js';
import type { ActiveSession, ToolCallEvent, TokenUsage, AgentMeta, AgentResult, TranscriptMessage, MessageBlock } from '../types.js';

export class TranscriptWatcher extends EventEmitter {
  private watchers = new Map<string, { close: () => void; offset: number }>();
  private pendingAgentCalls = new Map<string, ToolCallEvent>();
  private sessionPaths = new Map<string, string>();

  startWatching(session: ActiveSession) {
    if (this.watchers.has(session.sessionId)) return;

    const encoded = encodePath(session.cwd);
    const jsonlPath = join(CLAUDE_HOME, 'projects', encoded, `${session.sessionId}.jsonl`);

    if (!existsSync(jsonlPath)) {
      const lowerEncoded = encoded.toLowerCase();
      const altPath = join(CLAUDE_HOME, 'projects', lowerEncoded, `${session.sessionId}.jsonl`);
      if (existsSync(altPath)) {
        this.sessionPaths.set(session.sessionId, altPath);
        this.tailFile(session.sessionId, altPath, true);
        return;
      }
      setTimeout(() => this.startWatching(session), 2000);
      return;
    }

    this.sessionPaths.set(session.sessionId, jsonlPath);
    this.tailFile(session.sessionId, jsonlPath, true);
  }

  private tailFile(sessionId: string, filePath: string, fromStart = false) {
    let offset = 0;
    if (!fromStart) {
      try {
        offset = statSync(filePath).size;
      } catch {}
    }

    const readNewLines = () => {
      let currentSize: number;
      try {
        currentSize = statSync(filePath).size;
      } catch {
        return;
      }
      if (currentSize <= offset) return;

      const stream = createReadStream(filePath, {
        start: offset,
        end: currentSize - 1,
        encoding: 'utf-8',
      });

      let buffer = '';
      stream.on('data', (chunk) => {
        buffer += chunk;
      });

      stream.on('end', () => {
        const lines = buffer.split('\n');
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const event = JSON.parse(line);
            this.processEvent(sessionId, event);
          } catch {}
        }
        offset = currentSize;
        const entry = this.watchers.get(sessionId);
        if (entry) entry.offset = offset;
      });
    };

    const watcher = fsWatch(filePath, () => readNewLines());
    this.watchers.set(sessionId, { close: () => watcher.close(), offset });
    console.log(`[TranscriptWatcher] Tailing ${filePath}`);

    // Read existing content
    if (fromStart) {
      readNewLines();
    }
  }

  stopWatching(sessionId: string) {
    const entry = this.watchers.get(sessionId);
    if (entry) {
      entry.close();
      this.watchers.delete(sessionId);
    }
    this.sessionPaths.delete(sessionId);
  }

  readFullTranscript(sessionId: string): TranscriptMessage[] {
    const filePath = this.sessionPaths.get(sessionId);
    if (!filePath || !existsSync(filePath)) return [];

    const messages: TranscriptMessage[] = [];
    try {
      const content = readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          const msg = this.eventToMessage(sessionId, event);
          if (msg) messages.push(msg);
        } catch {}
      }
    } catch {}
    return messages;
  }

  getMessageDetail(sessionId: string, messageId: string): TranscriptMessage | null {
    const filePath = this.sessionPaths.get(sessionId);
    if (!filePath || !existsSync(filePath)) return null;

    try {
      const content = readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line);
          if (event.uuid === messageId) {
            const detail = this.eventToMessage(sessionId, event, true);
            if (detail) detail.rawEvent = event;
            return detail;
          }
        } catch {}
      }
    } catch {}
    return null;
  }

  private processEvent(sessionId: string, event: any) {
    if (event.type === 'user') {
      this.emit('status:change', { sessionId, status: 'busy' });
    } else if (event.type === 'system' && event.subtype === 'turn_duration') {
      this.emit('status:change', { sessionId, status: 'idle' });
    } else if (event.type === 'assistant' && event.message?.stop_reason === 'end_turn') {
      this.emit('status:change', { sessionId, status: 'idle' });
    }

    if (event.type === 'assistant' && event.message) {
      this.handleAssistant(sessionId, event);
    } else if (event.type === 'user' && event.message) {
      this.handleUserToolResults(sessionId, event);
    } else if (event.type === 'attachment' && event.attachment) {
      this.handleAttachment(sessionId, event);
    }

    const msg = this.eventToMessage(sessionId, event);
    if (msg) {
      this.emit('message:new', { sessionId, message: msg });
    }
  }

  private eventToMessage(sessionId: string, event: any, includeBlocks = false): TranscriptMessage | null {
    if (event.type === 'user' && event.message) {
      return this.userEventToMessage(sessionId, event, includeBlocks);
    }
    if (event.type === 'assistant' && event.message) {
      return this.assistantEventToMessage(sessionId, event, includeBlocks);
    }
    if (event.type === 'system' && event.subtype) {
      return this.systemEventToMessage(sessionId, event, includeBlocks);
    }
    if (event.type === 'attachment' && event.attachment) {
      return this.attachmentEventToMessage(sessionId, event, includeBlocks);
    }
    return null;
  }

  private userEventToMessage(sessionId: string, event: any, includeBlocks: boolean): TranscriptMessage {
    const content = event.message.content;
    let summary = '';
    const blocks: MessageBlock[] = [];

    if (typeof content === 'string') {
      summary = content.slice(0, 200);
      blocks.push({ type: 'text', content });
    } else if (Array.isArray(content)) {
      for (const block of content) {
        if (block.type === 'tool_result') {
          const text = typeof block.content === 'string' ? block.content : JSON.stringify(block.content);
          summary = summary || `[tool_result] ${text.slice(0, 150)}`;
          blocks.push({ type: 'tool_result', content: text, toolUseId: block.tool_use_id, isError: block.is_error });
        } else if (block.type === 'text') {
          summary = summary || block.text?.slice(0, 200) || '';
          blocks.push({ type: 'text', content: block.text });
        }
      }
    }

    const msg: TranscriptMessage = {
      id: event.uuid || '',
      role: 'user',
      timestamp: event.timestamp || '',
      summary: summary || '(empty)',
    };

    if (includeBlocks) msg.blocks = blocks;
    return msg;
  }

  private assistantEventToMessage(sessionId: string, event: any, includeBlocks: boolean): TranscriptMessage {
    const { message } = event;
    let summary = '';
    const blocks: MessageBlock[] = [];
    let tokens: number | undefined;

    if (message.usage) {
      tokens = (message.usage.input_tokens || 0) + (message.usage.cache_read_input_tokens || 0);
    }

    if (message.content && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === 'text') {
          if (!summary) summary = block.text?.slice(0, 200) || '';
          blocks.push({ type: 'text', content: block.text });
        } else if (block.type === 'thinking') {
          if (!summary) summary = `[thinking] ${(block.thinking || '').slice(0, 150)}`;
          blocks.push({ type: 'thinking', content: block.thinking });
        } else if (block.type === 'tool_use') {
          if (!summary) summary = `[tool] ${block.name}`;
          blocks.push({ type: 'tool_use', content: JSON.stringify(block.input), toolName: block.name, toolUseId: block.id });
        }
      }
    }

    const msg: TranscriptMessage = {
      id: event.uuid || '',
      role: 'assistant',
      timestamp: event.timestamp || '',
      summary: summary || '(empty)',
      tokens,
      model: message.model,
    };

    if (includeBlocks) msg.blocks = blocks;
    return msg;
  }

  private systemEventToMessage(sessionId: string, event: any, includeBlocks: boolean): TranscriptMessage {
    let summary = '';
    const blocks: MessageBlock[] = [];

    if (event.subtype === 'local_command') {
      summary = (event.content || '').slice(0, 200);
      blocks.push({ type: 'text', content: event.content });
    } else if (event.subtype === 'api_error') {
      const errMsg = event.error?.error?.error?.message || event.error?.message || 'API Error';
      summary = `[error] ${errMsg}`;
      blocks.push({ type: 'text', content: JSON.stringify(event.error, null, 2) });
    } else if (event.subtype === 'turn_duration') {
      summary = `Turn完成: ${event.durationMs}ms, ${event.messageCount} messages`;
      blocks.push({ type: 'text', content: summary });
    } else {
      summary = `[${event.subtype}]`;
      blocks.push({ type: 'text', content: JSON.stringify(event, null, 2) });
    }

    const msg: TranscriptMessage = {
      id: event.uuid || '',
      role: 'system',
      timestamp: event.timestamp || '',
      summary,
      subtype: event.subtype,
    };

    if (includeBlocks) msg.blocks = blocks;
    return msg;
  }

  private attachmentEventToMessage(sessionId: string, event: any, includeBlocks: boolean): TranscriptMessage {
    const { attachment } = event;
    let summary = '';
    const blocks: MessageBlock[] = [];

    if (attachment.type === 'skill_listing') {
      summary = `Skills loaded (${attachment.skillCount || attachment.names?.length || 0})`;
      blocks.push({ type: 'text', content: attachment.content || '' });
    } else if (attachment.type === 'mcp_instructions_delta') {
      const added = attachment.addedNames?.join(', ') || '';
      summary = `MCP instructions: +${added}`;
      blocks.push({ type: 'text', content: attachment.addedBlocks?.join('\n\n') || '' });
    } else if (attachment.type === 'command_permissions') {
      summary = `Permissions update`;
      blocks.push({ type: 'text', content: JSON.stringify(attachment.allowedTools) });
    } else if (attachment.type === 'task_reminder') {
      summary = `Task reminder (${attachment.itemCount || 0} items)`;
      blocks.push({ type: 'text', content: JSON.stringify(attachment.content) });
    } else {
      summary = `[${attachment.type}]`;
      blocks.push({ type: 'text', content: JSON.stringify(attachment) });
    }

    const msg: TranscriptMessage = {
      id: event.uuid || '',
      role: 'attachment',
      timestamp: event.timestamp || '',
      summary,
      attachmentType: attachment.type,
    };

    if (includeBlocks) msg.blocks = blocks;
    return msg;
  }

  private handleAssistant(sessionId: string, event: any) {
    const { message } = event;

    if (message.usage) {
      const usage: TokenUsage = {
        inputTokens: message.usage.input_tokens || 0,
        outputTokens: message.usage.output_tokens || 0,
        cacheReadInputTokens: message.usage.cache_read_input_tokens || 0,
        cacheCreationInputTokens: message.usage.cache_creation_input_tokens || 0,
      };
      this.emit('usage:update', {
        sessionId,
        model: message.model || 'unknown',
        usage,
        timestamp: event.timestamp,
      });
    }

    if (message.content && Array.isArray(message.content)) {
      for (const block of message.content) {
        if (block.type === 'tool_use') {
          const toolCall: ToolCallEvent = {
            sessionId,
            toolName: block.name,
            toolInput: block.input || {},
            toolUseId: block.id || '',
            timestamp: event.timestamp,
          };

          if (block.name === 'Agent') {
            const input = block.input || {};
            toolCall.agentMeta = {
              name: input.name as string | undefined,
              description: input.description as string | undefined,
              subagentType: input.subagent_type as string | undefined,
              prompt: input.prompt as string | undefined,
            };
            this.pendingAgentCalls.set(toolCall.toolUseId, toolCall);
          }

          this.emit('tool:call', toolCall);
        }
      }
    }
  }

  private handleUserToolResults(sessionId: string, event: any) {
    const content = event.message?.content;
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type === 'tool_result') {
        this.handleToolResult(sessionId, {
          tool_use_id: block.tool_use_id,
          content: block.content,
          timestamp: event.timestamp,
        });
      }
    }
  }

  private handleToolResult(sessionId: string, event: any) {
    const toolUseId = event.tool_use_id || event.toolUseId;
    if (!toolUseId) return;

    const pendingCall = this.pendingAgentCalls.get(toolUseId);
    if (!pendingCall) return;

    const agentResult: AgentResult = {};

    if (pendingCall.timestamp && event.timestamp) {
      const startMs = new Date(pendingCall.timestamp).getTime();
      const endMs = new Date(event.timestamp).getTime();
      if (!isNaN(startMs) && !isNaN(endMs) && endMs >= startMs) {
        agentResult.durationMs = endMs - startMs;
      }
    }

    const content = event.content || event.result || '';
    let text: string;
    if (typeof content === 'string') {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .map((b: any) => (typeof b === 'string' ? b : b?.text ?? b?.content ?? ''))
        .filter(Boolean)
        .join('\n');
    } else {
      text = JSON.stringify(content);
    }
    const tokensMatch = text.match(/(?:subagent_tokens|total_tokens)["\s:]+(\d+)/i);
    const toolUsesMatch = text.match(/(?:tool_uses|tool_calls)["\s:]+(\d+)/i);
    if (tokensMatch) agentResult.subagentTokens = parseInt(tokensMatch[1], 10);
    if (toolUsesMatch) agentResult.toolUses = parseInt(toolUsesMatch[1], 10);

    const cleaned = text.replace(/<usage>[\s\S]*?<\/usage>/gi, '').trim();
    if (cleaned) agentResult.result = cleaned;

    pendingCall.agentResult = agentResult;
    this.emit('agent:result', { sessionId, toolUseId, agentResult });

    this.pendingAgentCalls.delete(toolUseId);
  }

  private handleAttachment(sessionId: string, event: any) {
    const { attachment } = event;
    if (attachment.type === 'skill_listing') {
      const lines = (attachment.content || '')
        .split('\n')
        .filter((l: string) => l.startsWith('- '))
        .map((l: string) => l.replace(/^- /, ''));

      const skills: { name: string; description: string }[] = [];
      const seen = new Set<string>();

      for (const line of lines) {
        const mcpMatch = line.match(/^([^\s:]+):([^\s:]+):\s*(.*)$/);
        let name: string;
        let description: string;
        if (mcpMatch) {
          name = `${mcpMatch[1]}:${mcpMatch[2]}`;
          description = mcpMatch[3];
        } else {
          const idx = line.indexOf(':');
          name = idx >= 0 ? line.slice(0, idx).trim() : line.trim();
          description = idx >= 0 ? line.slice(idx + 1).trim() : '';
        }
        if (name && !seen.has(name)) {
          seen.add(name);
          skills.push({ name, description });
        }
      }

      this.emit('skills:update', { sessionId, skills });
    }
  }
}
