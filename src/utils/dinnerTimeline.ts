/**
 * Dinner timeline: work backward from the time everyone sits down, so every dish
 * is ready together instead of the first one going cold.
 */

export interface DinnerDish {
  id: string;
  title: string;
  prepMinutes: number;
  cookMinutes: number;
}

export interface DinnerStep {
  id: string;
  title: string;
  /** Minutes after midnight on the serving day. Negative means the day before. */
  startMinute: number;
  readyMinute: number;
  totalMinutes: number;
  startLabel: string;
  readyLabel: string;
  dayBefore: boolean;
}

export type DinnerPlan =
  | { ok: true; serveMinute: number; serveLabel: string; steps: DinnerStep[]; firstStartLabel: string; longestTitle: string }
  | { ok: false; reason: string };

export const DINNER_MAX_DISHES = 8;
export const DINNER_MAX_DISH_MINUTES = 24 * 60;

/** Parse an <input type="time"> value ("18:30") into minutes after midnight. */
export function parseServeTime(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function formatClock(minute: number): string {
  const dayShift = minute < 0 ? ' (day before)' : minute >= 24 * 60 ? ' (next day)' : '';
  const wrapped = ((minute % (24 * 60)) + 24 * 60) % (24 * 60);
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const suffix = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return h12 + ':' + String(m).padStart(2, '0') + ' ' + suffix + dayShift;
}

function cleanMinutes(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

export function buildDinnerPlan(dishes: DinnerDish[], serveTime: string): DinnerPlan {
  const serveMinute = parseServeTime(serveTime);
  if (serveMinute === null) return { ok: false, reason: 'Choose the time you want to eat, like 6:00 PM.' };
  if (dishes.length === 0) return { ok: false, reason: 'Pick the dishes you are cooking, then build the timeline.' };
  if (dishes.length > DINNER_MAX_DISHES) {
    return { ok: false, reason: 'A timeline can hold up to ' + DINNER_MAX_DISHES + ' dishes. Remove one to add another.' };
  }
  const steps: DinnerStep[] = [];
  for (const dish of dishes) {
    const prep = cleanMinutes(dish.prepMinutes);
    const cook = cleanMinutes(dish.cookMinutes);
    if (prep === null || cook === null) {
      return { ok: false, reason: '“' + dish.title + '” has a prep or cook time that is not a number of minutes. Fix it on the recipe first.' };
    }
    const total = prep + cook;
    if (total === 0) {
      return { ok: false, reason: '“' + dish.title + '” has no prep or cook time yet. Add its times on the recipe so it can be placed on the timeline.' };
    }
    if (total > DINNER_MAX_DISH_MINUTES) {
      return { ok: false, reason: '“' + dish.title + '” takes more than 24 hours. Start it the day before and plan the last day here.' };
    }
    const startMinute = serveMinute - total;
    steps.push({
      id: dish.id,
      title: dish.title,
      startMinute,
      readyMinute: serveMinute,
      totalMinutes: total,
      startLabel: formatClock(startMinute),
      readyLabel: formatClock(serveMinute),
      dayBefore: startMinute < 0,
    });
  }
  steps.sort((a, b) => a.startMinute - b.startMinute || a.title.localeCompare(b.title));
  const longest = steps[0];
  return {
    ok: true,
    serveMinute,
    serveLabel: formatClock(serveMinute),
    steps,
    firstStartLabel: longest.startLabel,
    longestTitle: longest.title,
  };
}

export function dinnerPlanToText(plan: Extract<DinnerPlan, { ok: true }>): string {
  const lines = ['HearthBox dinner timeline — eat at ' + plan.serveLabel];
  for (const step of plan.steps) {
    lines.push(step.startLabel + ' — start ' + step.title + ' (' + step.totalMinutes + ' min)');
  }
  lines.push(plan.serveLabel + ' — everything is ready, sit down together');
  return lines.join('\n');
}
