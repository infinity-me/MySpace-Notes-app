import {
  computeChecklistSummary,
  computeExcerpt,
  computeWordCount,
  createBlock,
  createStoryDocument,
  DocumentHistory,
  documentToHtml,
  documentToMarkdown,
  documentToPlainText,
  getActiveBlocks,
  setActiveBlocks,
} from '../utils/richText';

describe('RichDocument Engine & Exporters', () => {
  test('computes word count, excerpt, and checklist stats accurately', () => {
    const doc = {
      version: 1 as const,
      blocks: [
        createBlock('h1', 'Weekend Plan'),
        createBlock('paragraph', 'Buy fresh coffee beans and bread.'),
        createBlock('checklist', 'Oat milk', { checked: true }),
        createBlock('checklist', 'Sourdough loaf', { checked: false }),
      ],
    };

    expect(computeWordCount(doc)).toBe(12);
    expect(computeChecklistSummary(doc)).toEqual({ done: 1, total: 2 });
    expect(computeExcerpt(doc)).toContain('Weekend Plan');
    expect(documentToPlainText(doc)).toContain('[x] Oat milk');
    expect(documentToPlainText(doc)).toContain('[ ] Sourdough loaf');
  });

  test('exports clean Markdown and escaped HTML', () => {
    const doc = {
      version: 1 as const,
      blocks: [
        createBlock('paragraph', '', {}),
        {
          id: 'b1',
          type: 'paragraph' as const,
          spans: [
            { text: 'Hello ' },
            { text: 'World', style: { bold: true, italic: true } },
          ],
        },
        createBlock('quote', 'Calm <mind> & clear focus'),
      ],
    };

    const md = documentToMarkdown('My Note', doc);
    expect(md).toContain('# My Note');
    expect(md).toContain('***World***');
    expect(md).toContain('> Calm <mind> & clear focus');

    const html = documentToHtml('My Note', doc);
    expect(html).toContain('<em><strong>World</strong></em>');
    expect(html).toContain('Calm &lt;mind&gt; &amp; clear focus');
  });

  test('Story chapters switch cleanly and Undo/Redo preserves snapshots', () => {
    let story = createStoryDocument('Chapter 1');
    const history = new DocumentHistory();

    history.push(story);
    story = setActiveBlocks(story, [createBlock('paragraph', 'Once upon a time.')]);

    expect(getActiveBlocks(story)[0].spans[0].text).toBe('Once upon a time.');
    expect(history.canUndo()).toBe(true);

    const undone = history.undo(story);
    expect(undone).not.toBeNull();
    expect(getActiveBlocks(undone!)[0].spans[0].text).toBe('');
    expect(history.canRedo()).toBe(true);

    const redone = history.redo(undone!);
    expect(redone).not.toBeNull();
    expect(getActiveBlocks(redone!)[0].spans[0].text).toBe('Once upon a time.');
  });
});
