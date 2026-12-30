import TurndownService from 'turndown';

const converter = new TurndownService({
  headingStyle: 'atx',
  bulletListMarker: '-',
  codeBlockStyle: 'fenced',
  emDelimiter: '*',
  strongDelimiter: '**',
});

converter.addRule('underline', {
  filter: 'u',
  replacement: (content) => `<u>${content}</u>`,
});

export function htmlToMarkdown(html) {
  return converter.turndown(html);
}
