import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Square,
  Sun,
  Timer,
  X,
} from 'lucide-react';
import type { HeirloomRecipe } from '../data/seedArchive';
import { formatTimer, scaleIngredientLine } from '../utils/recipeTools';
import { primaryStepDuration } from '../utils/stepTimers';
import {
  isScreenWakeLockSupported,
  releaseScreenWakeLock,
  requestScreenWakeLock,
  WAKE_LOCK_ACTIVE_MESSAGE,
  WAKE_LOCK_ERROR_MESSAGE,
  WAKE_LOCK_OFF_MESSAGE,
  WAKE_LOCK_UNSUPPORTED_MESSAGE,
  type WakeLockSentinelLike,
} from '../utils/screenWakeLock';

interface CookModeModalProps {
  recipe: HeirloomRecipe | null;
  scaleFactor: number;
  onScaleChange: (factor: number) => void;
  onClose: () => void;
}

const SCALE_OPTIONS = [0.5, 1, 1.5, 2, 3];

export function CookModeModal({
  recipe,
  scaleFactor,
  onScaleChange,
  onClose,
}: CookModeModalProps) {
  const [stepIdx, setStepIdx] = useState(0);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [tab, setTab] = useState<'steps' | 'ingredients'>('steps');
  const [timerSec, setTimerSec] = useState(0);
  const [running, setRunning] = useState(false);
  const [keepAwake, setKeepAwake] = useState(true);
  const [wakeStatus, setWakeStatus] = useState<
    'pending' | 'active' | 'off' | 'unsupported' | 'error'
  >('pending');
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    if (!recipe) return;
    setStepIdx(0);
    setChecked({});
    setTab('steps');
    setTimerSec(recipe.cookMinutes * 60);
    setRunning(false);
    setKeepAwake(true);
  }, [recipe]);

  useEffect(() => {
    if (!recipe) return;
    let cancelled = false;

    const dropLock = async () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      await releaseScreenWakeLock(current);
    };

    const acquire = async () => {
      if (!keepAwake) {
        await dropLock();
        if (!cancelled) setWakeStatus('off');
        return;
      }
      if (!isScreenWakeLockSupported()) {
        if (!cancelled) setWakeStatus('unsupported');
        return;
      }
      if (document.visibilityState !== 'visible') return;
      try {
        await dropLock();
        const sentinel = await requestScreenWakeLock();
        if (cancelled || !keepAwake) {
          await releaseScreenWakeLock(sentinel);
          return;
        }
        if (!sentinel) {
          setWakeStatus('unsupported');
          return;
        }
        wakeLockRef.current = sentinel;
        sentinel.addEventListener?.('release', () => {
          if (wakeLockRef.current === sentinel) wakeLockRef.current = null;
        });
        if (!cancelled) setWakeStatus('active');
      } catch {
        if (!cancelled) setWakeStatus('error');
      }
    };

    void acquire();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      void dropLock();
    };
  }, [recipe, keepAwake]);

  useEffect(() => {
    if (!running || timerSec <= 0) {
      if (timerSec <= 0 && running) setRunning(false);
      return;
    }
    const id = window.setInterval(() => {
      setTimerSec((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, timerSec]);

  if (!recipe) return null;

  const totalSteps = Math.max(1, recipe.steps.length);
  const currentStep = recipe.steps[stepIdx] ?? 'Serve warm and enjoy together.';
  const stepDuration = primaryStepDuration(currentStep);
  const scaledServings = Math.max(1, Math.round(recipe.servings * scaleFactor));

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#231B17] text-[#FBF7F0]"
      role="dialog"
      aria-modal="true"
      aria-label={`Hands-free cook mode for ${recipe.title}`}
    >
      <div className="flex h-dvh w-full max-w-[430px] flex-col px-4 pb-5 pt-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-3">
          <div className="min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[#F3C969]">
              Hands-Free Cook Mode
            </span>
            <h2 className="font-editorial truncate text-lg font-bold text-white">
              {recipe.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit cook mode"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Step Timer bar */}
        <div className="mt-3 rounded-2xl border border-white/15 bg-white/8 p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Timer className="h-5 w-5 text-[#F3C969]" aria-hidden="true" />
              <span className="font-mono text-2xl font-extrabold tracking-tight text-white">
                {formatTimer(timerSec)}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRunning((r) => !r)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B8502A] px-3.5 text-xs font-bold text-white"
              >
                {running ? (
                  <>
                    <Pause className="h-4 w-4" aria-hidden="true" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" aria-hidden="true" />
                    Start
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRunning(false);
                  setTimerSec(recipe.cookMinutes * 60);
                }}
                aria-label="Reset timer"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-white/10 text-white"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            {[60, 300, 600].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => setTimerSec((s) => s + delta)}
                className="min-h-[44px] rounded-xl bg-white/10 text-xs font-bold text-white/90 hover:bg-white/15"
              >
                +{delta / 60} min
              </button>
            ))}
          </div>
          {stepDuration && tab === 'steps' && (
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setTimerSec(stepDuration.seconds);
              }}
              data-testid="step-timer-suggest"
              className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#F3C969]/60 bg-[#F3C969]/15 px-3 text-xs font-bold text-[#F3C969]"
            >
              <Timer className="h-4 w-4" aria-hidden="true" />
              Set timer to this step: {stepDuration.label}
            </button>
          )}
        </div>


        <div className="mt-3">
          <button
            type="button"
            onClick={() => setKeepAwake((on) => !on)}
            disabled={wakeStatus === 'unsupported'}
            aria-pressed={wakeStatus === 'unsupported' ? false : keepAwake}
            aria-label={wakeStatus === 'unsupported' ? 'Keep Screen Awake unavailable' : 'Keep Screen Awake'}
            className={
              wakeStatus === 'unsupported'
                ? 'inline-flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold text-white/70 disabled:cursor-not-allowed'
                : keepAwake
                  ? 'inline-flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#F3C969] px-4 text-sm font-bold text-[#2C221E]'
                  : 'inline-flex min-h-[44px] min-w-[44px] w-full items-center justify-center gap-2 rounded-full bg-white/10 px-4 text-sm font-bold text-white'
            }
          >
            <Sun className="h-4 w-4" aria-hidden="true" />
            Keep Screen Awake
            {wakeStatus === 'unsupported' ? (
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-semibold">Unavailable</span>
            ) : (
              <span className="text-xs font-semibold opacity-80">
                {keepAwake ? 'On' : 'Off'}
              </span>
            )}
          </button>
          <p role="status" className="mt-1.5 px-1 text-xs leading-snug text-white/80">
            {wakeStatus === 'unsupported'
              ? WAKE_LOCK_UNSUPPORTED_MESSAGE
              : wakeStatus === 'error'
                ? WAKE_LOCK_ERROR_MESSAGE
                : wakeStatus === 'off' || !keepAwake
                  ? WAKE_LOCK_OFF_MESSAGE
                  : wakeStatus === 'active'
                    ? WAKE_LOCK_ACTIVE_MESSAGE
                    : 'Keeping the screen awake while you cook.'}
          </p>
        </div>

        {/* Mode toggle: Steps vs Ingredients */}
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl bg-white/8 p-1">
          <button
            type="button"
            onClick={() => setTab('steps')}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
              tab === 'steps' ? 'bg-[#FBF7F0] text-[#2C221E]' : 'text-white/80'
            }`}
          >
            Step {stepIdx + 1} of {totalSteps}
          </button>
          <button
            type="button"
            onClick={() => setTab('ingredients')}
            className={`min-h-[44px] rounded-xl text-sm font-bold transition ${
              tab === 'ingredients' ? 'bg-[#FBF7F0] text-[#2C221E]' : 'text-white/80'
            }`}
          >
            Ingredients ({scaledServings} srv)
          </button>
        </div>

        {/* Active body */}
        <div className="mt-3 flex-1 overflow-y-auto rounded-3xl border border-white/12 bg-white/6 p-5">
          {tab === 'steps' ? (
            <div className="flex h-full flex-col justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#F3C969]">
                  Step {stepIdx + 1} of {totalSteps}
                </p>
                <p className="font-editorial mt-3 text-2xl leading-snug text-white">
                  {currentStep}
                </p>
              </div>
              <p className="mt-6 text-xs text-white/60">
                From {recipe.fromRelative} • {recipe.eraLabel}
              </p>
            </div>
          ) : (
            <div>
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                {SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onScaleChange(opt)}
                    className={`min-h-[44px] min-w-[48px] rounded-xl px-2.5 text-xs font-extrabold ${
                      scaleFactor === opt
                        ? 'bg-[#F3C969] text-[#231B17]'
                        : 'bg-white/10 text-white'
                    }`}
                  >
                    {opt}×
                  </button>
                ))}
              </div>
              <ul className="space-y-2">
                {recipe.ingredients.map((item, idx) => {
                  const done = Boolean(checked[idx]);
                  return (
                    <li key={idx}>
                      <button
                        type="button"
                        onClick={() => setChecked((c) => ({ ...c, [idx]: !c[idx] }))}
                        className={`flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-base transition ${
                          done ? 'bg-white/5 text-white/45 line-through' : 'bg-white/10 text-white'
                        }`}
                      >
                        {done ? (
                          <CheckSquare className="h-5 w-5 shrink-0 text-[#86EFAC]" aria-hidden="true" />
                        ) : (
                          <Square className="h-5 w-5 shrink-0 text-white/60" aria-hidden="true" />
                        )}
                        <span>{scaleIngredientLine(item, scaleFactor)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Bottom step navigation */}
        {tab === 'steps' && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-2xl bg-white/12 text-sm font-bold text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              Previous
            </button>
            <button
              type="button"
              disabled={stepIdx >= totalSteps - 1}
              onClick={() => setStepIdx((i) => Math.min(totalSteps - 1, i + 1))}
              className="inline-flex min-h-[52px] items-center justify-center gap-1.5 rounded-2xl bg-[#B8502A] text-sm font-bold text-white disabled:opacity-35"
            >
              Next Step
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
