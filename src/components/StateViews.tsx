import { AlertCircle, CheckCircle2, ChefHat, RefreshCw } from 'lucide-react';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3 py-2" role="status" aria-label="Loading family recipes">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="animate-pulse rounded-2xl border border-[#E8DDD0] bg-white p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="h-4 w-28 rounded-full bg-[#EFE5D8]" />
            <div className="h-4 w-16 rounded-full bg-[#EFE5D8]" />
          </div>
          <div className="mt-3 h-5 w-3/4 rounded-lg bg-[#E8DDD0]" />
          <div className="mt-2 h-3.5 w-full rounded-lg bg-[#F3ECE2]" />
          <div className="mt-1.5 h-3.5 w-2/3 rounded-lg bg-[#F3ECE2]" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-[#D8C7B4] bg-[#FFFDF9] px-5 py-8 text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#B8502A]/10 text-[#B8502A]">
        <ChefHat className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="font-editorial mt-3 text-lg font-bold text-[#2C221E]">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-[290px] text-sm leading-relaxed text-[#6E5D55]">
        {description}
      </p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-[#B8502A] px-5 text-sm font-bold text-white transition hover:bg-[#963E1E]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
  onDismiss,
}: {
  message: string;
  onRetry?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-[#E5B4A8] bg-[#FDF1EE] p-4 text-left text-[#7D2B1B]"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B8502A]" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Something needs attention</p>
          <p className="mt-0.5 text-xs leading-relaxed text-[#7D2B1B]/90">{message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B8502A] px-3.5 text-xs font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Try again
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-[#D8A89A] bg-white px-3.5 text-xs font-bold text-[#7D2B1B]"
              >
                Dismiss
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ToastBanner({
  toast,
  onClose,
}: {
  toast: { kind: 'success' | 'error'; text: string } | null;
  onClose: () => void;
}) {
  if (!toast) return null;
  const isErr = toast.kind === 'error';
  return (
    <div className="no-print fixed inset-x-0 top-3 z-50 mx-auto max-w-[410px] px-3">
      <div
        role={isErr ? 'alert' : 'status'}
        className={`flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-lg ${
          isErr
            ? 'border-[#E5B4A8] bg-[#FDF1EE] text-[#7D2B1B]'
            : 'border-[#B8D6C3] bg-[#EEF7F1] text-[#224A34]'
        }`}
      >
        <div className="flex items-center gap-2">
          {isErr ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B8502A]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3D6B52]" aria-hidden="true" />
          )}
          <span className="leading-snug">{toast.text}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-xs font-bold opacity-75 hover:opacity-100"
          aria-label="Close notification"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
