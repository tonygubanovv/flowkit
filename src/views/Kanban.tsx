import autoAnimate from '@formkit/auto-animate';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { UI } from '../styles/Styles';
import { compareTasksBySort, TaskSortBy } from '../lib/TaskFilters';
import { Task, Column, Project, Category, ID } from '../types/Schemas';
import { ContextMenuSubmenuTrigger, Icon, playTaskDragStartSound, playTaskDropSound, playTaskSaveSound } from '../components/ui/UiExports';
import { TaskCard } from '../components/TaskCard';
import { todayStr, shiftDate, getFirstDayOfMonth, playDoneSound } from '../lib/Helpers';
import { MONTHS, WDAYS } from '../lib/Constants';
import { normalizeTaskPriority, TASK_PRIORITY_OPTIONS } from '../lib/TaskPriority';

interface KanbanProps {
  columns: Column[];
  tasks: Task[];
  categories: Category[];
  projects: Project[];
  showProject?: boolean;
  sortBy?: TaskSortBy;
  onMoveToCol: (tid: ID, cid: ID) => void;
  onReorder: (tid: ID, ttid: ID, s: 'top' | 'bottom', cid: ID) => void;
  onMoveToLaneEdge: (tid: ID, edge: 'top' | 'bottom') => void;
  onToggle: (id: ID) => void;
  onTaskClick: (t: Task) => void;
  onDelete: (id: ID) => void;
  onSave?: (t: Task) => void;
}

type KanbanContextMenuState = {
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  measured: boolean;
  origin: string;
  task: Task;
};

function MenuCalendar({
  value,
  onChange,
}: {
  value?: string | null;
  onChange: (date: string) => void;
}) {
  const [viewDate, setViewDate] = useState(value ? new Date(`${value}T12:00:00`) : new Date());

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDay = getFirstDayOfMonth(year, month);

  const moveMonth = (offset: number) => {
    setViewDate(new Date(year, month + offset, 1));
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!event.deltaY) return;

    event.preventDefault();
    moveMonth(event.deltaY > 0 ? 1 : -1);
  };

  return (
    <div style={UI.kanban.menuCalendar} onWheel={handleWheel}>
      <div style={UI.kanban.menuCalendarHeader}>
        <button
          type="button"
          onClick={() => moveMonth(-1)}
          className="fk-hover-calendar-nav"
          style={UI.kanban.menuCalendarNav}
        >
          <Icon name="chevL" size={14} />
        </button>

        <div style={UI.kanban.menuCalendarTitle}>
          {MONTHS[month]} {year}
        </div>

        <button
          type="button"
          onClick={() => moveMonth(1)}
          className="fk-hover-calendar-nav"
          style={UI.kanban.menuCalendarNav}
        >
          <Icon name="chevR" size={14} />
        </button>
      </div>

      <div style={UI.kanban.menuCalendarWeekGrid}>
        {WDAYS.map((day) => (
          <div key={day} style={UI.kanban.menuCalendarWeekday}>
            {day}
          </div>
        ))}
      </div>

      <div style={UI.kanban.menuCalendarDayGrid}>
        {Array.from({ length: firstDay }).map((_, index) => (
          <div key={`blank-${index}`} />
        ))}

        {Array.from({ length: daysInMonth }).map((_, index) => {
          const day = index + 1;
          const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

          const isSelected = value === dateStr;
          const isToday = todayStr() === dateStr;

          return (
            <button
              key={dateStr}
              type="button"
              onClick={() => onChange(dateStr)}
              className={!isSelected && !isToday ? 'fk-hover-calendar-day' : undefined}
              style={UI.kanban.menuCalendarDay(isSelected, isToday)}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function KanbanView({
  columns,
  tasks,
  categories,
  projects,
  showProject,
  sortBy = 'default',
  onMoveToCol,
  onReorder,
  onMoveToLaneEdge,
  onToggle,
  onTaskClick,
  onDelete,
  onSave,
}: KanbanProps) {
  const [ctxMenu, setCtxMenu] = useState<KanbanContextMenuState | null>(null);
  const [showCal, setShowCal] = useState(false);
  const [showPriority, setShowPriority] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const dateWrapRef = useRef<HTMLDivElement | null>(null);
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const animatedScrollersRef = useRef<WeakSet<HTMLDivElement>>(new WeakSet());
  const dragScrollRef = useRef<{ frame: number | null; scroller: HTMLElement | null; speed: number }>({
    frame: null,
    scroller: null,
    speed: 0,
  });
  const [calendarPlacement, setCalendarPlacement] = useState({ flipX: false, flipY: false });

  const [draggedId, setDraggedId] = useState<ID | null>(null);
  const [draggedCardHeight, setDraggedCardHeight] = useState(84);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [dropCol, setDropCol] = useState<ID | null>(null);
  const dragSourceRef = useRef<{ id: ID; timer: number } | null>(null);
  const scrollersRef = useRef<Map<ID, HTMLDivElement>>(new Map());
  const dragModelsRef = useRef<Map<ID, { ids: ID[]; mids: number[] }>>(new Map());
  const dragMetaRef = useRef<{ sourceCol: ID; originIndex: number; originTop: number } | null>(null);
  const dropStateRef = useRef<{ col: ID; index: number } | null>(null);
  const lastDragYRef = useRef(0);

  const setColumnScrollerRef = (node: HTMLDivElement | null) => {
    if (!node || animatedScrollersRef.current.has(node)) return;

    animatedScrollersRef.current.add(node);
    autoAnimate(node, {
      duration: 180,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    });
  };

  const stopDragAutoScroll = () => {
    if (dragScrollRef.current.frame !== null) {
      cancelAnimationFrame(dragScrollRef.current.frame);
    }

    dragScrollRef.current = {
      frame: null,
      scroller: null,
      speed: 0,
    };
  };

  useLayoutEffect(() => () => {
    window.clearTimeout(dragSourceRef.current?.timer);
    stopDragAutoScroll();
  }, []);

  useLayoutEffect(() => {
    if (!draggedId) return;

    const models = new Map<ID, { ids: ID[]; mids: number[] }>();
    scrollersRef.current.forEach((scroller, colId) => {
      const ids: ID[] = [];
      const mids: number[] = [];
      scroller.querySelectorAll<HTMLElement>('[data-task-id]').forEach((node) => {
        if (node.dataset.taskId === draggedId) return;
        ids.push(node.dataset.taskId as ID);
        mids.push(node.offsetTop + node.offsetHeight / 2);
      });
      models.set(colId, { ids, mids });
    });
    dragModelsRef.current = models;

    const sourceCol = tasks.find((task) => task.id === draggedId)?.columnId;
    if (!sourceCol) return;

    let originIndex = 0;
    const sourceScroller = scrollersRef.current.get(sourceCol);
    if (sourceScroller) {
      const nodes = sourceScroller.querySelectorAll<HTMLElement>('[data-task-id]');
      for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].dataset.taskId === draggedId) break;
        originIndex += 1;
      }
    }

    const originTop = dragMetaRef.current?.originTop ?? 0;
    dragMetaRef.current = { sourceCol, originIndex, originTop };
    applyDropIndex(sourceCol, originIndex);
  }, [draggedId]);

  const finishDrag = () => {
    window.clearTimeout(dragSourceRef.current?.timer);
    dragSourceRef.current = null;
    dragModelsRef.current = new Map();
    dragMetaRef.current = null;
    dropStateRef.current = null;
    stopDragAutoScroll();
    setDraggedId(null);
    setDraggedCardHeight(84);
    setDropIndex(null);
    setDropCol(null);
  };

  const applyDropIndex = (colId: ID, index: number) => {
    dropStateRef.current = { col: colId, index };
    setDropCol((current) => (current === colId ? current : colId));
    setDropIndex((current) => (current === index ? current : index));
  };

  // Середины карточек снимаются один раз в компактной раскладке (без перетаскиваемой
  // карточки и без скелетона) и дальше не меняются: показ плейсхолдера не сдвигает
  // границы решения, поэтому цель не прыгает туда-сюда под курсором.
  const computeDropIndex = (colId: ID, clientY: number): number | null => {
    const scroller = scrollersRef.current.get(colId);
    const model = dragModelsRef.current.get(colId);
    if (!scroller || !model) return null;

    const contentY = clientY - scroller.getBoundingClientRect().top + scroller.scrollTop;
    let index = 0;
    while (index < model.mids.length && model.mids[index] < contentY) index += 1;
    return index;
  };

  const runDragAutoScroll = () => {
    const state = dragScrollRef.current;

    if (!state.scroller || !state.speed) {
      stopDragAutoScroll();
      return;
    }

    state.scroller.scrollTop += state.speed;

    const drop = dropStateRef.current;
    if (drop) {
      const index = computeDropIndex(drop.col, lastDragYRef.current);
      if (index !== null && index !== drop.index) {
        applyDropIndex(drop.col, index);
      }
    }

    state.frame = requestAnimationFrame(runDragAutoScroll);
  };

  const updateDragAutoScroll = (event: React.DragEvent<HTMLElement>) => {
    if (!draggedId) {
      stopDragAutoScroll();
      return;
    }

    const current = event.currentTarget as HTMLElement;
    const scroller =
      current.dataset.kanbanScroller === 'true'
        ? current
        : (current.closest('[data-kanban-scroller="true"]') as HTMLElement | null) ||
          current.querySelector<HTMLElement>('[data-kanban-scroller="true"]');
    if (!scroller) {
      stopDragAutoScroll();
      return;
    }

    const rect = scroller.getBoundingClientRect();
    const threshold = 120;
    const topDistance = event.clientY - rect.top;
    const bottomDistance = rect.bottom - event.clientY;
    const maxSpeed = 14;
    let speed = 0;

    if (topDistance < threshold) {
      speed = -Math.max(2, ((threshold - Math.max(0, topDistance)) / threshold) * maxSpeed);
    } else if (bottomDistance < threshold) {
      speed = Math.max(2, ((threshold - Math.max(0, bottomDistance)) / threshold) * maxSpeed);
    }

    dragScrollRef.current.scroller = scroller;
    dragScrollRef.current.speed = speed;

    if (!speed) {
      stopDragAutoScroll();
      return;
    }

    if (dragScrollRef.current.frame === null) {
      dragScrollRef.current.frame = requestAnimationFrame(runDragAutoScroll);
    }
  };

  const updateTaskDate = (task: Task, date: string | null) => {
    if (onSave) {
      onSave({ ...task, deadline: date });
      playTaskSaveSound();
    }

    setCtxMenu(null);
    setShowCal(false);
    setShowPriority(false);
  };

  const updateTaskPriority = (task: Task, priority: Task['priority']) => {
    if (onSave) {
      onSave({ ...task, priority: normalizeTaskPriority(priority) });
      playTaskSaveSound();
    }

    setCtxMenu(null);
    setShowCal(false);
    setShowPriority(false);
  };

  const moveContextTaskToLaneEdge = (edge: 'top' | 'bottom') => {
    if (!ctxMenu) return;

    onMoveToLaneEdge(ctxMenu.task.id, edge);
    setCtxMenu(null);
    setShowCal(false);
    setShowPriority(false);
  };

  useLayoutEffect(() => {
    if (!ctxMenu || !menuRef.current) return;

    const margin = 12;
    const pointerGap = 24;
    const rect = menuRef.current.getBoundingClientRect();
    const nextX =
      ctxMenu.anchorX + pointerGap + rect.width + margin > window.innerWidth
        ? ctxMenu.anchorX - rect.width - pointerGap
        : ctxMenu.anchorX + pointerGap;
    const nextY =
      ctxMenu.anchorY + pointerGap + rect.height + margin > window.innerHeight
        ? ctxMenu.anchorY - rect.height - pointerGap
        : ctxMenu.anchorY + pointerGap;
    const originX = nextX < ctxMenu.anchorX ? 'right' : 'left';
    const originY = nextY < ctxMenu.anchorY ? 'bottom' : 'top';
    const clampedX = Math.max(margin, Math.min(nextX, window.innerWidth - rect.width - margin));
    const clampedY = Math.max(margin, Math.min(nextY, window.innerHeight - rect.height - margin));

    if (!ctxMenu.measured || clampedX !== ctxMenu.x || clampedY !== ctxMenu.y) {
      setCtxMenu((current) =>
        current
          ? {
              ...current,
              x: clampedX,
              y: clampedY,
              origin: `${originX} ${originY}`,
              measured: true,
            }
          : current,
      );
    }
  }, [ctxMenu, showCal]);

  useLayoutEffect(() => {
    if (!showCal || !dateWrapRef.current || !calendarRef.current) return;

    const margin = 12;
    const gap = 8;
    const triggerRect = dateWrapRef.current.getBoundingClientRect();
    const calendarRect = calendarRef.current.getBoundingClientRect();
    const flipX = triggerRect.right + gap + calendarRect.width + margin > window.innerWidth;
    const flipY = triggerRect.top + calendarRect.height + margin > window.innerHeight;

    setCalendarPlacement((current) =>
      current.flipX === flipX && current.flipY === flipY ? current : { flipX, flipY },
    );
  }, [showCal, ctxMenu]);

  return (
    <div
      style={UI.kanban.layout}
      onClick={() => {
        setCtxMenu(null);
        setShowCal(false);
        setShowPriority(false);
      }}
    >
      <style>{`
        @keyframes menuShow {
          from {
            opacity: 0;
            transform: scale(0.96);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }

        @keyframes subMenuShow {
          from {
            opacity: 0;
            transform: translateX(-10px);
          }
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        @keyframes skeletonPop {
          0% {
            opacity: 0;
            transform: scaleY(0.98);
          }
          100% {
            opacity: 1;
            transform: scaleY(1);
          }
        }

        .skeleton-anim {
          animation: skeletonPop 0.12s ease-out forwards;
        }
      `}</style>

      {columns.map((col) => {
        const colTasks = tasks
          .filter((task) => task.columnId === col.id)
          .sort((a, b) => {
            if (sortBy !== 'default') {
              return compareTasksBySort(a, b, sortBy, categories);
            }

            return (a.order ?? 0) - (b.order ?? 0);
          });

        const isColActive = dropCol === col.id;
        const showSkeleton = Boolean(draggedId) && isColActive && dropIndex !== null;
        const dragOrderIndex = new Map<ID, number>();
        if (draggedId) {
          let index = 0;
          for (const task of colTasks) {
            if (task.id !== draggedId) dragOrderIndex.set(task.id, index++);
          }
        }

        return (
          <div
            key={col.id}
            style={UI.kanban.column}
            onDragOver={(event) => {
              if (!dragSourceRef.current) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              updateDragAutoScroll(event);
            }}
            onDrop={(event) => {
              const dragId = dragSourceRef.current?.id;
              if (!dragId) return;
              event.preventDefault();

              const drop = dropStateRef.current;
              const model = dragModelsRef.current.get(col.id);
              const meta = dragMetaRef.current;

              if (drop && drop.col === col.id && model) {
                const isNoop = meta && meta.sourceCol === col.id && drop.index === meta.originIndex;
                if (!isNoop) {
                  playTaskDropSound();
                  if (model.ids.length === 0) {
                    onMoveToCol(dragId, col.id);
                  } else if (drop.index >= model.ids.length) {
                    onReorder(dragId, model.ids[model.ids.length - 1], 'bottom', col.id);
                  } else {
                    onReorder(dragId, model.ids[drop.index], 'top', col.id);
                  }
                }
              } else {
                playTaskDropSound();
                onMoveToCol(dragId, col.id);
              }

              finishDrag();
            }}
          >
            <div
              style={UI.kanban.columnHeader}
            >
              <div
                style={UI.kanban.columnAccent(col.color)}
              />

              <span
                style={UI.kanban.columnTitle}
              >
                {col.name.toUpperCase()}
              </span>

              <span
                style={UI.kanban.columnCount}
              >
                {colTasks.length}
              </span>
            </div>

            <div
              data-kanban-scroller="true"
              ref={(node) => {
                if (node) scrollersRef.current.set(col.id, node);
                else scrollersRef.current.delete(col.id);
                setColumnScrollerRef(node);
              }}
              style={UI.kanban.columnScroller}
              onWheel={(event) => {
                if (!draggedId) return;
                event.currentTarget.scrollTop += event.deltaY;
              }}
              onDragOver={(event) => {
                if (!dragSourceRef.current) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'move';
                lastDragYRef.current = event.clientY;
                updateDragAutoScroll(event);
                const index = computeDropIndex(col.id, event.clientY);
                if (index !== null) applyDropIndex(col.id, index);
              }}
            >
              {colTasks.map((task) => {
                const isDraggedCard = draggedId === task.id;
                const compactIndex = dragOrderIndex.get(task.id);
                const wrapperStyle = isDraggedCard
                  ? {
                      position: 'absolute' as const,
                      top: dragMetaRef.current?.originTop ?? 0,
                      left: 8,
                      right: 8,
                      opacity: 0,
                      pointerEvents: 'none' as const,
                    }
                  : showSkeleton && compactIndex !== undefined
                    ? { order: compactIndex + (compactIndex >= (dropIndex as number) ? 1 : 0) }
                    : undefined;

                return (
                  <div
                    key={task.id}
                    data-task-id={task.id}
                    style={wrapperStyle}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', task.id);
                      playTaskDragStartSound();
                      setDraggedCardHeight(Math.max(72, Math.round(event.currentTarget.getBoundingClientRect().height)));
                      dragMetaRef.current = { sourceCol: col.id, originIndex: 0, originTop: event.currentTarget.offsetTop };
                      // Keep the source mounted and let the browser capture its drag image first.
                      const timer = window.setTimeout(() => {
                        setDraggedId(task.id);
                      }, 0);
                      dragSourceRef.current = { id: task.id, timer };
                      setDropCol(col.id);
                      setDropIndex(null);
                    }}
                    onDragEnd={finishDrag}
                  >
                    <TaskCard
                      task={task}
                      categories={categories}
                      projects={projects}
                      showProject={showProject}
                      isDragged={isDraggedCard}
                      isSelected={ctxMenu?.task.id === task.id}
                      onClick={() => onTaskClick(task)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        setCtxMenu({
                          x: event.clientX,
                          y: event.clientY,
                          anchorX: event.clientX,
                          anchorY: event.clientY,
                          measured: false,
                          origin: 'left top',
                          task,
                        });
                      }}
                    />
                  </div>
                );
              })}

              <div
                className="skeleton-anim"
                style={UI.compose(UI.kanban.skeleton, {
                  height: draggedCardHeight,
                  minHeight: draggedCardHeight,
                  display: showSkeleton ? 'block' : 'none',
                  order: dropIndex ?? 0,
                })}
              />

              <div
                style={UI.compose(
                  UI.kanban.dropFiller,
                  showSkeleton ? { order: colTasks.length + 1 } : undefined,
                )}
              />
            </div>
          </div>
        );
      })}

      {ctxMenu && (
        <div
          ref={menuRef}
          style={UI.compose(
            UI.kanban.menuOverlay,
            UI.kanban.contextMenu(ctxMenu.x, ctxMenu.y),
            { transformOrigin: ctxMenu.origin },
            !ctxMenu.measured && UI.kanban.menuMeasuring,
          )}
          onClick={(event) => event.stopPropagation()}
        >
          <div style={UI.kanban.menuLabel}>{'\u0414\u0435\u0439\u0441\u0442\u0432\u0438\u044f'}</div>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => {
              if (!ctxMenu.task.completed) {
                playDoneSound();
              }

              onToggle(ctxMenu.task.id);
              setCtxMenu(null);
            }}
          >
            <Icon name="check" size={16} color={ctxMenu.task.completed ? 'var(--muted)' : 'var(--success)'} />
            {ctxMenu.task.completed ? '\u041e\u0442\u043c\u0435\u043d\u0438\u0442\u044c \u0432\u044b\u043f\u043e\u043b\u043d\u0435\u043d\u0438\u0435' : '\u0412\u044b\u043f\u043e\u043b\u043d\u0438\u0442\u044c'}
          </button>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => {
              onTaskClick(ctxMenu.task);
              setCtxMenu(null);
            }}
          >
            <Icon name="edit" size={16} color="var(--text2)" />
            {'\u0418\u0437\u043c\u0435\u043d\u0438\u0442\u044c'}
          </button>

          <div style={UI.kanban.menuSeparator} />

          <div style={UI.kanban.menuLabel}>{'\u041f\u043e\u043b\u043e\u0436\u0435\u043d\u0438\u0435'}</div>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => moveContextTaskToLaneEdge('top')}
          >
            <Icon name="chevD" size={16} color="var(--text2)" style={{ transform: 'rotate(180deg)' }} />
            {'\u0412\u0435\u0440\u0445 \u0434\u043e\u0440\u043e\u0436\u043a\u0438'}
          </button>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => moveContextTaskToLaneEdge('bottom')}
          >
            <Icon name="chevD" size={16} color="var(--text2)" />
            {'\u041d\u0438\u0437 \u0434\u043e\u0440\u043e\u0436\u043a\u0438'}
          </button>

          <div style={UI.kanban.menuSeparator} />

          <div style={UI.kanban.menuLabel}>{'\u041f\u0440\u0438\u043e\u0440\u0438\u0442\u0435\u0442'}</div>

          <ContextMenuSubmenuTrigger
            icon="bolt"
            label="Приоритет"
            open={showPriority}
            onOpen={() => {
              setShowCal(false);
              setShowPriority(true);
            }}
            submenuStyle={UI.compose(
              UI.kanban.submenu,
              UI.kanban.submenuPosition(false, false),
              { width: 220, padding: 8 },
            )}
          >
            {TASK_PRIORITY_OPTIONS.map((priority) => (
              <button
                key={priority.id}
                type="button"
                style={UI.kanban.menuButton}
                className="fk-hover-subtle"
                onClick={() => updateTaskPriority(ctxMenu.task, priority.id)}
              >
                {priority.icon ? <Icon name={priority.icon} size={14} color={priority.color} /> : <span style={{ width: 14 }} />}
                {priority.name}
              </button>
            ))}
          </ContextMenuSubmenuTrigger>

          <div style={UI.kanban.menuSeparator} />

          <div style={UI.kanban.menuLabel}>{'\u0421\u0440\u043e\u043a'}</div>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => updateTaskDate(ctxMenu.task, todayStr())}
          >
            <Icon name="sun" size={16} color="var(--text2)" />
            {'\u0421\u0435\u0433\u043e\u0434\u043d\u044f'}
          </button>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => updateTaskDate(ctxMenu.task, shiftDate(1))}
          >
            <Icon name="calendar" size={16} color="var(--text2)" />
            {'\u0417\u0430\u0432\u0442\u0440\u0430'}
          </button>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => updateTaskDate(ctxMenu.task, shiftDate(7))}
          >
            <Icon name="calendarWeek" size={16} color="var(--text2)" />
            {'\u0427\u0435\u0440\u0435\u0437 \u043d\u0435\u0434\u0435\u043b\u044e'}
          </button>

          <ContextMenuSubmenuTrigger
            icon="calendar"
            label="Выбрать дату..."
            open={showCal}
            onOpen={() => {
              setShowCal(true);
              setShowPriority(false);
            }}
            containerRef={dateWrapRef}
            submenuRef={calendarRef}
            submenuStyle={UI.compose(
              UI.kanban.submenu,
              UI.kanban.submenuPosition(calendarPlacement.flipY, calendarPlacement.flipX),
            )}
          >
            <MenuCalendar value={ctxMenu.task.deadline} onChange={(date) => updateTaskDate(ctxMenu.task, date)} />
          </ContextMenuSubmenuTrigger>

          <button
            type="button"
            style={UI.kanban.menuButton}
            className="fk-hover-subtle"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => updateTaskDate(ctxMenu.task, null)}
          >
            <Icon name="x" size={16} color="var(--muted)" />
            {'\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0441\u0440\u043e\u043a'}
          </button>

          <div style={UI.kanban.menuSeparator} />

          <button
            type="button"
            style={UI.compose(UI.kanban.menuButton, UI.kanban.dangerMenuButton)}
            className="fk-hover-danger-soft"
            onMouseEnter={() => {
              setShowCal(false);
              setShowPriority(false);
            }}
            onClick={() => {
              onDelete(ctxMenu.task.id);
              setCtxMenu(null);
            }}
          >
            <Icon name="trash" size={16} />
            {'\u0423\u0434\u0430\u043b\u0438\u0442\u044c \u0437\u0430\u0434\u0430\u0447\u0443'}
          </button>
        </div>
      )}
    </div>
  );
}


