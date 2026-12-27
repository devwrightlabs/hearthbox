import { useRef, useState } from 'react';
import { Archive, Upload } from 'lucide-react';
import type { HearthBoxState } from '../data/seedArchive';
import {
  zipRestoreLimitBytes,
  blobByteSource,
  ZipReadCancelled,
  createMediaZipBackup,
  describeRestoreSummary,
  restoreMediaZipBackupFromSource,
} from '../utils/mediaBackup';
import { notifyVoiceNotesChanged } from '../utils/voiceNotes';

interface MediaBackupPanelProps {
  state: HearthBoxState;
  onRestoreState: (next: HearthBoxState) => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

type Status = { kind: 'idle' | 'working' | 'success' | 'error'; text: string };

function formatMb(bytes: number): string {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export function MediaBackupPanel({ state, onRestoreState, onToast }: MediaBackupPanelProps) {
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });
  // The picked file is kept as-is. The ZIP directory and each entry are read from it on demand,
  // so a large backup is never held in memory as one buffer.
  const [pending, setPending] = useState<{ name: string; file: File } | null>(null);
  const [checking, setChecking] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const checkRef = useRef<AbortController | null>(null);
  const busy = status.kind === 'working';

  async function handleZipBackup() {
    setStatus({ kind: 'working', text: 'Packing recipes, photos, and voice notes…' });
    const result = await createMediaZipBackup(state);
    if (!result.ok) {
      setStatus({ kind: 'error', text: result.reason });
      onToast('error', result.reason);
      return;
    }
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hearthbox-backup-' + new Date().toISOString().slice(0, 10) + '.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    const text =
      'ZIP backup downloaded (' + formatMb(result.bytes) + '): ' + result.photoCount +
      (result.photoCount === 1 ? ' photo, ' : ' photos, ') + result.voiceCount +
      (result.voiceCount === 1 ? ' voice note.' : ' voice notes.');
    setStatus({ kind: 'success', text });
    onToast('success', 'ZIP backup with photos and voice notes downloaded');
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setPending(null);
    const limit = zipRestoreLimitBytes();
    if (file.size > limit) {
      setStatus({ kind: 'error', text: 'That backup is over ' + Math.round(limit / (1024 * 1024)) + ' MB, too large to restore on this device.' });
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    const controller = new AbortController();
    checkRef.current = controller;
    setChecking(true);
    setStatus({ kind: 'working', text: 'Checking the backup…' });
    try {
      const { scanMediaZipBackupFromSource } = await import('../utils/mediaBackup');
      const parsed = await scanMediaZipBackupFromSource(blobByteSource(file), limit, controller.signal);
      if (controller.signal.aborted) throw new ZipReadCancelled();
      if (!parsed.ok) {
        setStatus({ kind: 'error', text: parsed.reason });
        return;
      }
      setPending({ name: file.name, file });
      setStatus({
        kind: 'idle',
        text:
          'Ready to restore ' + parsed.backup.photos.length + (parsed.backup.photos.length === 1 ? ' photo and ' : ' photos and ') +
          parsed.backup.voiceNotes.length + (parsed.backup.voiceNotes.length === 1 ? ' voice note' : ' voice notes') +
          ' from ' + file.name + '. Nothing already on this phone will be deleted or replaced.',
      });
    } catch (err) {
      if (controller.signal.aborted || err instanceof ZipReadCancelled) {
        setStatus({ kind: 'idle', text: 'Check cancelled. Nothing was changed. Choose a ZIP backup when you are ready.' });
      } else {
        setStatus({ kind: 'error', text: 'Could not read that file. Choose the HearthBox ZIP backup again.' });
      }
    } finally {
      if (checkRef.current === controller) checkRef.current = null;
      setChecking(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function cancelCheck() {
    checkRef.current?.abort();
  }

  async function confirmRestore() {
    if (!pending) return;
    setStatus({ kind: 'working', text: 'Restoring…' });
    let result;
    try {
      result = await restoreMediaZipBackupFromSource(blobByteSource(pending.file), state);
    } catch {
      setPending(null);
      const reason = 'Could not read that file. Choose the HearthBox ZIP backup again.';
      setStatus({ kind: 'error', text: reason });
      onToast('error', reason);
      return;
    }
    setPending(null);
    if (!result.ok) {
      setStatus({ kind: 'error', text: result.reason });
      onToast('error', result.reason);
      return;
    }
    onRestoreState(result.state);
    for (const recipe of result.state.recipes) notifyVoiceNotesChanged(recipe.id);
    if (typeof window !== 'undefined') {
      for (const recipe of result.state.recipes) {
        window.dispatchEvent(new CustomEvent('hearthbox:recipe-photo-changed', { detail: { recipeId: recipe.id } }));
      }
    }
    const text = describeRestoreSummary(result.summary);
    setStatus({ kind: 'success', text });
    onToast('success', text);
  }

  return (
    <section
      className="no-print rounded-2xl border border-[#E8DDD0] bg-[#FFFDF9] p-4"
      aria-labelledby="media-backup-title"
      data-testid="media-backup-panel"
    >
      <h2 id="media-backup-title" className="text-sm font-extrabold text-[#2C221E]">
        Switching phones? Take photos and voice notes with you
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]">
        Handwritten photos and elder voice notes live only on this phone. Download one ZIP backup that includes them,
        then restore it on the new phone. Restoring only adds what is missing.
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[#6E5D55]" data-testid="media-backup-privacy">
        The ZIP includes your guest-link tokens, so anyone you give the file to could open those family links. Keep it private.
        Gift voucher codes are left out of the ZIP.
      </p>
      <div className="mt-3 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => void handleZipBackup()}
          disabled={busy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#3D6B52] px-3 text-xs font-bold text-white disabled:opacity-60"
          data-testid="zip-backup-button"
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          {busy && status.text.startsWith('Packing') ? 'Preparing ZIP…' : 'Download ZIP backup (photos + voice)'}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          hidden
          tabIndex={-1}
          aria-hidden="true"
          disabled={busy}
          onChange={(e) => void handleFile(e.target.files?.[0])}
          data-testid="zip-restore-input"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E] disabled:opacity-60"
          data-testid="zip-restore-button"
        >
          <Upload className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
          Choose ZIP backup to restore
        </button>
        {checking && (
          <button
            type="button"
            onClick={cancelCheck}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
            data-testid="zip-check-cancel"
          >
            Cancel check
          </button>
        )}
      </div>
      {pending && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void confirmRestore()}
            disabled={busy}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#B8502A] px-3 text-xs font-bold text-white disabled:opacity-60"
            data-testid="zip-restore-confirm"
          >
            Restore this backup
          </button>
          <button
            type="button"
            onClick={() => {
              setPending(null);
              setStatus({ kind: 'idle', text: 'Restore cancelled. Nothing was changed.' });
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
          >
            Cancel
          </button>
        </div>
      )}
      <p
        className="mt-2 min-h-[16px] text-xs font-semibold"
        role={status.kind === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        data-testid="media-backup-status"
      >
        {status.text && (
          <span className={status.kind === 'error' ? 'text-[#8A3A22]' : status.kind === 'success' ? 'text-[#3D6B52]' : 'text-[#6E5D55]'}>
            {status.text}
          </span>
        )}
      </p>
    </section>
  );
}
