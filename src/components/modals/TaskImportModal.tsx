import React, { useEffect, useMemo, useState } from 'react';
import { AppData, ID, Task } from '../../types/Schemas';
import { buildAiBoardContext, parseImportedTasks } from '../../lib/TaskImport';
import { getTaskPriorityMeta } from '../../lib/TaskPriority';
import { relDate } from '../../lib/Helpers';
import { UI } from '../../styles/Styles';
import { T } from '../../styles/Theme';
import { Btn, Icon } from '../ui/UiExports';
import { wrapDesk, wrapMob } from './Shared';

interface TaskImportModalProps {
  data: AppData;
  preferredProjectId: ID | null;
  onImport: (tasks: Task[]) => void;
  onClose: () => void;
  isMobile?: boolean;
}

export function TaskImportModal({
  data,
  preferredProjectId,
  onImport,
  onClose,
  isMobile,
}: TaskImportModalProps) {
  const [rawJson, setRawJson] = useState('');
  const [fileError, setFileError] = useState('');
  const [copiedSchema, setCopiedSchema] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const parsed = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseImportedTasks(rawJson, data, preferredProjectId);
  }, [rawJson, data, preferredProjectId]);

  const readJsonFile = (file: File) => {
    setFileError('');
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = typeof event.target?.result === 'string' ? event.target.result : '';
      setRawJson(content);
    };
    reader.onerror = () => {
      setFileError('Не удалось прочитать файл.');
    };
    reader.readAsText(file);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (file) readJsonFile(file);
    input.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) readJsonFile(file);
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(buildAiBoardContext(data));
      setCopiedSchema(true);
      window.setTimeout(() => setCopiedSchema(false), 2000);
    } catch {
      setFileError('Не удалось скопировать в буфер обмена.');
    }
  };

  const handleSubmit = () => {
    if (!parsed || !parsed.ok) return;
    onImport(parsed.items.map((item) => item.task));
    onClose();
  };

  const errorText = fileError || (parsed && !parsed.ok ? parsed.error : '');
  const items = parsed && parsed.ok ? parsed.items : [];

  return (
    <div
      style={isMobile ? wrapMob : wrapDesk}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Импорт задачи из JSON"
    >
      <div
        className="fk-modal-enter"
        style={UI.taskSuggestion.shell(isMobile)}
        onClick={(event) => event.stopPropagation()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
      >
        <div style={UI.modal.header(true, { padding: isMobile ? '14px 16px' : '16px 24px' })}>
          <span style={UI.modal.headerLabel}>Импорт задачи (JSON)</span>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="fk-hover-subtle"
            style={UI.modal.closeButton}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div style={UI.taskSuggestion.body(isMobile)}>
          <div style={UI.taskSuggestion.intro}>
            Вставьте JSON-задачу от ИИ или перетащите сюда `.json`-файл — задача аккуратно добавится на доску без перезаписи базы.
          </div>

          <div style={UI.taskSuggestion.toolbarActions}>
            <label
              className={UI.control.buttonClass('subtle')}
              style={UI.control.button('subtle', 'sm', false, { cursor: 'pointer' })}
            >
              <Icon name="import" size={14} />
              Загрузить .json
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                style={UI.layout.hidden}
              />
            </label>

            <Btn variant="subtle" size="sm" onClick={() => void handleCopySchema()}>
              <Icon name={copiedSchema ? 'check' : 'copy'} size={14} />
              {copiedSchema ? 'Скопировано' : 'Шаблон для ИИ'}
            </Btn>
          </div>

          <div style={UI.taskSuggestion.field}>
            <label htmlFor="fk-task-import-json" style={UI.taskSuggestion.label}>
              JSON задачи или массива задач
            </label>
            <textarea
              id="fk-task-import-json"
              value={rawJson}
              onChange={(event) => {
                setFileError('');
                setRawJson(event.target.value);
              }}
              placeholder={'{\n  "title": "Проверить отчёт",\n  "project": "Работа",\n  "column": "В работе",\n  "priority": "high",\n  "checklists": ["Шаг 1", "Шаг 2"]\n}'}
              style={UI.control.input({
                ...UI.taskSuggestion.textArea,
                minHeight: 150,
                fontFamily: 'var(--font-mono)',
                fontSize: 12.5,
              })}
            />
          </div>

          {errorText && (
            <div role="alert" style={UI.taskSuggestion.statusLine('danger')}>
              <Icon name="warning" size={15} color={T.danger} />
              <span>{errorText}</span>
            </div>
          )}

          {items.length > 0 && (
            <div style={UI.taskSuggestion.stack}>
              {items.map((item) => {
                const priorityMeta = getTaskPriorityMeta(item.task.priority);
                return (
                  <div key={item.task.id} style={UI.taskSuggestion.panel(isMobile)}>
                    <div style={{ display: 'grid', gap: 8 }}>
                      <div style={{ color: T.text, fontSize: 14.5, fontWeight: 600 }}>
                        {item.task.title}
                      </div>
                      <div style={UI.taskSuggestion.taskBadges}>
                        <span style={UI.taskSuggestion.taskBadge('accent')}>
                          {item.projectName} → {item.columnName}
                        </span>
                        <span style={UI.taskSuggestion.taskBadge('default')}>
                          {priorityMeta.name}
                        </span>
                        {item.categoryName && (
                          <span style={UI.taskSuggestion.taskBadge('default')}>
                            {item.categoryName}
                          </span>
                        )}
                        {item.task.deadline && (
                          <span style={UI.taskSuggestion.taskBadge('muted')}>
                            {relDate(item.task.deadline)}
                            {item.task.time ? ` ${item.task.time}` : ''}
                          </span>
                        )}
                        {(item.task.checklists?.length ?? 0) > 0 && (
                          <span style={UI.taskSuggestion.taskBadge('muted')}>
                            Чек-лист: {item.task.checklists?.length}
                          </span>
                        )}
                      </div>
                      {item.warnings.length > 0 && (
                        <div style={UI.taskSuggestion.helper}>
                          {item.warnings.join(' · ')}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={UI.modal.footer({ padding: isMobile ? '12px 16px' : '14px 24px' })}>
          <span style={UI.taskSuggestion.footerMeta}>
            {items.length > 0 ? `Готово к добавлению: ${items.length}` : 'Ожидается JSON'}
          </span>
          <div style={UI.taskSuggestion.footerRow}>
            <Btn variant="subtle" onClick={onClose}>
              Отмена
            </Btn>
            <Btn variant="primary" disabled={items.length === 0} onClick={handleSubmit}>
              <Icon name="plus" size={16} />
              {items.length > 1 ? `Добавить (${items.length})` : 'Добавить'}
            </Btn>
          </div>
        </div>
      </div>
    </div>
  );
}
