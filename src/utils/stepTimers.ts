/**
 * Step timers: read cooking times written in a recipe step ("about 4 minutes",
 * "2 hours 15 minutes", "45 seconds", "22–25 minutes") so Cook Mode can set the
 * timer to exactly what the step says. For ranges, the lower bound is used so
 * the cook checks early.
 */

export interface StepDuration {
  seconds: number;
  label: string;
}

const UNIT_SECONDS: Record<string, number> = {
  second: 1, seconds: 1, sec: 1, secs: 1,
  minute: 60, minutes: 60, min: 60, mins: 60,
  hour: 3600, hours: 3600, hr: 3600, hrs: 3600,
};

const DURATION_RE =
  /(\d+(?:\.\d+)?)(?:\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?))?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b(?:\s*(?:and\s*)?(\d+(?:\.\d+)?)\s*(minutes?|mins?|seconds?|secs?)\b)?/gi;

export function extractStepDurations(step: string): StepDuration[] {
  const text = step || '';
  const out: StepDuration[] = [];
  for (const m of text.matchAll(DURATION_RE)) {
    const value = Number(m[1]);
    const unit = UNIT_SECONDS[m[3].toLowerCase()];
    if (!Number.isFinite(value) || !unit) continue;
    let seconds = value * unit;
    let label = m[1] + (m[2] ? '–' + m[2] : '') + ' ' + m[3].toLowerCase();
    if (m[4] && m[5]) {
      seconds += Number(m[4]) * UNIT_SECONDS[m[5].toLowerCase()];
      label += ' ' + m[4] + ' ' + m[5].toLowerCase();
    }
    seconds = Math.round(seconds);
    if (seconds <= 0 || seconds > 24 * 3600) continue;
    out.push({ seconds, label });
  }
  return out;
}

/** The main timer for a step: the longest duration mentioned, or null. */
export function primaryStepDuration(step: string): StepDuration | null {
  const all = extractStepDurations(step);
  if (all.length === 0) return null;
  return all.reduce((best, d) => (d.seconds > best.seconds ? d : best), all[0]);
}
