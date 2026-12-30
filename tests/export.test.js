import { describe, expect, it } from 'vitest';
import { htmlToMarkdown } from '../client/src/markdown.js';

describe('Markdown export', () => {
  it('converts editor formatting and structure to Markdown', () => {
    const markdown = htmlToMarkdown(
      '<h2>Plan</h2><p><strong>Bold</strong> and <em>clear</em> <u>underlined</u></p>' +
      '<ul><li><p>First item</p></li><li><p>Second item</p></li></ul><blockquote><p>Note</p></blockquote>'
    );

    expect(markdown).toContain('## Plan');
    expect(markdown).toContain('**Bold**');
    expect(markdown).toContain('*clear*');
    expect(markdown).toContain('<u>underlined</u>');
    expect(markdown).toMatch(/-\s+First item/);
    expect(markdown).toContain('> Note');
  });
});
