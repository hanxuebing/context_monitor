import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import javascript from 'highlight.js/lib/languages/javascript';
import typescript from 'highlight.js/lib/languages/typescript';
import json from 'highlight.js/lib/languages/json';
import bash from 'highlight.js/lib/languages/bash';
import shell from 'highlight.js/lib/languages/shell';
import powershell from 'highlight.js/lib/languages/powershell';
import xml from 'highlight.js/lib/languages/xml';
import css from 'highlight.js/lib/languages/css';
import python from 'highlight.js/lib/languages/python';
import go from 'highlight.js/lib/languages/go';
import rust from 'highlight.js/lib/languages/rust';
import java from 'highlight.js/lib/languages/java';
import yaml from 'highlight.js/lib/languages/yaml';
import sql from 'highlight.js/lib/languages/sql';
import markdownLang from 'highlight.js/lib/languages/markdown';
import ini from 'highlight.js/lib/languages/ini';
import plaintext from 'highlight.js/lib/languages/plaintext';

hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('bash', bash);
hljs.registerLanguage('shell', shell);
hljs.registerLanguage('powershell', powershell);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('html', xml);
hljs.registerLanguage('vue', xml);
hljs.registerLanguage('css', css);
hljs.registerLanguage('python', python);
hljs.registerLanguage('go', go);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('java', java);
hljs.registerLanguage('yaml', yaml);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('markdown', markdownLang);
hljs.registerLanguage('ini', ini);
hljs.registerLanguage('plaintext', plaintext);

hljs.registerAliases(['js', 'jsx', 'mjs', 'cjs'], { languageName: 'javascript' });
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' });
hljs.registerAliases(['yml'], { languageName: 'yaml' });
hljs.registerAliases(['md'], { languageName: 'markdown' });
hljs.registerAliases(['sh', 'zsh'], { languageName: 'bash' });
hljs.registerAliases(['ps1', 'pwsh'], { languageName: 'powershell' });
hljs.registerAliases(['htm'], { languageName: 'html' });
hljs.registerAliases(['toml', 'conf'], { languageName: 'ini' });
hljs.registerAliases(['rs'], { languageName: 'rust' });
hljs.registerAliases(['py'], { languageName: 'python' });

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
  highlight: (str, lang) => {
    const resolved = lang && hljs.getLanguage(lang) ? lang : 'plaintext';
    try {
      const out = hljs.highlight(str, { language: resolved, ignoreIllegals: true }).value;
      return `<pre class="hljs"><code class="hljs language-${resolved}">${out}</code></pre>`;
    } catch {
      return '';
    }
  },
});

const defaultLinkRender =
  md.renderer.rules.link_open ||
  function (tokens, idx, options, _env, self) {
    return self.renderToken(tokens, idx, options);
  };

md.renderer.rules.link_open = function (tokens, idx, options, env, self) {
  const token = tokens[idx];
  const targetIdx = token.attrIndex('target');
  if (targetIdx < 0) token.attrPush(['target', '_blank']);
  else token.attrs![targetIdx][1] = '_blank';
  const relIdx = token.attrIndex('rel');
  if (relIdx < 0) token.attrPush(['rel', 'noopener noreferrer']);
  else token.attrs![relIdx][1] = 'noopener noreferrer';
  return defaultLinkRender(tokens, idx, options, env, self);
};

export function renderMarkdown(text: string): string {
  if (!text) return '';
  const html = md.render(text);
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['target', 'rel'],
  });
}

const MD_HINTS: RegExp[] = [
  /(^|\n)```/,
  /(^|\n)#{1,6}\s+\S/,
  /(^|\n)\s{0,3}[-*+]\s+\S/,
  /(^|\n)\s{0,3}\d+\.\s+\S/,
  /`[^`\n]+`/,
  /\*\*[^*\n]+\*\*/,
  /\[[^\]\n]+\]\([^)\n]+\)/,
  /(^|\n)\s*\|.*\|.*\n\s*\|?[-:\s|]+\|/,
  /(^|\n)>\s+\S/,
];

export function looksLikeMarkdown(text: string): boolean {
  if (!text || text.length < 3) return false;
  for (const re of MD_HINTS) {
    if (re.test(text)) return true;
  }
  return false;
}
