import {
  type AgendaHabit,
  type AgendaTask,
  addLocalDays,
  everyNDaysDueKey,
  getHabitProgressValue,
  type HabitEntryValuesByDate,
  habitPeriodRange,
  isHabitArchivedOn,
  isHabitDoneOnDay,
  isHabitDueOnDay,
  isHabitPeriodSchedule,
  taskLabel,
  toDateKey,
} from "../agenda";
import { combineLocalDateAndTime } from "../date-time";
import { isCalendarBackedTask } from "../google-calendar/mapping";
import { readRows, type WidgetDbReader } from "../widgets/reader";
import { readHabitInputs } from "../widgets/today";
import { scheduledTasksQuery } from "./agenda";

export type ReminderOptions = { tasks: boolean; morning: boolean; habits: boolean };
export type TaskRef = { id: string; dueAt: number };
export type Snooze = TaskRef & { at: number };
export type Reminder = {
  at: number;
  title: string;
  body: string;
  task?: TaskRef;
  snoozes: Snooze[];
};

const DAYS = 32;
const MAX_PENDING = 60;

export function readReminderInputs(db: WidgetDbReader, now: number, options: ReminderOptions) {
  const today = new Date(now);
  const start = addLocalDays(today, 0).getTime();
  const end = addLocalDays(today, DAYS);
  const tasks =
    options.tasks || options.morning
      ? readRows(
          db,
          scheduledTasksQuery({
            rangeStartMs: start,
            rangeEndMs: end.getTime(),
            // A snooze can cross midnight or come from an older notification.
            overdueBeforeMs: options.tasks ? start : 0,
          }),
        ).map((task) => ({ ...task, content: task.content ?? "" }))
      : [];
  const habits = options.habits ? readHabitInputs(db, toDateKey(today), toDateKey(addLocalDays(end, -1))) : null;
  return { tasks, ...habits };
}

export function currentReminderTask(db: WidgetDbReader, ref: TaskRef) {
  const [task] = readRows(db, (q) =>
    q.selectFrom("item").select(["id", "dueAt", "hasDueTime", "providerType", "completedAt"]).where("id", "=", ref.id),
  );
  return task && task.dueAt === ref.dueAt && task.hasDueTime && task.completedAt == null && !isCalendarBackedTask(task);
}

function habitNeedsReminder(habit: AgendaHabit, key: string, entries: HabitEntryValuesByDate | undefined) {
  if (isHabitArchivedOn(habit, key)) return false;
  if (isHabitPeriodSchedule(habit.scheduleType) && habitPeriodRange(habit.scheduleType, key)[1] !== key) return false;
  if (habit.scheduleType === "everyNDays" && everyNDaysDueKey(habit, key, entries) !== key) return false;
  return (
    isHabitDueOnDay(habit, key, key, entries) &&
    !isHabitDoneOnDay(habit.target, getHabitProgressValue(habit, key, entries))
  );
}

type Entry = { label: string; task?: TaskRef; snooze?: Snooze; habit?: boolean };

export function planReminders(
  inputs: { tasks: AgendaTask[]; habits?: AgendaHabit[]; entriesByHabit?: ReadonlyMap<string, HabitEntryValuesByDate> },
  now: number,
  options: ReminderOptions,
  snoozes: Snooze[] = [],
): Reminder[] {
  const groups = new Map<number, Entry[]>();
  function add(at: number, entry: Entry) {
    if (at <= now) return;
    const group = groups.get(at) ?? [];
    group.push(entry);
    groups.set(at, group);
  }

  for (const task of inputs.tasks) {
    const { dueAt, id } = task;
    if (dueAt == null || task.completedAt != null || isCalendarBackedTask(task)) continue;
    if (task.hasDueTime && options.tasks) {
      const snooze = snoozes.find((s) => s.id === id && s.dueAt === dueAt && s.at > now);
      const at = snooze?.at ?? dueAt;
      if (at > now) add(at, { label: taskLabel(task), task: { id, dueAt }, snooze });
    } else if (!task.hasDueTime && options.morning) {
      add(combineLocalDateAndTime(new Date(dueAt), "08:00"), { label: taskLabel(task) });
    }
  }

  if (options.habits && inputs.habits?.length) {
    for (let i = 0; i < DAYS; i++) {
      const day = addLocalDays(new Date(now), i);
      const key = toDateKey(day);
      for (const habit of inputs.habits) {
        if (habitNeedsReminder(habit, key, inputs.entriesByHabit?.get(habit.id))) {
          add(combineLocalDateAndTime(day, "20:00"), { label: habit.name, habit: true });
        }
      }
    }
  }

  return [...groups]
    .sort(([a], [b]) => a - b)
    .slice(0, MAX_PENDING)
    .map(([at, entries]) => {
      const task = entries.length === 1 ? entries[0].task : undefined;
      const timed = entries.filter((entry) => entry.task).length;
      const title = task
        ? "Task due"
        : timed === entries.length
          ? `${timed} tasks due`
          : timed
            ? "Due now and today"
            : entries[0].habit
              ? "Unfinished habits"
              : "Today’s tasks";
      const preview = entries
        .slice(0, 3)
        .map((entry) => entry.label.slice(0, 80))
        .join(" · ");
      const body = entries.length > 3 ? `${preview} +${entries.length - 3} more` : preview;
      return { at, title, body, task, snoozes: entries.flatMap((entry) => entry.snooze ?? []) };
    });
}
