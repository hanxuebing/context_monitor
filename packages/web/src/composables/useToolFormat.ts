const EXT_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  jsonc: 'json',
  vue: 'vue',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  svg: 'xml',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  conf: 'ini',
  env: 'ini',
  md: 'markdown',
  markdown: 'markdown',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
};

export function langFromPath(path: string | undefined): string {
  if (!path) return 'plaintext';
  const lower = path.toLowerCase();
  const lastDot = lower.lastIndexOf('.');
  if (lastDot < 0 || lastDot === lower.length - 1) return 'plaintext';
  const ext = lower.slice(lastDot + 1).split(/[?#]/)[0];
  return EXT_LANG[ext] || 'plaintext';
}

function fence(lang: string, body: string): string {
  const safeBody = (body ?? '').replace(/```/g, '`​``');
  return '```' + lang + '\n' + safeBody + '\n```';
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

type Input = Record<string, unknown>;

/**
 * Translate a tool_use input into a markdown body that renders nicely with
 * syntax-highlighted code blocks. Returns null when no special handling
 * applies — callers should fall back to pretty-printed JSON.
 */
export function formatToolInput(toolName: string, input: Input): string | null {
  switch (toolName) {
    case 'Edit': {
      const path = (input.file_path as string) || '';
      const oldStr = (input.old_string as string) ?? '';
      const newStr = (input.new_string as string) ?? '';
      const replaceAll = input.replace_all ? ' · replace_all' : '';
      const lang = langFromPath(path);
      const parts: string[] = [];
      if (path) parts.push(`**${basename(path)}**\n\n\`${path}\`${replaceAll}`);
      parts.push(`*old →*\n${fence(lang, oldStr)}`);
      parts.push(`*new →*\n${fence(lang, newStr)}`);
      return parts.join('\n\n');
    }
    case 'Write': {
      const path = (input.file_path as string) || '';
      const content = (input.content as string) ?? '';
      const lang = langFromPath(path);
      const header = path ? `**${basename(path)}**\n\n\`${path}\`\n\n` : '';
      return header + fence(lang, content);
    }
    case 'Read': {
      const path = (input.file_path as string) || '';
      const offset = input.offset !== undefined ? `\noffset: ${input.offset}` : '';
      const limit = input.limit !== undefined ? `\nlimit: ${input.limit}` : '';
      const pages = input.pages !== undefined ? `\npages: ${input.pages}` : '';
      if (!path) return null;
      return `**${basename(path)}**\n\n\`${path}\`${offset}${limit}${pages}`;
    }
    case 'NotebookEdit': {
      const path = (input.notebook_path as string) || '';
      const cellType = input.cell_type ? ` · ${input.cell_type}` : '';
      const editMode = input.edit_mode ? ` · ${input.edit_mode}` : '';
      const src = (input.new_source as string) ?? '';
      const lang = cellType.includes('markdown') ? 'markdown' : 'python';
      const header = path ? `**${basename(path)}**\n\n\`${path}\`${cellType}${editMode}\n\n` : '';
      return header + fence(lang, src);
    }
    case 'Bash': {
      const cmd = (input.command as string) ?? '';
      const desc = input.description ? `\n\n*${input.description}*` : '';
      return fence('bash', cmd) + desc;
    }
    case 'PowerShell': {
      const cmd = (input.command as string) ?? '';
      const desc = input.description ? `\n\n*${input.description}*` : '';
      return fence('powershell', cmd) + desc;
    }
    case 'Grep': {
      const pattern = (input.pattern as string) ?? '';
      const path = input.path ? ` · path: \`${input.path}\`` : '';
      const glob = input.glob ? ` · glob: \`${input.glob}\`` : '';
      const type = input.type ? ` · type: \`${input.type}\`` : '';
      const mode = input.output_mode ? ` · mode: \`${input.output_mode}\`` : '';
      return `\`${pattern}\`${path}${glob}${type}${mode}`;
    }
    case 'Glob': {
      const pattern = (input.pattern as string) ?? '';
      const path = input.path ? ` · path: \`${input.path}\`` : '';
      return `\`${pattern}\`${path}`;
    }
    case 'WebFetch': {
      const url = (input.url as string) || '';
      const prompt = (input.prompt as string) || '';
      return `**${url}**\n\n${prompt}`;
    }
    case 'WebSearch': {
      const q = (input.query as string) || '';
      return `**query:** ${q}`;
    }
    case 'Skill': {
      const skill = (input.skill as string) || '';
      const args = input.args ? `\n\n\`${input.args}\`` : '';
      return `**${skill}**${args}`;
    }
    case 'TaskCreate':
    case 'TaskUpdate':
    case 'TaskGet': {
      const subject = (input.subject as string) || (input.taskId as string) || '';
      const desc = (input.description as string) || '';
      return `**${subject}**\n\n${desc}`;
    }
    case 'ExitPlanMode': {
      if (typeof input.plan === 'string' && input.plan.trim()) {
        return input.plan;
      }
      if (Array.isArray(input.allowedPrompts) && input.allowedPrompts.length) {
        const items = (input.allowedPrompts as Input[])
          .map((p) => `- **${p.tool || '?'}** — ${p.prompt || ''}`)
          .join('\n');
        return `**Allowed prompts**\n\n${items}`;
      }
      return null;
    }
    default:
      return null;
  }
}

export function prettyJson(input: unknown): string {
  try {
    return JSON.stringify(input, null, 2);
  } catch {
    return String(input);
  }
}
