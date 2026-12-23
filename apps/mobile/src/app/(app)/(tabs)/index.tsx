import {
  type AgendaHabit,
  type AgendaRow,
  type AgendaSection,
  type AgendaTask,
  type AgendaTaskRow,
  type DayHabitProgress,
  orderTodaySectionRows,
  parseDateKey,
  taskLabel,
} from "@productivity/core/agenda";
import { type CalendarDayInfo, useAgenda } from "@productivity/core/data/agenda";
import { saveItemOrder } from "@productivity/core/data/items";
import { formatDueDateLabel } from "@productivity/core/date-time";
import { isCalendarBackedTask } from "@productivity/core/google-calendar/mapping";
import { useReorderable } from "@productivity/core/use-reorderable";
import { useDb } from "@productivity/core/user-db/db-context";
import { differenceInCalendarDays, format } from "date-fns";
import { useLocalSearchParams, useRouter } from "expo-router";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, type TextInputInstance, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { Canvas, Path, Skia } from "react-native-skia";
import { useCSSVariable } from "uniwind";
import { useDeferAppUpdate } from "../../../components/app-update-provider";
import { useTabContentInset } from "../../../components/assistant-button";
import { GlobalActions } from "../../../components/global-actions";
import { type DragHandle, ReorderableList } from "../../../components/reorderable-list";
import { ScreenHeader } from "../../../components/screen-header";
import { Checkbox, HabitCheck } from "../../../components/ui/checkbox";
import { EmptyState } from "../../../components/ui/empty-state";
import { Icon } from "../../../components/ui/icon";
import { IconButton } from "../../../components/ui/icon-button";
import { Input } from "../../../components/ui/input";
import { confirmHabitReset } from "../../../lib/habits";
import { listItemExit, listLayoutTransition } from "../../../lib/list-transitions";
import { useCurrentDayKey } from "../../../lib/use-current-day";
import { cn } from "../../../lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

type Agenda = ReturnType<typeof useAgenda>;

const isRowDone = (row: AgendaRow) => (row.kind === "task" ? row.completed : row.done);

/** Subtitle under the day title; always set, so switching days doesn't shift the layout. */
function daySubtitle(date: Date, todayKey: string) {
  const days = differenceInCalendarDays(date, parseDateKey(todayKey));
  if (days === 0) return format(date, "EEEE, MMMM d");
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

export default function TodayScreen() {
  const contentInset = useTabContentInset();
  const agenda = useAgenda(useCurrentDayKey(), { keepMonthGrid: true });
  const router = useRouter();
  const { reminder } = useLocalSearchParams<{ reminder?: string }>();
  const { goToToday } = agenda;
  useEffect(() => {
    if (reminder) goToToday();
  }, [reminder, goToToday]);
  const [showCompleted, setShowCompleted] = useState(false);
  const [dragging, setDragging] = useState(false);

  const headerLabel = agenda.isSelectedToday ? "Today" : format(agenda.selectedDate, "EEE, MMM d");
  const activeSections = useMemo(
    () =>
      agenda.sections.reduce<AgendaSection[]>((result, section) => {
        const rows = orderTodaySectionRows(section).filter((row) => !isRowDone(row));
        if (rows.length > 0) result.push({ ...section, rows });
        return result;
      }, []),
    [agenda.sections],
  );
  const completedRows = useMemo(() => agenda.sections.flatMap((s) => s.rows.filter(isRowDone)), [agenda.sections]);

  // The viewed day is where "Scheduled" puts an inbox task, like quick-add and the inbox's schedule action.
  const openTask = (id: string) => router.push({ pathname: "/task/[id]", params: { id, day: agenda.selectedKey } });
  // Rows get the actions rather than `agenda` (a new object every render), so the compiler can
  // skip rows whose data didn't change.
  const actions: RowActions = {
    openTask,
    toggleTaskCompleted: agenda.toggleTaskCompleted,
    moveTaskToToday: agenda.moveTaskToToday,
    toggleHabitDone: agenda.toggleHabitDone,
    incrementHabit: agenda.incrementHabit,
    completeInboxTask: agenda.completeInboxTask,
    scheduleInboxTask: agenda.scheduleInboxTask,
  };

  return (
    <View className="flex-1 bg-background">
      <ScreenHeader
        title={headerLabel}
        subtitle={daySubtitle(agenda.selectedDate, agenda.todayKey)}
        actions={
          <>
            <GlobalActions taskDay={agenda.selectedKey} />
            <IconButton
              icon={agenda.calendarExpanded ? "chevron-up" : "calendar"}
              label={agenda.calendarExpanded ? "Collapse calendar" : "Expand calendar"}
              onPress={agenda.toggleCalendarExpanded}
            />
          </>
        }
      >
        <CalendarStrip agenda={agenda} />
      </ScreenHeader>

      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-1"
        contentContainerStyle={{ paddingBottom: contentInset }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEnabled={!dragging}
      >
        <QuickAddTask selectedLabel={headerLabel} onCreate={agenda.createTask} />

        {agenda.inboxTasks.length > 0 && (
          <InboxSection tasks={agenda.inboxTasks} selectedLabel={headerLabel} actions={actions} />
        )}

        {activeSections.length === 0 && completedRows.length === 0 ? (
          <EmptyState
            icon="sun"
            title="Nothing planned"
            description="Add a task above, or set up habits to see them here."
          />
        ) : (
          <>
            {activeSections.map((section) => (
              <Animated.View
                key={section.bucket}
                collapsable={false}
                layout={listLayoutTransition}
                exiting={listItemExit}
                className="gap-1"
              >
                <SectionTitle label={section.label} destructive={section.bucket === "overdue"} />
                {section.bucket === "anytime" && (
                  <ReorderableTasks rows={section.rows} actions={actions} onDraggingChange={setDragging} />
                )}
                {section.rows
                  .filter((row) => section.bucket !== "anytime" || !isManuallyOrdered(row))
                  .map((row) => (
                    <AgendaRowView
                      key={`${row.kind}:${row.id}:${row.kind === "habit" ? row.dateKey : ""}`}
                      row={row}
                      overdue={section.bucket === "overdue"}
                      actions={actions}
                    />
                  ))}
              </Animated.View>
            ))}
            {completedRows.length > 0 && (
              <Animated.View layout={listLayoutTransition} className="gap-1">
                <CollapsibleSectionTitle
                  label={`Completed · ${completedRows.length}`}
                  expanded={showCompleted}
                  onToggle={() => setShowCompleted((value) => !value)}
                />
                {showCompleted &&
                  completedRows.map((row) => (
                    <AgendaRowView key={`${row.kind}:${row.id}`} row={row} overdue={false} actions={actions} />
                  ))}
              </Animated.View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/** Untimed open tasks of a day keep the manual order set by dragging them, as on web. */
const isManuallyOrdered = (row: AgendaRow): row is AgendaTaskRow =>
  row.kind === "task" && !row.completed && !row.task.hasDueTime;

type RowActions = Pick<
  Agenda,
  | "toggleTaskCompleted"
  | "moveTaskToToday"
  | "toggleHabitDone"
  | "incrementHabit"
  | "completeInboxTask"
  | "scheduleInboxTask"
> & { openTask: (id: string) => void };

function ReorderableTasks({
  rows,
  actions,
  onDraggingChange,
}: {
  rows: readonly AgendaRow[];
  actions: RowActions;
  onDraggingChange: (dragging: boolean) => void;
}) {
  const db = useDb();
  const { fontScale } = useWindowDimensions();
  // Reordering maps offsets to equal-height slots: two text-base lines (24 sp each), plus
  // the title's vertical padding. Scale the slot with the system text size as well.
  const rowHeight = Math.max(48, Math.ceil(48 * fontScale) + 16);
  // The tasks themselves, not wrappers, so an unchanged task is the same object after a refresh.
  const tasks = useMemo(() => rows.filter(isManuallyOrdered).map((row) => row.task), [rows]);
  const save = useCallback((changes: { id: string; order: number }[]) => saveItemOrder(db.db, changes), [db]);
  const { items, move } = useReorderable(tasks, save);
  if (items.length === 0) return null;

  return (
    <ReorderableList
      items={items}
      rowHeight={rowHeight}
      animateChanges
      onMove={move}
      onDraggingChange={onDraggingChange}
      rowClassName="bg-background"
      renderItem={(task, handle) => (
        <TaskRow task={task} completed={false} overdue={false} handle={handle} actions={actions} />
      )}
    />
  );
}

function SectionTitle({ label, destructive = false }: { label: string; destructive?: boolean }) {
  return (
    <Text
      className={`py-1 font-medium text-xs uppercase tracking-wide ${destructive ? "text-destructive" : "text-muted-foreground"}`}
    >
      {label}
    </Text>
  );
}

/** Section label that toggles its rows, as used by the Inbox and Completed groups. */
function CollapsibleSectionTitle({
  label,
  expanded,
  onToggle,
}: {
  label: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onToggle}
      className="flex-row items-center gap-1 py-1"
    >
      <Icon name={expanded ? "chevron-down" : "chevron-right"} size={14} colorClassName="accent-muted-foreground" />
      <Text className="font-medium text-muted-foreground text-xs uppercase tracking-wide">{label}</Text>
    </Pressable>
  );
}

type RingColors = { fill: string; track: string };

function CalendarStrip({ agenda }: { agenda: Agenda }) {
  const { dayInfos, calendarExpanded, selectedDate, selectedKey, todayKey } = agenda;
  const [primary, mutedForeground] = useCSSVariable(["--color-primary", "--color-muted-foreground"]) as (
    | string
    | undefined
  )[];
  const ringColors: RingColors = { fill: primary ?? "#8b5cf6", track: mutedForeground ?? "#71717a" };
  const weeks = useMemo(() => {
    const rows: CalendarDayInfo[][] = [];
    for (let i = 0; i < dayInfos.length; i += 7) rows.push(dayInfos.slice(i, i + 7));
    return rows;
  }, [dayInfos]);

  // `dayInfos` always covers the month grid. Collapsed, only the selected day's week shows; the
  // other rows mount hidden after the next frame, so expanding shows existing cells instead of
  // creating ~35 of them on tap (which roughly halved the expand on a Pixel 7).
  const monthKey = format(selectedDate, "yyyy-MM");
  const [mountedMonth, setMountedMonth] = useState<string | null>(null);
  useEffect(() => {
    if (mountedMonth === monthKey) return;
    const frame = requestAnimationFrame(() => startTransition(() => setMountedMonth(monthKey)));
    return () => cancelAnimationFrame(frame);
  }, [mountedMonth, monthKey]);

  const arrow = (delta: -1 | 1, className?: string) => (
    <IconButton
      icon={delta < 0 ? "chevron-left" : "chevron-right"}
      label={`${delta < 0 ? "Previous" : "Next"} ${calendarExpanded ? "month" : "week"}`}
      onPress={() => agenda.shiftCalendar(delta)}
      iconClassName="accent-muted-foreground"
      size={18}
      className={cn("size-8", className)}
    />
  );

  const grid = (
    <View className="flex-1 gap-1">
      <View className="flex-row">
        {WEEKDAYS.map((weekday) => (
          <Text key={weekday} className="flex-1 text-center font-medium text-[11px] text-muted-foreground">
            {weekday[0]}
          </Text>
        ))}
      </View>
      {weeks.map((week) => {
        const shown = calendarExpanded || week.some((day) => day.dateKey === selectedKey);
        if (!shown && mountedMonth !== monthKey) return null;
        return (
          <View key={week[0]?.dateKey} className="flex-row" style={shown ? SHOWN_ROW : HIDDEN_ROW}>
            {week.map((day) => (
              <DayCell
                key={day.dateKey}
                day={day}
                selected={day.dateKey === selectedKey}
                isToday={day.dateKey === todayKey}
                muted={calendarExpanded && day.date.getMonth() !== selectedDate.getMonth()}
                ringColors={ringColors}
                onSelect={agenda.selectDateKey}
              />
            ))}
          </View>
        );
      })}
    </View>
  );

  // The month title only shows with the month grid; a single week has its arrows beside it,
  // lined up with the dates.
  if (!calendarExpanded) {
    return (
      <View className="-mx-2 flex-row items-end">
        {arrow(-1, "mb-2.5")}
        {grid}
        {arrow(1, "mb-2.5")}
      </View>
    );
  }

  return (
    <View className="gap-1">
      <View className="flex-row items-center">
        {arrow(-1)}
        <Text className="flex-1 text-center font-medium text-muted-foreground text-sm">
          {format(selectedDate, "MMMM yyyy")}
        </Text>
        {arrow(1)}
      </View>
      <View className="flex-row">{grid}</View>
    </View>
  );
}

// Set both ways explicitly: an unset `display` could keep a reused native view's previous value.
const SHOWN_ROW = { display: "flex" } as const;
const HIDDEN_ROW = { display: "none" } as const;

function DayCell({
  day,
  selected,
  isToday,
  muted,
  ringColors,
  onSelect,
}: {
  day: CalendarDayInfo;
  selected: boolean;
  isToday: boolean;
  muted: boolean;
  ringColors: RingColors;
  onSelect: (dateKey: string) => void;
}) {
  const progress = day.habitProgress;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${format(day.date, "EEEE, MMMM d")}${
        progress ? `, ${progress.done} of ${progress.due} habits done` : ""
      }`}
      accessibilityState={{ selected }}
      onPress={() => onSelect(day.dateKey)}
      className={`mx-0.5 flex-1 items-center gap-0.5 rounded-lg py-1 active:bg-muted ${
        muted && !selected ? "opacity-40" : ""
      }`}
    >
      {/* Not collapsable: Android flattens it while it has no background, and the native view it gets
          once selected loses its corner radius. */}
      <View
        collapsable={false}
        className={`size-8 items-center justify-center rounded-full ${selected ? "bg-primary" : "bg-transparent"}`}
      >
        {progress && !selected && <HabitProgressRing progress={progress} colors={ringColors} />}
        <Text
          className={`font-semibold text-base ${
            selected ? "text-primary-foreground" : isToday ? "text-primary" : "text-foreground"
          }`}
        >
          {day.date.getDate()}
        </Text>
      </View>
      <View className={`size-1 rounded-full ${day.hasIncompleteTasks ? "bg-primary" : "bg-transparent"}`} />
    </Pressable>
  );
}

const RING_SIZE = 32;
const RING_STROKE = 2;

/** The day's habits done so far as a ring around the date, filling clockwise from the top (as on web). */
function HabitProgressRing({ progress, colors }: { progress: DayHabitProgress; colors: RingColors }) {
  const ratio = progress.due > 0 ? Math.min(1, progress.done / progress.due) : 0;
  const { track, arc } = useMemo(() => {
    const inset = RING_STROKE / 2;
    const oval = Skia.XYWHRect(inset, inset, RING_SIZE - RING_STROKE, RING_SIZE - RING_STROKE);
    const arc = Skia.PathBuilder.Make();
    if (ratio >= 1) arc.addArc(oval, -90, 359.99);
    else if (ratio > 0) arc.addArc(oval, -90, 360 * ratio);
    return { track: Skia.Path.Oval(oval), arc: arc.detach() };
  }, [ratio]);

  return (
    <Canvas pointerEvents="none" style={{ position: "absolute", width: RING_SIZE, height: RING_SIZE }}>
      <Path path={track} style="stroke" strokeWidth={RING_STROKE} color={colors.track} opacity={0.25} />
      <Path path={arc} style="stroke" strokeWidth={RING_STROKE} strokeCap="round" color={colors.fill} />
    </Canvas>
  );
}

function QuickAddTask({
  selectedLabel,
  onCreate,
}: {
  selectedLabel: string;
  onCreate: (title: string, scheduled: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [toInbox, setToInbox] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  useDeferAppUpdate(title.length > 0);

  const submit = () => {
    if (!title.trim()) return;
    onCreate(title, !toInbox);
    setTitle("");
  };

  return (
    <View className="h-12 flex-row items-center gap-1 rounded-xl border border-border bg-card px-1">
      <IconButton
        icon="plus"
        label="Add task"
        onPress={() => (title.trim() ? submit() : inputRef.current?.focus())}
        iconClassName="accent-primary"
        size={18}
      />
      <Input
        ref={inputRef}
        value={title}
        onChangeText={setTitle}
        onSubmitEditing={submit}
        submitBehavior="submit"
        returnKeyType="done"
        placeholder={
          toInbox
            ? "Add to inbox"
            : `Add a task for ${selectedLabel.toLowerCase() === "today" ? "today" : selectedLabel}`
        }
        className="h-full flex-1"
      />
      {/* Shows where the task goes, like the web's destination toggle. */}
      <IconButton
        icon={toInbox ? "inbox" : "calendar"}
        label={toInbox ? "Send new task to inbox" : `Schedule new task for ${selectedLabel}`}
        onPress={() => setToInbox((value) => !value)}
        iconClassName="accent-muted-foreground"
        size={18}
      />
    </View>
  );
}

function InboxSection({
  tasks,
  selectedLabel,
  actions,
}: {
  tasks: AgendaTask[];
  selectedLabel: string;
  actions: RowActions;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Animated.View collapsable={false} layout={listLayoutTransition} exiting={listItemExit} className="gap-1">
      <CollapsibleSectionTitle
        label={`Inbox · ${tasks.length}`}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
      />
      {expanded &&
        tasks.map((task) => <InboxRow key={task.id} task={task} selectedLabel={selectedLabel} actions={actions} />)}
    </Animated.View>
  );
}

function InboxRow({ task, selectedLabel, actions }: { task: AgendaTask; selectedLabel: string; actions: RowActions }) {
  return (
    <Animated.View
      layout={listLayoutTransition}
      exiting={listItemExit}
      className="min-h-11 flex-row items-center gap-3"
    >
      <Checkbox
        checked={false}
        optimistic
        label={`Complete ${taskLabel(task)}`}
        onPress={() => actions.completeInboxTask(task.id, true)}
      />
      <Pressable className="flex-1 py-2" onPress={() => actions.openTask(task.id)}>
        <TaskTitle task={task} />
      </Pressable>
      <IconButton
        icon="calendar"
        label={`Schedule for ${selectedLabel}`}
        onPress={() => actions.scheduleInboxTask(task.id)}
        iconClassName="accent-muted-foreground"
        size={16}
        className="size-8"
      />
    </Animated.View>
  );
}

/** Spreads the row into fields so rows get the (stable) task or habit objects, not the wrapper. */
function AgendaRowView({ row, overdue, actions }: { row: AgendaRow; overdue: boolean; actions: RowActions }) {
  if (row.kind === "task") {
    return <TaskRow task={row.task} completed={row.completed} overdue={overdue} actions={actions} />;
  }
  return (
    <HabitRow
      habit={row.habit}
      dateKey={row.dateKey}
      value={row.value}
      dayValue={row.dayValue}
      done={row.done}
      editable={row.editable}
      overdue={overdue}
      actions={actions}
    />
  );
}

function TaskTitle({ task, completed = false }: { task: AgendaTask; completed?: boolean }) {
  const hasTitle = task.title.trim().length > 0;
  return (
    <Text
      numberOfLines={2}
      className={`text-base ${hasTitle ? "text-foreground" : "text-muted-foreground"} ${completed ? "line-through" : ""}`}
    >
      {taskLabel(task)}
    </Text>
  );
}

function TaskRow({
  task,
  completed,
  overdue,
  handle,
  actions,
}: {
  task: AgendaTask;
  completed: boolean;
  overdue: boolean;
  /** Set for rows in a reorderable list: a two-line slot with a grip at the end. */
  handle?: DragHandle;
  actions: RowActions;
}) {
  const timeLabel = task.hasDueTime && task.dueAt != null ? format(task.dueAt, "HH:mm") : null;
  const dueLabel = overdue && task.dueAt != null ? formatDueDateLabel(task.dueAt, task.hasDueTime) : null;

  return (
    <Animated.View
      layout={handle ? undefined : listLayoutTransition}
      exiting={handle ? undefined : listItemExit}
      className={cn("min-h-11 flex-row items-center gap-3", handle && "h-full", completed && "opacity-60")}
    >
      <Checkbox
        checked={completed}
        optimistic
        label={completed ? "Mark incomplete" : "Mark complete"}
        onPress={() => actions.toggleTaskCompleted(task, !completed)}
      />
      <Pressable className="flex-1 py-2" onPress={() => actions.openTask(task.id)}>
        <View className="flex-row items-center gap-2">
          <View className="shrink">
            <TaskTitle task={task} completed={completed} />
          </View>
          {isCalendarBackedTask(task) && <Icon name="calendar" size={12} colorClassName="accent-muted-foreground" />}
          {timeLabel && !overdue && (
            <Text
              className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-muted-foreground text-xs"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {timeLabel}
            </Text>
          )}
        </View>
        {dueLabel && <Text className="mt-0.5 text-destructive text-xs">{dueLabel}</Text>}
      </Pressable>
      {overdue && (
        <IconButton
          icon="corner-down-left"
          label="Move to today"
          onPress={() => actions.moveTaskToToday(task)}
          iconClassName="accent-muted-foreground"
          size={16}
          className="size-8"
        />
      )}
      {handle?.(
        <View
          accessibilityLabel={`Reorder ${taskLabel(task)}`}
          accessibilityHint="Hold and drag to move"
          className="h-full justify-center pr-1 pl-2"
        >
          <Icon name="menu" size={16} colorClassName="accent-muted-foreground/60" />
        </View>,
      )}
    </Animated.View>
  );
}

function HabitRow({
  habit,
  dateKey,
  value,
  dayValue,
  done,
  editable,
  overdue,
  actions,
}: {
  habit: AgendaHabit;
  dateKey: string;
  value: number;
  dayValue: number;
  done: boolean;
  editable: boolean;
  overdue: boolean;
  actions: RowActions;
}) {
  const onToggle = (nextDone: boolean) => actions.toggleHabitDone(habit, dateKey, nextDone);
  const onIncrement = () => actions.incrementHabit(habit.id, dateKey, dayValue);
  const isSimple = habit.target <= 1;
  const unit = habit.unit.trim();
  const missedLabel = overdue ? format(parseDateKey(dateKey), "MMM d") : null;

  return (
    <Animated.View
      layout={listLayoutTransition}
      className={`min-h-11 flex-row items-center gap-3 ${done ? "opacity-60" : ""}`}
    >
      {isSimple ? (
        <Checkbox
          checked={done}
          disabled={!editable}
          // Confirmed resets don't flip `done` on every press.
          optimistic={!done}
          label={done ? `Uncheck ${habit.name}` : `Complete ${habit.name}`}
          onPress={() => (done ? confirmHabitReset(habit, value, () => onToggle(false)) : onToggle(true))}
        />
      ) : (
        <HabitCheck
          checked={done}
          progress={habit.target > 0 ? value / habit.target : 0}
          disabled={!editable}
          label={done ? `Uncheck ${habit.name}` : `Add 1 to ${habit.name}`}
          onPress={() => (done ? confirmHabitReset(habit, value, () => onToggle(false)) : onIncrement())}
        />
      )}
      <View className="flex-1 py-2">
        <View className="flex-row items-center gap-2">
          <Text numberOfLines={1} className={`shrink text-base text-foreground ${done ? "line-through" : ""}`}>
            {habit.name}
          </Text>
          <Icon name="repeat" size={12} colorClassName="accent-muted-foreground" />
        </View>
        {missedLabel && <Text className="mt-0.5 text-destructive text-xs">{missedLabel}</Text>}
        {!isSimple && (
          <Text numberOfLines={1} className="text-muted-foreground text-xs">
            <Text className="font-semibold text-foreground">
              {value}/{habit.target}
            </Text>
            {unit ? ` · ${unit}` : ""}
          </Text>
        )}
      </View>
      {!isSimple && editable && !done && (
        <IconButton
          icon="plus"
          label={`Add 1 to ${habit.name}`}
          onPress={onIncrement}
          iconClassName="accent-muted-foreground"
          size={16}
          className="size-8 bg-muted active:bg-border"
        />
      )}
    </Animated.View>
  );
}
