import { isStoredCommentFile } from '../data/CommentFiles';
import type { Category, Project, Task } from '../types/Schemas';
import { isDoneTask } from './TaskDomain';
import { getTaskLinkLabel } from './TaskLinks';
import { TASK_PRIORITY_OPTIONS } from './TaskPriority';
import { T, getFillFallbackColor, readableTextOn } from '../styles/Theme';
import { taskHtmlExportStyles } from '../styles/TaskHtmlExportStyles';
import { loadTaskExportFonts } from '../data/TaskExportFonts';
import { ICON_PATHS } from './IconPaths';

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
    if (element.tagName === 'TABLE') {
      const wrapper = clean.createElement('div');
      wrapper.className = 'table-scroll';
      wrapper.appendChild(output);
      parent.appendChild(wrapper);
    } else parent.appendChild(output);
  };
  for (const node of Array.from(source.content.childNodes)) await copy(node, clean.body);
  return clean.body.innerHTML;
};

const date = (value?: string | null): string => {
  if (!value) return 'Не указано';
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString('ru-RU', value.length === 10 ? { dateStyle: 'long' } : { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const icon = (name: string): string => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${(ICON_PATHS[name] || '').split('M').filter(Boolean).map((path) => `<path d="M${path}"></path>`).join('')}</svg>`;

export const buildTaskHtml = async (task: Task, context: TaskExportContext): Promise<string> => {
  const project = context.projects.find((item) => item.id === task.projectId);
  const column = project?.columns.find((item) => item.id === task.columnId);
  const category = context.categories.find((item) => item.id === task.categoryId);
  const accent = getFillFallbackColor(T.accent);
  const fontCss = await loadTaskExportFonts();
  const images = new Map<string, Promise<string>>();
  const description = await exportRichHtml(task.description, images);
  const section = (title: string, content: string, count = '') => `<section><div class="section-head"><h2>${title}</h2>${count ? `<span class="count">${count}</span>` : ''}</div>${content}</section>`;
  const chip = (label: string, content: string, iconOnly = false) => `<span class="chip${iconOnly ? ' icon' : ''}" title="${escape(label)}" aria-label="${escape(label)}">${content}</span>`;
  const priority = TASK_PRIORITY_OPTIONS.find((item) => item.id === task.priority);
  const metadata = [
    task.deadline ? chip('Срок', `${icon('calendar')}<span>${escape(new Date(`${task.deadline}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }))}${task.time ? ` · ${escape(task.time)}` : ''}</span>`) : '',
    category ? chip('Метка', `<span class="dot" style="--tone:${getFillFallbackColor(category.color)}"></span>${escape(category.name)}`) : '',
    column || task.completed ? chip('Статус', `<span class="dot" style="--tone:${getFillFallbackColor(column?.color || accent)}"></span>${escape(isDoneTask(task, context.projects) ? 'Выполнена' : column?.name || 'Не выполнена')}`) : '',
    priority ? chip(`Приоритет: ${priority.name}`, icon(priority.icon || 'flag'), true) : '',
    project ? chip(`Проект: ${project.name}`, `<span class="tone" style="--tone:${getFillFallbackColor(project.color)}">${icon('folder')}</span>`, true) : '',
  ].join('');
  const comments: string[] = [];
  for (const comment of task.comments || []) {
    const files = (comment.files || []).map((file) => {
      const match = file.dataUrl.match(fileData);
      if (!isStoredCommentFile(file) || !match || !fileTypes.has(match[1].toLowerCase())) throw new Error('В комментариях есть неподдерживаемое вложение. Проверьте его перед экспортом.');
      return `<a class="file" href="data:application/octet-stream;base64,${match[2]}" download="${escape(file.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-'))}">${icon('file')}<span>${escape(file.name)}</span></a>`;
    }).join('');
    comments.push(`<article class="comment"><div class="avatar">${icon('message')}</div><div class="comment-body"><div class="comment-meta"><span class="author">Вы</span><time class="date">${escape(date(comment.createdAt))}</time></div><div class="rich">${await exportRichHtml(comment.text, images)}</div>${files ? `<div class="files">${files}</div>` : ''}</div></article>`);
  }
  const items = task.checklists || [];
  const completed = items.filter((item) => item.completed).length;
  const checklist = items.map((item) => `<li class="${item.completed ? 'done' : ''}"><span class="box" role="img" aria-label="${item.completed ? 'Выполнено' : 'Не выполнено'}">${item.completed ? icon('check') : ''}</span><span class="item-text">${escape(item.text)}</span></li>`).join('');
  const links = (task.links || []).map((link) => `<li><span title="${escape(getTaskLinkLabel(link.type))}" aria-label="${escape(getTaskLinkLabel(link.type))}">${icon(link.type === 'blocks' ? 'bolt' : link.type === 'blocked_by' ? 'chevronsDown' : 'link')}</span><span>${escape(context.tasks.find((item) => item.id === link.taskId)?.title || 'Задача недоступна')}</span></li>`).join('');
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><title>${escape(task.title || 'Задача')}</title>
<style>${fontCss}${taskHtmlExportStyles(accent, readableTextOn(accent))}</style></head>
<body><main class="task"><h1>${escape(task.title || 'Задача')}</h1>${metadata ? `<div class="meta">${metadata}</div>` : ''}
${description ? `<div class="rich description">${description}</div>` : ''}
${links ? section('Связанные задачи', `<ul class="relations">${links}</ul>`, String(task.links?.length || 0)) : ''}
${checklist ? section(`Чек-лист (${completed}/${items.length})`, `<ul class="checklist">${checklist}</ul>`, `${Math.round(completed / items.length * 100)}%`) : ''}
${comments.length ? section(`Комментарии (${comments.length})`, comments.join('')) : ''}
</main></body></html>`;
};
