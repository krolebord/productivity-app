import { describe, expect, it } from "vitest";
import type { AgendaHabit, AgendaTask } from "../agenda";
import { GOOGLE_CALENDAR_PROVIDER_TYPE } from "../google-calendar/types";
import { planReminders } from "./reminders";

const at = (day: number, hour: number) => new Date(2026, 0, day, hour).getTime();
const now = at(26, 7);
const all = { tasks: true, morning: true, habits: true };

function task(id: string, dueAt: number | null, fields: Partial<AgendaTask> = {}): AgendaTask {
  return {
    id,
    title: id,
    content: "",
    dueAt,
    hasDueTime: true,
    completedAt: null,
    order: 0,
    providerType: null,
    ...fields,
  };
}

function habit(scheduleType: AgendaHabit["scheduleType"], fields: Partial<AgendaHabit> = {}): AgendaHabit {
  return {
    id: scheduleType,
    name: scheduleType,
    scheduleType,
    createdAt: at(1, 0),
    archivedAt: null,
    scheduleInterval: 3,
    scheduleWeekdays: [1, 5],
    scheduleMonthDays: [31],
    target: 1,
    unit: "",
    order: 0,
    timeOfDay: null,
    ...fields,
  };
}

describe("local reminders", () => {
  it("keeps all-day tasks together, groups simultaneous times and only offers actions for single timed tasks", () => {
    const tasks = [
      task("inbox", null),
      task("late", at(26, 6)),
      task("done", at(26, 12), { completedAt: now }),
      task("meeting", at(26, 11), { providerType: GOOGLE_CALENDAR_PROVIDER_TYPE }),
      task("pay", at(26, 0), { hasDueTime: false }),
      task("call", at(26, 0), { hasDueTime: false }),
      task("one", at(26, 9)),
      task("two", at(26, 9)),
      task("three", at(26, 10)),
    ];
    expect(planReminders({ tasks }, now, all)).toMatchObject([
      { at: at(26, 8), body: "pay · call", task: undefined },
      { at: at(26, 9), body: "one · two", task: undefined },
      { at: at(26, 10), task: { id: "three", dueAt: at(26, 10) } },
    ]);
    expect(planReminders({ tasks }, at(26, 10), all)).toEqual([]);
    expect(planReminders({ tasks }, now, { ...all, morning: false, tasks: false })).toEqual([]);
  });

  it("retains a snooze across refreshes and drops it on completion, removal or rescheduling", () => {
    const dueAt = at(25, 23);
    const snooze = { id: "t", dueAt, at: now + 900_000 };
    const plan = (tasks: AgendaTask[]) => planReminders({ tasks }, now, all, [snooze]);
    expect(plan([task("t", dueAt)])).toMatchObject([{ at: snooze.at, snoozes: [snooze] }]);
    expect(plan([task("t", dueAt, { completedAt: now })])).toEqual([]);
    expect(plan([])).toEqual([]);
    expect(plan([task("t", at(27, 8))])).toMatchObject([{ at: at(27, 8), snoozes: [] }]);
  });

  it("only reminds on scheduled evenings, Sunday and month end, counting the whole period", () => {
    const habits = [
      habit("daily"),
      habit("weekdays"),
      habit("weekly", { target: 3 }),
      habit("monthly"),
      habit("monthDays"),
    ];
    const entriesByHabit = new Map([
      ["daily", new Map([["2026-01-26", 1]])],
      ["weekly", new Map([["2026-01-26", 2]])],
      ["monthly", new Map([["2026-01-01", 1]])],
    ]);
    const plan = () => planReminders({ tasks: [], habits, entriesByHabit }, now, all);
    expect(
      plan()
        .slice(0, 7)
        .map(({ at, body }) => [at, body]),
    ).toEqual([
      [at(26, 20), "weekdays"],
      [at(27, 20), "daily"],
      [at(28, 20), "daily"],
      [at(29, 20), "daily"],
      [at(30, 20), "daily · weekdays"],
      [at(31, 20), "daily · monthDays"],
      [at(32, 20), "daily · weekly"],
    ]);
    entriesByHabit.get("weekly")?.set("2026-01-30", 1);
    entriesByHabit.delete("monthly");
    expect(plan()[5].body).toBe("daily · monthly · monthDays");
    expect(plan()[6].body).toBe("daily");
  });

  it("merges period ends and handles short months, archives and missed intervals without nagging", () => {
    const habits = [habit("everyNDays"), habit("monthDays"), habit("monthly"), habit("daily", { archivedAt: now })];
    const entriesByHabit = new Map([["everyNDays", new Map([["2026-01-26", 1]])]]);
    const inputs = { tasks: [], habits, entriesByHabit };
    expect(planReminders(inputs, now, all)).toMatchObject([
      { at: at(29, 20), body: "everyNDays" },
      { at: at(31, 20), body: "monthDays · monthly" },
    ]);
    expect(planReminders(inputs, at(32, 1), all)[0]).toMatchObject({ at: at(59, 20), body: "monthDays · monthly" });
    expect(planReminders(inputs, now, { ...all, habits: false })).toEqual([]);
  });

  it("keeps the earliest notifications when the queue is full", () => {
    const tasks = Array.from({ length: 80 }, (_, index) => task(String(index), now + (80 - index) * 60_000));
    const plan = planReminders({ tasks }, now, all);
    expect(plan).toHaveLength(60);
    expect(plan.at(-1)?.at).toBe(now + 60 * 60_000);
  });
});
