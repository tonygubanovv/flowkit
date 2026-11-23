import { genId } from '../lib/Helpers';
import { CommentFile } from '../types/Schemas';

export const COMMENT_FILE_LIMIT = 5 * 1024 * 1024;
export const COMMENT_FILES_TOTAL_LIMIT = 20 * 1024 * 1024;

const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
};

const BROWSER_SEES_AS_TEXT = new Set(['application/pdf', 'text/markdown', 'text/plain', 'text/csv']);

export const COMMENT_FILE_ACCEPT = Object.keys(EXTENSION_MIME).map((ext) => `.${ext}`).join(',');

export const commentFileExt = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};

export const isCommentFileType = (file: File) => !!EXTENSION_MIME[commentFileExt(file.name)];

export const opensCommentFileInTab = (file: Pick<CommentFile, 'mime'>) => BROWSER_SEES_AS_TEXT.has(file.mime);

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Не удалось прочитать файл.'));
  reader.onerror = () => reject(new Error('Не удалось прочитать файл.'));
  reader.readAsDataURL(file);
});

export const commentFilesBytes = (files: Pick<CommentFile, 'size'>[]) =>
  files.reduce((total, file) => total + (Number.isFinite(file.size) ? Math.max(0, file.size) : 0), 0);

export const readCommentFile = async (file: File, usedBytes: number): Promise<CommentFile> => {
  const mime = EXTENSION_MIME[commentFileExt(file.name)];
  if (!mime) throw new Error('Поддерживаются PDF, Word, Excel, PowerPoint, Markdown, TXT и CSV.');
  if (file.size > COMMENT_FILE_LIMIT) throw new Error('Максимальный размер файла — 5 МБ.');
  if (usedBytes + file.size > COMMENT_FILES_TOTAL_LIMIT) throw new Error('Вложения комментариев одной задачи могут занимать до 20 МБ.');
  if (mime === 'application/pdf' && new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-') {
    throw new Error('Этот файл не является PDF.');
  }

  return { id: genId(), name: file.name.slice(0, 200), mime, size: file.size, dataUrl: await readAsDataUrl(file) };
};

const commentFileBlob = (file: CommentFile): Blob => {
  const bytes = atob(file.dataUrl.slice(file.dataUrl.indexOf(',') + 1));
  return new Blob([Uint8Array.from(bytes, (character) => character.charCodeAt(0))], { type: file.mime });
};

export const openCommentFile = (file: CommentFile): void => {
  if (typeof document === 'undefined' || !isStoredCommentFile(file)) return;

  const url = URL.createObjectURL(commentFileBlob(file));
  if (opensCommentFileInTab(file)) {
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
};

export const formatCommentFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`;
};

export const isStoredCommentFile = (value: unknown): value is CommentFile => {
  if (!value || typeof value !== 'object') return false;
  const file = value as Record<string, unknown>;
  return typeof file.id === 'string' && typeof file.name === 'string' && typeof file.dataUrl === 'string' &&
    !!EXTENSION_MIME[commentFileExt(file.name)] && file.dataUrl.startsWith('data:') &&
    file.dataUrl.length <= COMMENT_FILE_LIMIT * 1.4;
};
