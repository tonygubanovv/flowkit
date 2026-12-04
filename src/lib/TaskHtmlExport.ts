import { isStoredCommentFile } from '../data/CommentFiles';
import type { Category, Project, Task } from '../types/Schemas';
import { isDoneTask } from './TaskDomain';
import { getTaskLinkLabel } from './TaskLinks';
import { TASK_PRIORITY_OPTIONS } from './TaskPriority';
import { ALPHA_COLORS, BRAND_COLORS, SURFACE_COLORS, TEXT_COLORS } from '../styles/Theme';

export interface TaskExportContext {
  projects: Project[];
  categories: Category[];
  tasks: Pick<Task, 'id' | 'title'>[];
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

export const taskHtmlFilename = (title: string): string => {
  let name = Array.from(title.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g, '')
    .replace(/[<>:"/\\|?*]/g, '-').replace(/[\s\u00a0]+/g, '-').replace(/-+/g, '-').replace(/^[.\-]+|[.\-]+$/g, '')).slice(0, 80).join('').replace(/[.\-]+$/g, '');
  if (!name) name = 'Задача';
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)) name = `Задача-${name}`;
  return `${name}.html`;
};

const safeLink = (value: string): string | null => {
  try {
    const url = new URL(value);
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
};

const rasterData = /^data:image\/(png|jpeg|gif|webp);base64,[a-z\d+/]+={0,2}$/i;
const fileData = /^data:([\w.+/-]+);base64,([a-z\d+/]*={0,2})$/i;
const fileTypes = new Set(['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'text/markdown', 'text/plain', 'text/csv', 'application/octet-stream']);
const tags = new Set(['P', 'DIV', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'S', 'STRIKE', 'U', 'CODE', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'A', 'IMG', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'HR', 'SUB', 'SUP']);
const discard = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'LINK', 'META', 'BASE']);

const loadImage = async (source: string): Promise<string> => {
  if (rasterData.test(source)) return source;
  const url = safeLink(source);
  if (!url || !/^https?:/i.test(url)) throw new Error('В задаче есть изображение с неподдерживаемым адресом. Загрузите его в редактор заново.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    if (!/^image\/(png|jpeg|gif|webp)$/i.test(blob.type) || blob.size > 10 * 1024 * 1024) throw new Error();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    throw new Error('Не удалось встроить внешнее изображение. Проверьте доступ к нему или загрузите картинку в редактор и повторите экспорт.');
  } finally { clearTimeout(timer); }
};

// Rebuild in an inert document: imported markup never becomes live in FlowKit.
export const exportRichHtml = async (value: string, images = new Map<string, Promise<string>>()): Promise<string> => {
  const source = document.createElement('template');
  source.innerHTML = /<\/?[a-z][\s\S]*>/i.test(value) ? value : value.split(/\r?\n/).map((line) => `<p>${escape(line).replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)}</p>`).join('');
  const clean = document.implementation.createHTMLDocument('');
  const copy = async (node: Node, parent: Node): Promise<void> => {
    if (node.nodeType === Node.TEXT_NODE) { parent.appendChild(clean.createTextNode(node.textContent || '')); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as Element;
    if (discard.has(element.tagName) || element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
    if (!tags.has(element.tagName)) {
      for (const child of Array.from(element.childNodes)) await copy(child, parent);
      return;
    }
    const output = clean.createElement(element.tagName.toLowerCase());
    if (element.tagName === 'A') {
      const href = safeLink(element.getAttribute('href') || '');
      if (href) { output.setAttribute('href', href); output.setAttribute('target', '_blank'); output.setAttribute('rel', 'noopener noreferrer'); }
    }
    if (element.tagName === 'IMG') {
      const src = element.getAttribute('src') || '';
      if (!images.has(src)) images.set(src, loadImage(src));
      output.setAttribute('src', await images.get(src)!);
      output.setAttribute('alt', element.getAttribute('alt') || 'Изображение');
    }
    for (const attr of ['colspan', 'rowspan', 'start']) {
      const number = element.getAttribute(attr);
      if (number && /^\d{1,3}$/.test(number)) output.setAttribute(attr, number);
    }
    for (const child of Array.from(element.childNodes)) await copy(child, output);
    parent.appendChild(output);
  };
  for (const node of Array.from(source.content.childNodes)) await copy(node, clean.body);
  return clean.body.innerHTML;
};

const date = (value?: string | null): string => {
  if (!value) return 'Не указано';
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('ru-RU', value.length === 10 ? { dateStyle: 'long' } : { dateStyle: 'long', timeStyle: 'short' });
};

export const buildTaskHtml = async (task: Task, context: TaskExportContext): Promise<string> => {
  const project = context.projects.find((item) => item.id === task.projectId);
  const column = project?.columns.find((item) => item.id === task.columnId);
  const category = context.categories.find((item) => item.id === task.categoryId);
  const images = new Map<string, Promise<string>>();
  const description = await exportRichHtml(task.description, images);
  const section = (title: string, content: string) => `<section><h2>${title}</h2>${content}</section>`;
  const meta = (label: string, value: string) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`;
  const comments: string[] = [];
  for (const comment of task.comments || []) {
    const files = (comment.files || []).map((file) => {
      const match = file.dataUrl.match(fileData);
      if (!isStoredCommentFile(file) || !match || !fileTypes.has(match[1].toLowerCase())) throw new Error('В комментариях есть неподдерживаемое вложение. Проверьте его перед экспортом.');
      return `<li><a href="data:application/octet-stream;base64,${match[2]}" download="${escape(file.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-'))}">${escape(file.name)}</a></li>`;
    }).join('');
    comments.push(`<article><h3>Комментарий</h3><p class="muted">${escape(date(comment.createdAt))}</p><div class="rich">${await exportRichHtml(comment.text, images)}</div>${files ? `<ul>${files}</ul>` : ''}</article>`);
  }
  const checklist = (task.checklists || []).map((item) => `<li><span aria-label="${item.completed ? 'Выполнено' : 'Не выполнено'}">${item.completed ? '☑' : '☐'}</span> ${escape(item.text)}</li>`).join('');
  const links = (task.links || []).map((link) => `<li>${escape(getTaskLinkLabel(link.type))}: ${escape(context.tasks.find((item) => item.id === link.taskId)?.title || 'Задача недоступна')}</li>`).join('');
  const history = [...(task.history || [])].sort((a, b) => a.at.localeCompare(b.at)).map((event) => `<li><p class="muted">${escape(date(event.at))}</p><strong>${escape(event.label)}</strong>${event.details ? `<p>${escape(event.details)}</p>` : ''}${event.from || event.to ? `<p>${escape(event.from || '—')} → ${escape(event.to || '—')}</p>` : ''}</li>`).join('');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><title>${escape(task.title || 'Задача')}</title>
<style>
:root{color-scheme:dark;--bg:${SURFACE_COLORS.bg};--card:${SURFACE_COLORS.card};--border:${ALPHA_COLORS.border};--text:${TEXT_COLORS.primary};--muted:${TEXT_COLORS.secondary};--accent:${BRAND_COLORS.flowkit}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.7 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:anywhere}main{max-width:920px;margin:auto;padding:56px 28px}header{margin-bottom:32px}.brand{color:var(--accent);font-weight:700;letter-spacing:.08em;font-size:13px}h1{font-size:clamp(28px,5vw,44px);line-height:1.2;font-weight:650;margin:20px 0}h2{font-size:20px;margin:0 0 20px}h3{font-size:16px;margin:0}p{margin:.65em 0}.muted,dt,footer{color:var(--muted);font-size:13px}section{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:28px;margin:20px 0}dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px;margin:0}dd{margin:4px 0 0}article+article{border-top:1px solid var(--border);margin-top:24px;padding-top:24px}a{color:var(--accent);text-underline-offset:3px}img{display:block;max-width:100%;height:auto;border-radius:8px;margin:18px 0}pre{white-space:pre-wrap;background:var(--bg);padding:16px;border-radius:8px}code{font-family:ui-monospace,monospace}blockquote{border-left:3px solid var(--accent);margin-left:0;padding-left:18px}table{border-collapse:collapse;display:block;max-width:100%;overflow-x:auto}td,th{border:1px solid var(--border);padding:8px 12px;min-width:80px}ul,ol{padding-left:24px}li{margin:10px 0}.checklist{list-style:none;padding:0}.rich{white-space:normal}footer{margin-top:32px}@media(max-width:600px){main{padding:28px 16px}section{padding:20px}dl{grid-template-columns:repeat(2,minmax(0,1fr))}}@media print{body{background:white;color:black}section{background:white;border-color:#ccc}a,dt,.muted,footer{color:#333}main{padding:0;max-width:none}img,article{break-inside:avoid}}
</style></head><body><main><header><div class="brand">FLOWKIT · ЭКСПОРТ ЗАДАЧИ</div><h1>${escape(task.title || 'Задача')}</h1><p>${escape(isDoneTask(task, context.projects) ? 'Выполнена' : 'Не выполнена')}</p></header>
${section('Сведения', `<dl>${meta('Проект', project?.name || 'Не указан')}${meta('Статус', column?.name || 'Не указан')}${meta('Приоритет', TASK_PRIORITY_OPTIONS.find((item) => item.id === task.priority)?.name || 'Стандарт')}${meta('Категория', category?.name || 'Не указана')}${meta('Срок', `${date(task.deadline)}${task.time ? `, ${task.time}` : ''}`)}${meta('Создана', date(task.createdAt))}${meta('Статус обновлён', date(task.statusUpdatedAt))}${task.completedAt ? meta('Завершена', date(task.completedAt)) : ''}</dl>`)}
${section('Описание и заметки', `<div class="rich">${description || '<p class="muted">Описание не добавлено.</p>'}</div>`)}
${checklist ? section('Чек-лист', `<ul class="checklist">${checklist}</ul>`) : ''}
${links ? section('Связанные задачи', `<ul>${links}</ul>`) : ''}
${section(`Комментарии · ${comments.length}`, comments.join('') || '<p class="muted">Комментариев нет.</p>')}
${section('История задачи', history ? `<ol>${history}</ol>` : '<p class="muted">Событий пока нет.</p>')}
<footer>Автономная копия задачи. Изображения и вложения включены в файл.</footer></main></body></html>`;
};
