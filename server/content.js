import path from 'node:path';
import sanitizeHtml from 'sanitize-html';
import { marked } from 'marked';
import mammoth from 'mammoth';

export const MAX_CONTENT_BYTES = 1_000_000; // 1 MB of HTML per document
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB per uploaded file
export const MAX_TITLE_LENGTH = 200;
export const SUPPORTED_IMPORT_TYPES = ['.txt', '.md', '.docx'];

/**
 * Only the markup the editor can produce is stored. Anything else (scripts,
 * event handlers, styles, iframes) is stripped before it reaches the database.
 */
const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's',
    'ul', 'ol', 'li', 'blockquote', 'code', 'pre', 'hr', 'a',
  ],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
};

export function sanitizeContent(html) {
  return sanitizeHtml(String(html ?? ''), SANITIZE_OPTIONS);
}

export function normalizeTitle(raw, fallback = 'Untitled document') {
  if (raw === undefined || raw === null) return fallback;
  if (typeof raw !== 'string') throw new ValidationError('Title must be text.');
  const title = raw.replace(/\s+/g, ' ').trim();
  if (!title) return fallback;
  if (title.length > MAX_TITLE_LENGTH) {
    throw new ValidationError(`Title must be ${MAX_TITLE_LENGTH} characters or fewer.`);
  }
  return title;
}

function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Plain text: blank lines separate paragraphs, single newlines become <br>. */
export function textToHtml(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/**
 * Turns an uploaded file into sanitized editor HTML plus a suggested title.
 * Throws ValidationError for unsupported or empty files.
 */
export async function importFile({ originalname, buffer }) {
  const ext = path.extname(originalname || '').toLowerCase();
  if (!SUPPORTED_IMPORT_TYPES.includes(ext)) {
    throw new ValidationError(`Unsupported file type. Upload one of: ${SUPPORTED_IMPORT_TYPES.join(', ')}.`);
  }

  let html;
  if (ext === '.docx') {
    try {
      // mammoth drops underline unless it is mapped explicitly.
      ({ value: html } = await mammoth.convertToHtml({ buffer }, { styleMap: ['u => u'] }));
    } catch {
      throw new ValidationError('That .docx file could not be read. Is it a valid Word document?');
    }
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) throw new ValidationError('That file does not look like text.');
    html = ext === '.md' ? marked.parse(text, { async: false }) : textToHtml(text);
  }

  const content = sanitizeContent(html);
  if (!sanitizeHtml(content, { allowedTags: [] }).trim()) {
    throw new ValidationError('That file has no text to import.');
  }
  const title = normalizeTitle(path.basename(originalname, ext).slice(0, MAX_TITLE_LENGTH));
  return { title, content };
}

export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
