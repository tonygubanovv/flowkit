import { AppData, ChecklistItem, ID, Task, TaskPriority } from '../types/Schemas';
import { genId, todayStr } from './Helpers';
import { DEFAULT_TASK_PRIORITY, normalizeTaskPriority } from './TaskPriority';

export interface ImportedTaskPreview {
  task: Task;
  projectName: string;
  columnName: string;
  categoryName: string | null;
  warnings: string[];
}

export type TaskImportResult =
  | { ok: true; items: ImportedTaskPreview[] }
  | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const stripCodeFences = (raw: string): string => {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
};

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const looksLikeHtml = (value: string): boolean => /<\/?[a-z][\s\S]*>/i.test(value);

const sanitizeHtmlLight = (html: string): string =>
  html
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');

const normalizeDescription = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (looksLikeHtml(trimmed)) return sanitizeHtmlLight(trimmed);

  return trimmed
    .split(/\r?\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p>${escapeHtml(part).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
};

const normalizePriorityInput = (value: unknown): TaskPriority => {
  if (typeof value !== 'string') return DEFAULT_TASK_PRIORITY;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'высокий' || normalized === 'high') return 'high';
  if (normalized === 'низкий' || normalized === 'low') return 'low';
  if (normalized === 'средний' || normalized === 'стандарт' || normalized === 'medium' || normalized === 'normal' || normalized === 'standard') {
    return 'standard';
  }
  return normalizeTaskPriority(value);
};

const normalizeDate = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
};

const normalizeTime = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : null;
};

const normalizeChecklists = (value: unknown): ChecklistItem[] => {
  if (!Array.isArray(value)) return [];
  const items: ChecklistItem[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      const text = entry.trim();
      if (text) items.push({ id: genId(), text, completed: false });
      continue;
    }
    if (isRecord(entry) && typeof entry.text === 'string') {
      const text = entry.text.trim();
      if (text) items.push({ id: genId(), text, completed: entry.completed === true });
    }
  }
  return items;
};

const pickString = (obj: Record<string, unknown>, keys: string[]): string | null => {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
};

const findByIdOrName = <T extends { id: ID; name: string }>(
  list: T[],
  idCandidate: string | null,
  nameCandidate: string | null,
): { item: T | undefined; requested: boolean; matched: boolean } => {
  if (idCandidate) {
    const byId = list.find((entry) => entry.id === idCandidate);
    if (byId) return { item: byId, requested: true, matched: true };
  }
  if (nameCandidate) {
    const lower = nameCandidate.toLowerCase();
    const byName = list.find((entry) => entry.name.trim().toLowerCase() === lower);
    if (byName) return { item: byName, requested: true, matched: true };
  }
  return { item: undefined, requested: Boolean(idCandidate || nameCandidate), matched: false };
};

export const parseImportedTasks = (
  rawText: string,
  data: AppData,
  preferredProjectId?: ID | null,
): TaskImportResult => {
  if (!data.projects.length) {
    return { ok: false, error: 'Сначала создайте хотя бы один проект.' };
  }

  const cleaned = stripCodeFences(rawText);
  if (!cleaned) {
    return { ok: false, error: 'Вставьте JSON или загрузите файл .json.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, error: 'Некорректный JSON. Проверьте скобки и кавычки.' };
  }

  if (isRecord(parsed) && Array.isArray(parsed.projects) && Array.isArray(parsed.tasks)) {
    return {
      ok: false,
      error: 'Это файл полной резервной копии FlowKit. Для него используйте «Настройки → Данные → Импорт JSON».',
    };
  }

  let rawItems: unknown[];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (isRecord(parsed) && Array.isArray(parsed.tasks)) {
    rawItems = parsed.tasks;
  } else if (isRecord(parsed) && isRecord(parsed.task)) {
    rawItems = [parsed.task];
  } else if (isRecord(parsed)) {
    rawItems = [parsed];
  } else {
    return { ok: false, error: 'Ожидается JSON-объект задачи или массив задач.' };
  }

  if (!rawItems.length) {
    return { ok: false, error: 'Список задач пуст.' };
  }

  const fallbackProject =
    (preferredProjectId ? data.projects.find((project) => project.id === preferredProjectId) : undefined) ??
    data.projects[0];

  const now = new Date().toISOString();
  const items: ImportedTaskPreview[] = [];

  for (let index = 0; index < rawItems.length; index += 1) {
    const raw = rawItems[index];
    if (!isRecord(raw)) {
      return { ok: false, error: `Элемент #${index + 1} не является объектом задачи.` };
    }

    const title = pickString(raw, ['title', 'name']);
    if (!title) {
      return { ok: false, error: `У задачи #${index + 1} отсутствует обязательное поле "title".` };
    }

    const warnings: string[] = [];

    const projMatch = findByIdOrName(
      data.projects,
      pickString(raw, ['projectId']),
      pickString(raw, ['project', 'projectName']),
    );
    const targetProject = projMatch.item ?? fallbackProject;
    if (projMatch.requested && !projMatch.matched) {
      warnings.push(`Проект не найден — выбран «${targetProject.name}»`);
    }

    const colMatch = findByIdOrName(
      targetProject.columns,
      pickString(raw, ['columnId']),
      pickString(raw, ['column', 'columnName', 'status']),
    );
    const wantsDone = raw.completed === true;
    const fallbackColumn =
      (wantsDone ? targetProject.columns.find((col) => col.isDone) : undefined) ?? targetProject.columns[0];
    if (!fallbackColumn) {
      return { ok: false, error: `В проекте «${targetProject.name}» нет колонок.` };
    }
    const targetColumn = colMatch.item ?? fallbackColumn;
    if (colMatch.requested && !colMatch.matched) {
      warnings.push(`Колонка не найдена — выбрана «${targetColumn.name}»`);
    }

    const catMatch = findByIdOrName(
      data.categories,
      pickString(raw, ['categoryId']),
      pickString(raw, ['category', 'categoryName', 'label']),
    );
    if (catMatch.requested && !catMatch.matched) {
      warnings.push('Метка не найдена — добавлено без метки');
    }

    const task: Task = {
      id: genId(),
      title,
      description: normalizeDescription(raw.description),
      projectId: targetProject.id,
      columnId: targetColumn.id,
      priority: normalizePriorityInput(raw.priority),
      categoryId: catMatch.item?.id ?? null,
      deadline: normalizeDate(raw.deadline),
      time: normalizeTime(raw.time),
      completed: wantsDone || targetColumn.isDone === true,
      order: 0,
      checklists: normalizeChecklists(raw.checklists),
      createdAt: now,
      statusUpdatedAt: now,
    };

    items.push({
      task,
      projectName: targetProject.name,
      columnName: targetColumn.name,
      categoryName: catMatch.item?.name ?? null,
      warnings,
    });
  }

  return { ok: true, items };
};

export const buildAiBoardContext = (data: AppData): string => {
  const schema = {
    today: todayStr(),
    projects: data.projects.map((project) => ({
      id: project.id,
      name: project.name,
      columns: project.columns.map((column) => ({
        id: column.id,
        name: column.name,
        ...(column.isDone ? { isDone: true } : {}),
      })),
    })),
    categories: data.categories.map((category) => ({
      id: category.id,
      name: category.name,
    })),
  };

  return [
    'Сформируй задачу (или массив задач) для импорта в FlowKit в формате JSON.',
    'Используй только перечисленные проекты, колонки и метки (по id или точному name).',
    '',
    'Структура моей доски:',
    '```json',
    JSON.stringify(schema, null, 2),
    '```',
    '',
    'Формат одной задачи:',
    '```json',
    JSON.stringify(
      {
        title: 'Краткий заголовок задачи',
        description: 'Подробное описание задачи',
        project: data.projects[0]?.name ?? 'Проект',
        column: data.projects[0]?.columns[0]?.name ?? 'Колонка',
        priority: 'standard',
        category: data.categories[0]?.name ?? null,
        deadline: null,
        time: null,
        checklists: ['Первый шаг', 'Второй шаг'],
      },
      null,
      2,
    ),
    '```',
    'Допустимые priority: "high" | "standard" | "low". Дата deadline: "YYYY-MM-DD" или null, time: "HH:MM" или null.',
  ].join('\n');
};
