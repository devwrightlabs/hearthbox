import { useMemo, useState } from 'react';
import { Clock, Share2 } from 'lucide-react';
import type { HeirloomRecipe } from '../data/seedArchive';
import { DINNER_MAX_DISHES, buildDinnerPlan, dinnerPlanToText, type DinnerPlan } from '../utils/dinnerTimeline';

export function DinnerTimelinePanel({ recipes }: { recipes: HeirloomRecipe[] }) {
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [serveTime, setServeTime] = useState('18:00');
  const [plan, setPlan] = useState<DinnerPlan | null>(null);
  const [building, setBuilding] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [manualText, setManualText] = useState<string | null>(null);
  const [limitMsg, setLimitMsg] = useState<string | null>(null);

  const chosen = useMemo(
    () => selectedIds.map((id) => recipes.find((r) => r.id === id)).filter((r): r is HeirloomRecipe => Boolean(r)),
    [selectedIds, recipes]
  );

  function toggle(id: string) {
    setPlan(null);
    setShareMsg(null);
    setManualText(null);
    setLimitMsg(null);
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= DINNER_MAX_DISHES) {
        setLimitMsg('A timeline can hold up to ' + DINNER_MAX_DISHES + ' dishes. Remove one to add another.');
        return prev;
      }
      return [...prev, id];
    });
  }

  function build() {
    setShareMsg(null);
    setManualText(null);
    setBuilding(true);
    const dishes = chosen.map((r) => ({ id: r.id, title: r.title, prepMinutes: r.prepMinutes, cookMinutes: r.cookMinutes }));
    // Planning is instant; the short pause lets the button show it is working on slower phones.
    window.setTimeout(() => {
      setPlan(buildDinnerPlan(dishes, serveTime));
      setBuilding(false);
    }, 150);
  }

  async function sharePlan() {
    if (!plan || !plan.ok) return;
    const text = dinnerPlanToText(plan);
    setManualText(null);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'HearthBox dinner timeline', text });
        setShareMsg('Dinner timeline shared.');
        return;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareMsg('Dinner timeline copied.');
    } catch {
      setManualText(text);
      setShareMsg('Copy the timeline below.');
    }
  }

  return (
    <section className="rounded-3xl border border-[#E8DDD0] bg-white p-4" data-testid="dinner-panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="dinner-body"
        className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
        data-testid="dinner-toggle"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Clock className="h-5 w-5 shrink-0 text-[#B8502A]" aria-hidden="true" />
          <span className="min-w-0">
            <span className="block text-sm font-extrabold text-[#2C221E]">Dinner timeline</span>
            <span className="block text-xs text-[#6E5D55]">
              Dishes finish at different times and the first goes cold? Plan backward from when you eat.
            </span>
          </span>
        </span>
        <span className="shrink-0 text-xs font-bold text-[#B8502A]">{open ? 'Hide' : 'Open'}</span>
      </button>

      {open && (
        <div id="dinner-body" className="mt-3 space-y-3">
          {recipes.length === 0 ? (
            <p className="rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#8C7A6F]" data-testid="dinner-empty">
              Add recipes to this box first. Then pick the dishes for dinner and HearthBox will tell you when to start each one.
            </p>
          ) : (
            <>
              <label className="block text-xs font-extrabold uppercase tracking-wider text-[#B8502A]" htmlFor="dinner-serve-time">
                Time everyone sits down
              </label>
              <input
                id="dinner-serve-time"
                type="time"
                value={serveTime}
                onChange={(e) => {
                  setServeTime(e.target.value);
                  setPlan(null);
                }}
                className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-[#FFFDF9] px-3 text-sm font-semibold text-[#2C221E]"
                data-testid="dinner-serve-time"
              />

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-extrabold uppercase tracking-wider text-[#B8502A]">Dishes for this dinner</legend>
                {recipes.map((r) => {
                  const on = selectedIds.includes(r.id);
                  const mins = (Number(r.prepMinutes) || 0) + (Number(r.cookMinutes) || 0);
                  return (
                    <label
                      key={r.id}
                      className={'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 text-xs font-semibold ' + (on ? 'border-[#B8502A] bg-[#FDF3EE] text-[#2C221E]' : 'border-[#E8DDD0] bg-white text-[#6E5D55]')}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(r.id)}
                        className="h-5 w-5 shrink-0 accent-[#B8502A]"
                        data-testid={'dinner-recipe-' + r.id}
                      />
                      <span className="min-w-0 flex-1 truncate">{r.title}</span>
                      <span className="shrink-0 text-[12px] font-semibold text-[#6E5D55]">{mins > 0 ? mins + ' min' : 'no time'}</span>
                    </label>
                  );
                })}
              </fieldset>

              {limitMsg && (
                <p className="rounded-xl bg-[#FDF3EE] p-3 text-xs font-semibold text-[#8A3A22]" role="alert">{limitMsg}</p>
              )}

              {chosen.length === 0 ? (
                <p className="rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#6E5D55]" data-testid="dinner-none">
                  Pick at least one dish. Two or more works best, so you can see which one starts first.
                </p>
              ) : (
                <p className="text-xs text-[#6E5D55]">{chosen.length} {chosen.length === 1 ? 'dish' : 'dishes'} picked.</p>
              )}

              <button
                type="button"
                onClick={build}
                disabled={building || chosen.length === 0}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#B8502A] px-3 text-xs font-bold text-white disabled:opacity-60"
                data-testid="dinner-build"
              >
                {building ? 'Planning…' : 'Build dinner timeline'}
              </button>
            </>
          )}

          {plan && !plan.ok && (
            <p className="rounded-xl bg-[#FDF3EE] p-3 text-xs font-semibold text-[#8A3A22]" role="alert" data-testid="dinner-error">
              {plan.reason}
            </p>
          )}

          {plan && plan.ok && (
            <div className="space-y-2" data-testid="dinner-result">
              <p className="text-xs font-semibold text-[#3D6B52]" role="status">
                Start {plan.longestTitle} at {plan.firstStartLabel}. Everything is ready at {plan.serveLabel}.
              </p>
              <ol className="space-y-1.5">
                {plan.steps.map((step) => (
                  <li key={step.id} className="flex min-h-[44px] items-center gap-3 rounded-xl border border-[#E8DDD0] bg-[#FFFDF9] px-3 py-2">
                    <span className="w-[92px] shrink-0 text-xs font-extrabold text-[#2C221E]">{step.startLabel}</span>
                    <span className="min-w-0 flex-1 text-xs text-[#2C221E]">
                      <span className="block truncate font-bold">Start {step.title}</span>
                      <span className="block text-[#6E5D55]">{step.totalMinutes} min of prep and cooking</span>
                    </span>
                  </li>
                ))}
                <li className="flex min-h-[44px] items-center gap-3 rounded-xl bg-[#F1F7F3] px-3 py-2">
                  <span className="w-[92px] shrink-0 text-xs font-extrabold text-[#3D6B52]">{plan.serveLabel}</span>
                  <span className="min-w-0 flex-1 text-xs font-bold text-[#3D6B52]">Everything is ready. Sit down together.</span>
                </li>
              </ol>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void sharePlan()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
                  data-testid="dinner-share"
                >
                  <Share2 className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
                  Share timeline
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlan(null);
                    setShareMsg(null);
                    setManualText(null);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
                >
                  Clear timeline
                </button>
              </div>
              {shareMsg && <p className="text-xs font-semibold text-[#3D6B52]" role="status">{shareMsg}</p>}
              {manualText && (
                <textarea
                  readOnly
                  value={manualText}
                  aria-label="Dinner timeline text"
                  className="min-h-[96px] w-full rounded-xl border border-[#E8DDD0] bg-white p-2 text-xs text-[#2C221E]"
                />
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
