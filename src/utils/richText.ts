import {
  InlineSpan,
  RichBlock,
  RichBlockType,
  RichDocument,
  StoryChapter,
} from '../types/models';
import { createId } from '../utils/id';

export function createBlock(
  type: RichBlockType = 'paragraph',
  text = '',
  extra: Partial<RichBlock> = {},
): RichBlock {
  return {
    id: createId('blk'),
    type,
    spans: [{ text }],
    ...extra,
  };
}

export function createEmptyDocument(initialText = ''): RichDocument {
  return {
    version: 1,
    blocks: [createBlock('paragraph', initialText)],
  };
}

export function createStoryDocument(firstChapterTitle = 'Chapter 1'): RichDocument {
  const chId = createId('ch');
  return {
    version: 1,
    blocks: [],
    activeChapterId: chId,
    chapters: [
      {
        id: chId,
        title: firstChapterTitle,
        blocks: [createBlock('paragraph', '')],
      },
    ],
  };
}

export function getActiveBlocks(doc: RichDocument): RichBlock[] {
  if (doc.chapters && doc.chapters.length > 0) {
    const found =
      doc.chapters.find((c) => c.id === doc.activeChapterId) ?? doc.chapters[0];
    return found.blocks;
  }
  return doc.blocks;
}

export function setActiveBlocks(doc: RichDocument, blocks: RichBlock[]): RichDocument {
  if (doc.chapters && doc.chapters.length > 0) {
    const activeId = doc.activeChapterId ?? doc.chapters[0].id;
    const chapters: StoryChapter[] = doc.chapters.map((ch) =>
      ch.id === activeId ? { ...ch, blocks } : ch,
    );
    return { ...doc, chapters, activeChapterId: activeId };
  }
  return { ...doc, blocks };
}

export function blockPlainText(block: RichBlock): string {
  return block.spans.map((s) => s.text).join('');
}

export function documentToPlainText(doc: RichDocument): string {
  const blocks =
    doc.chapters && doc.chapters.length > 0
      ? doc.chapters.flatMap((c) => [
          createBlock('h2', c.title),
          ...c.blocks,
        ])
      : doc.blocks;

  return blocks
    .map((b) => {
      if (b.type === 'divider') return '---';
      const txt = blockPlainText(b);
      if (b.type === 'checklist') return `${b.checked ? '[x]' : '[ ]'} ${txt}`;
      if (b.type === 'bullet') return `• ${txt}`;
      return txt;
    })
    .filter((line) => line.length > 0)
    .join('\n');
}

export function computeWordCount(doc: RichDocument): number {
  const blocks =
    doc.chapters && doc.chapters.length > 0
      ? doc.chapters.flatMap((c) => c.blocks)
      : doc.blocks;
  let total = 0;
  for (const b of blocks) {
    if (b.type === 'divider') continue;
    const text = blockPlainText(b).trim();
    if (!text) continue;
    total += text.split(/\s+/).filter(Boolean).length;
  }
  return total;
}

export function shouldStartNoteReadOnly(noteId?: string | null): boolean {
  return Boolean(noteId && noteId.trim().length > 0);
}

export function resolveNoteInitialEditMode(params: {
  noteId?: string | null;
  noteOpenMode?: 'read' | 'edit' | 'remember';
  lastNoteWasEditing?: boolean;
}): boolean {
  if (!params.noteId || !params.noteId.trim()) return true; // New blank note always opens ready to type
  const mode = params.noteOpenMode ?? 'read';
  if (mode === 'edit') return true;
  if (mode === 'remember') return Boolean(params.lastNoteWasEditing);
  return false;
}

export function computeExcerpt(doc: RichDocument, maxLength = 220): string {
  const plain = documentToPlainText(doc).replace(/\s+/g, ' ').trim();
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trim()}…`;
}

export function computeChecklistSummary(doc: RichDocument): {
  done: number;
  total: number;
} {
  const allBlocks =
    doc.chapters && doc.chapters.length > 0
      ? doc.chapters.flatMap((c) => c.blocks)
      : doc.blocks;
  let done = 0;
  let total = 0;
  for (const b of allBlocks) {
    if (b.type === 'checklist') {
      total += 1;
      if (b.checked) done += 1;
    }
  }
  return { done, total };
}

function spansToMarkdown(spans: InlineSpan[]): string {
  return spans
    .map((s) => {
      let t = s.text;
      if (!t) return '';
      if (s.style?.linkUrl) t = `[${t}](${s.style.linkUrl})`;
      if (s.style?.bold) t = `**${t}**`;
      if (s.style?.italic) t = `*${t}*`;
      if (s.style?.strikethrough) t = `~~${t}~~`;
      if (s.style?.highlightColor) t = `==${t}==`;
      return t;
    })
    .join('');
}

export function documentToMarkdown(title: string, doc: RichDocument): string {
  const lines: string[] = [];
  if (title.trim()) {
    lines.push(`# ${title.trim()}`, '');
  }
  const renderBlocks = (blocks: RichBlock[]) => {
    let numberedIdx = 1;
    for (const b of blocks) {
      const content = spansToMarkdown(b.spans);
      const indentPrefix = b.indent ? '  '.repeat(b.indent) : '';
      switch (b.type) {
        case 'h1':
          lines.push(`# ${content}`);
          numberedIdx = 1;
          break;
        case 'h2':
          lines.push(`## ${content}`);
          numberedIdx = 1;
          break;
        case 'h3':
          lines.push(`### ${content}`);
          numberedIdx = 1;
          break;
        case 'bullet':
          lines.push(`${indentPrefix}- ${content}`);
          numberedIdx = 1;
          break;
        case 'numbered':
          lines.push(`${indentPrefix}${numberedIdx++}. ${content}`);
          break;
        case 'checklist':
          lines.push(`${indentPrefix}- [${b.checked ? 'x' : ' '}] ${content}`);
          numberedIdx = 1;
          break;
        case 'quote':
          lines.push(`> ${content}`);
          numberedIdx = 1;
          break;
        case 'callout':
          lines.push(`> **Note:** ${content}`);
          numberedIdx = 1;
          break;
        case 'code':
          lines.push('```' + (b.language ?? ''), blockPlainText(b), '```');
          numberedIdx = 1;
          break;
        case 'divider':
          lines.push('---');
          numberedIdx = 1;
          break;
        default:
          lines.push(content);
          numberedIdx = 1;
      }
    }
  };

  if (doc.chapters && doc.chapters.length > 0) {
    for (const ch of doc.chapters) {
      lines.push(`## ${ch.title}`, '');
      renderBlocks(ch.blocks);
      lines.push('');
    }
  } else {
    renderBlocks(doc.blocks);
  }
  return lines.join('\n');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function spansToHtml(spans: InlineSpan[]): string {
  return spans
    .map((s) => {
      let html = escapeHtml(s.text).replace(/\n/g, '<br/>');
      const st = s.style;
      if (!st) return html;
      const styles: string[] = [];
      if (st.textColor) styles.push(`color:${st.textColor}`);
      if (st.bgColor) styles.push(`background:${st.bgColor};padding:1px 3px;border-radius:3px`);
      if (st.highlightColor)
        styles.push(`background:${st.highlightColor};padding:1px 3px;border-radius:3px`);
      if (st.fontSize) styles.push(`font-size:${st.fontSize}px`);
      if (st.underline) styles.push('text-decoration:underline');
      if (st.strikethrough) styles.push('text-decoration:line-through');
      if (st.bold) html = `<strong>${html}</strong>`;
      if (st.italic) html = `<em>${html}</em>`;
      if (st.linkUrl) {
        html = `<a href="${escapeHtml(st.linkUrl)}" style="color:#5B58B6">${html}</a>`;
      }
      if (styles.length > 0) {
        html = `<span style="${styles.join(';')}">${html}</span>`;
      }
      return html;
    })
    .join('');
}

export function documentToHtml(
  title: string,
  doc: RichDocument,
  options?: { bgColor?: string; textColor?: string; fontCss?: string },
): string {
  const bg = options?.bgColor ?? '#FAF8F4';
  const fg = options?.textColor ?? '#1E1F26';
  const font =
    options?.fontCss ??
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

  const renderBlocks = (blocks: RichBlock[]): string => {
    const out: string[] = [];
    for (const b of blocks) {
      const inner = spansToHtml(b.spans);
      const align = b.align ? `text-align:${b.align};` : '';
      const margin = b.indent ? `margin-left:${b.indent * 20}px;` : '';
      const gap = b.paragraphSpacing ? `margin-bottom:${b.paragraphSpacing}px;` : '';
      const style = `style="${align}${margin}${gap}"`;
      switch (b.type) {
        case 'h1':
          out.push(`<h1 ${style}>${inner}</h1>`);
          break;
        case 'h2':
          out.push(`<h2 ${style}>${inner}</h2>`);
          break;
        case 'h3':
          out.push(`<h3 ${style}>${inner}</h3>`);
          break;
        case 'bullet':
          out.push(`<div ${style}>• ${inner}</div>`);
          break;
        case 'numbered':
          out.push(`<div ${style}>◦ ${inner}</div>`);
          break;
        case 'checklist':
          out.push(
            `<div ${style}>${b.checked ? '☑' : '☐'} <span style="${
              b.checked ? 'text-decoration:line-through;opacity:0.65' : ''
            }">${inner}</span></div>`,
          );
          break;
        case 'quote':
          out.push(
            `<blockquote style="border-left:3px solid #6D68B5;padding-left:12px;opacity:0.85;${align}">${inner}</blockquote>`,
          );
          break;
        case 'callout':
          out.push(
            `<div style="background:rgba(109,104,181,0.1);border-radius:10px;padding:12px;margin:8px 0">${inner}</div>`,
          );
          break;
        case 'code':
          out.push(
            `<pre style="background:#181A24;color:#ECEEF8;padding:12px;border-radius:8px;overflow:auto"><code>${escapeHtml(
              blockPlainText(b),
            )}</code></pre>`,
          );
          break;
        case 'divider':
          out.push('<hr style="border:none;border-top:1px solid rgba(0,0,0,0.12);margin:16px 0"/>');
          break;
        default:
          out.push(`<p ${style}>${inner || '&nbsp;'}</p>`);
      }
    }
    return out.join('\n');
  };

  const bodyHtml =
    doc.chapters && doc.chapters.length > 0
      ? doc.chapters
          .map(
            (ch) =>
              `<section><h2>${escapeHtml(ch.title)}</h2>${renderBlocks(ch.blocks)}</section>`,
          )
          .join('\n')
      : renderBlocks(doc.blocks);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  body { background:${bg}; color:${fg}; font-family:${font}; padding:32px; line-height:1.65; max-width:740px; margin:0 auto; }
  h1 { font-size:26px; margin-bottom:12px; }
  h2 { font-size:20px; margin-top:20px; margin-bottom:8px; }
  h3 { font-size:17px; margin-top:16px; margin-bottom:6px; }
  p { margin:8px 0; }
</style>
</head>
<body>
  <h1>${escapeHtml(title || 'Untitled Note')}</h1>
  ${bodyHtml}
</body>
</html>`;
}

export class DocumentHistory {
  private past: RichDocument[] = [];
  private future: RichDocument[] = [];
  private maxEntries: number;

  constructor(maxEntries = 80) {
    this.maxEntries = maxEntries;
  }

  push(snapshot: RichDocument) {
    this.past.push(snapshot);
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    this.future = [];
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(current: RichDocument): RichDocument | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(current);
    return prev;
  }

  redo(current: RichDocument): RichDocument | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(current);
    return next;
  }

  reset() {
    this.past = [];
    this.future = [];
  }
}

export function insertDictatedTextAtCursor(
  blocks: RichBlock[],
  dictatedText: string,
  mode: 'cursor' | 'append',
  cursor: { blockId: string; start: number; end: number } | null,
): RichBlock[] {
  const clean = dictatedText.trim();
  if (!clean) return blocks;
  if (blocks.length === 0) {
    return [createBlock('paragraph', clean)];
  }
  if (mode === 'append') {
    return [...blocks, createBlock('paragraph', clean)];
  }
  const foundIdx = cursor ? blocks.findIndex((b) => b.id === cursor.blockId) : -1;
  const idx =
    foundIdx >= 0 && blocks[foundIdx]?.type !== 'divider'
      ? foundIdx
      : blocks.length - 1;
  const target = blocks[idx];
  const full = blockPlainText(target);
  const clampedStart =
    cursor && target.id === cursor.blockId
      ? Math.max(0, Math.min(cursor.start, full.length))
      : full.length;
  const clampedEnd =
    cursor && target.id === cursor.blockId
      ? Math.max(clampedStart, Math.min(cursor.end, full.length))
      : full.length;

  const before = full.slice(0, clampedStart);
  const after = full.slice(clampedEnd);
  const needLeadSpace = before.length > 0 && !/\s$/.test(before);
  const needTrailSpace = after.length > 0 && !/^\s/.test(after);
  const inserted = `${needLeadSpace ? ' ' : ''}${clean}${needTrailSpace ? ' ' : ''}`;

  if (target.spans.length <= 1) {
    const nextText = `${before}${inserted}${after}`;
    return blocks.map((b, i) =>
      i === idx
        ? { ...b, spans: [{ ...target.spans[0], text: nextText }] }
        : b,
    );
  }

  const nextSpans: InlineSpan[] = [];
  let offset = 0;
  let insertedYet = false;
  for (const sp of target.spans) {
    const len = sp.text.length;
    const spEnd = offset + len;
    if (!insertedYet && clampedStart === clampedEnd && clampedStart === offset) {
      nextSpans.push({ ...sp, text: inserted });
      insertedYet = true;
    }
    if (spEnd <= clampedStart || offset >= clampedEnd) {
      nextSpans.push(sp);
    } else {
      const pre = sp.text.slice(0, Math.max(0, clampedStart - offset));
      const post = sp.text.slice(Math.max(0, clampedEnd - offset));
      if (pre) nextSpans.push({ ...sp, text: pre });
      if (!insertedYet) {
        nextSpans.push({ ...sp, text: inserted });
        insertedYet = true;
      }
      if (post) nextSpans.push({ ...sp, text: post });
    }
    offset = spEnd;
  }
  if (!insertedYet) {
    nextSpans.push({ text: inserted });
  }
  return blocks.map((b, i) => (i === idx ? { ...b, spans: nextSpans } : b));
}
