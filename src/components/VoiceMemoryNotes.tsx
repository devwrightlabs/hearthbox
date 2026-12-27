import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Mic, Square, Trash2, Volume2 } from 'lucide-react';
import { ELDER_MEMORY_PROMPTS } from '../data/seedArchive';
import {
  VOICE_MAX_SECONDS,
  deleteVoiceNote,
  describeRecordingError,
  detectRecorderSupport,
  formatVoiceDuration,
  getVoiceStore,
  onVoiceNotesChanged,
  pickRecorderMimeType,
  saveVoiceNote,
  voiceFileExtension,
  type VoiceNoteRecord,
} from '../utils/voiceNotes';

interface VoiceMemoryNotesProps {
  recipeId: string;
  recipeTitle: string;
  /** cookbook: playback + download only (printable transcript placeholder). */
  variant?: 'recipe' | 'cookbook';
}

type RecState = 'idle' | 'requesting' | 'recording' | 'saving';

export function VoiceMemoryNotes({ recipeId, recipeTitle, variant = 'recipe' }: VoiceMemoryNotesProps) {
  const [notes, setNotes] = useState<VoiceNoteRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recState, setRecState] = useState<RecState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [prompt, setPrompt] = useState(ELDER_MEMORY_PROMPTS[0] ?? 'A memory from the family kitchen');
  const [author, setAuthor] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const support = detectRecorderSupport();

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const tickRef = useRef<number | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const metaRef = useRef({ prompt, author });
  metaRef.current = { prompt, author };

  const reload = useCallback(async () => {
    try {
      const list = await getVoiceStore().list(recipeId);
      setNotes(list);
      setLoadError(null);
    } catch {
      setNotes([]);
      setLoadError('Voice notes could not be loaded from this device.');
    }
  }, [recipeId]);

  useEffect(() => {
    void reload();
    return onVoiceNotesChanged((id) => {
      if (id === recipeId) void reload();
    });
  }, [recipeId, reload]);

  const cleanupStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (tickRef.current) window.clearInterval(tickRef.current);
    if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
    tickRef.current = null;
    stopTimerRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {
        // ignore
      }
      cleanupStream();
    };
  }, []);

  async function startRecording() {
    if (!support.ok) {
      setMessage({ kind: 'error', text: support.reason });
      return;
    }
    setMessage(null);
    setRecState('requesting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      if (!mountedRef.current) return;
      setRecState('idle');
      setMessage({ kind: 'error', text: describeRecordingError(err) });
      return;
    }
    if (!mountedRef.current) {
      // Permission was granted after this screen closed: release the microphone right away.
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    streamRef.current = stream;
    try {
      const mimeType = pickRecorderMimeType((t) => MediaRecorder.isTypeSupported(t));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onerror = () => {
        cleanupStream();
        setRecState('idle');
        setMessage({ kind: 'error', text: 'Recording stopped unexpectedly. Please try again.' });
      };
      recorder.onstop = () => {
        const durationMs = Date.now() - startedAtRef.current;
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type });
        cleanupStream();
        setRecState('saving');
        void saveVoiceNote({
          recipeId,
          prompt: metaRef.current.prompt,
          author: metaRef.current.author,
          blob,
          durationMs: Math.min(durationMs, VOICE_MAX_SECONDS * 1000 + 1000),
        }).then((res) => {
          if (!mountedRef.current) return;
          setRecState('idle');
          setElapsed(0);
          if (res.ok) {
            setMessage({
              kind: 'success',
              text: durationMs >= VOICE_MAX_SECONDS * 1000 - 500
                ? 'Saved the first 60 seconds as a voice memory on this device.'
                : 'Voice memory saved on this device.',
            });
          } else {
            setMessage({ kind: 'error', text: res.reason });
          }
        }).catch(() => {
          if (!mountedRef.current) return;
          setRecState('idle');
          setElapsed(0);
          setMessage({ kind: 'error', text: 'Could not save the voice note on this device. Try again, or type the memory instead.' });
        });
      };
      startedAtRef.current = Date.now();
      recorder.start(250);
      setElapsed(0);
      setRecState('recording');
      tickRef.current = window.setInterval(() => {
        setElapsed(Math.min(VOICE_MAX_SECONDS, Math.floor((Date.now() - startedAtRef.current) / 1000)));
      }, 250);
      stopTimerRef.current = window.setTimeout(() => {
        if (recorder.state !== 'inactive') recorder.stop();
      }, VOICE_MAX_SECONDS * 1000);
    } catch (err) {
      cleanupStream();
      setRecState('idle');
      setMessage({ kind: 'error', text: describeRecordingError(err) });
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  async function handleDelete(note: VoiceNoteRecord) {
    try {
      await deleteVoiceNote(note);
      setConfirmDelete(null);
      setMessage({ kind: 'success', text: 'Voice memory deleted from this device.' });
    } catch {
      setMessage({ kind: 'error', text: 'Could not delete that voice note. Try again.' });
    }
  }

  const recording = recState === 'recording';

  return (
    <div
      className={(variant === 'cookbook' ? 'mt-3 ' : 'mt-3 ') + 'rounded-2xl border border-[#E8DDD0] bg-[#FFFDF9] p-4'}
      data-testid={'voice-notes-' + variant}
    >
      <div className="flex items-center gap-1.5">
        <Volume2 className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#B8502A]">Elder Voice Memories</h3>
      </div>
      <p className="mt-1 text-xs text-[#6E5D55]">
        {variant === 'cookbook'
          ? 'Voice memories recorded on this device. Printed copies show a transcript placeholder.'
          : 'Let an elder tell the story in their own voice — up to 60 seconds, saved only on this phone.'}
      </p>

      {notes === null ? (
        <p className="mt-2 text-xs text-[#8C7A6F]" role="status">Loading voice memories…</p>
      ) : loadError ? (
        <div className="mt-2 rounded-xl border border-[#F1C9BE] bg-[#FFF4F0] p-3 text-xs text-[#8A3A22]" role="alert">
          {loadError}{' '}
          <button type="button" onClick={() => void reload()} className="min-h-[44px] px-2 font-bold underline">
            Retry
          </button>
        </div>
      ) : notes.length === 0 ? (
        <p className="mt-2 rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#8C7A6F]" data-testid="voice-empty">
          No voice memories yet for {recipeTitle}.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-xl border border-[#EFE5D8] bg-white p-3" data-testid="voice-note">
              <p className="text-xs font-bold text-[#8C7A6F]">{note.prompt}</p>
              <p className="mt-0.5 text-xs text-[#3D6B52]">
                — {note.author} · {formatVoiceDuration(note.durationMs)}
              </p>
              {variant === 'cookbook' && (
                <p className="font-editorial mt-1 text-xs italic text-[#5D4C44]">
                  [Voice memory: “{note.prompt}” — told by {note.author}. Play the recording in HearthBox on this device.]
                </p>
              )}
              <VoicePlayer note={note} />
              {variant === 'recipe' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {confirmDelete === note.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDelete(note)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#8A3A22] px-3 text-xs font-bold text-white"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                        Delete voice note
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
                      >
                        Keep
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(note.id)}
                      aria-label={'Delete voice memory by ' + note.author}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#8A3A22]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Delete
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {variant === 'recipe' && (
        <div className="mt-3 space-y-2">
          {!support.ok ? (
            <p className="rounded-xl border border-[#F1DDB8] bg-[#FFF8EA] p-3 text-xs text-[#7A5410]" role="note" data-testid="voice-unsupported">
              {support.reason}
            </p>
          ) : (
            <>
              <label htmlFor={'voice-prompt-' + recipeId} className="sr-only">Voice memory prompt</label>
              <select
                id={'voice-prompt-' + recipeId}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={recording}
                className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-semibold text-[#2C221E]"
              >
                {ELDER_MEMORY_PROMPTS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <label htmlFor={'voice-author-' + recipeId} className="sr-only">Storyteller name</label>
              <input
                id={'voice-author-' + recipeId}
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                disabled={recording}
                placeholder="Storyteller (e.g., Grandma Ruth)"
                className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs"
              />
              {recording ? (
                <button
                  type="button"
                  onClick={stopRecording}
                  data-testid="voice-stop"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#2C221E] text-xs font-extrabold text-white"
                >
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  Stop · {formatVoiceDuration(elapsed * 1000)} / 1:00
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  disabled={recState !== 'idle'}
                  data-testid="voice-record"
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#B8502A] text-xs font-extrabold text-white disabled:opacity-60"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  {recState === 'requesting' ? 'Waiting for microphone…' : recState === 'saving' ? 'Saving…' : 'Record voice memory (max 60s)'}
                </button>
              )}
              {recording && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1E6D8]" aria-hidden="true">
                  <div className="h-full bg-[#B8502A] transition-[width]" style={{ width: (elapsed / VOICE_MAX_SECONDS) * 100 + '%' }} />
                </div>
              )}
            </>
          )}
        </div>
      )}

      <p className="mt-2 min-h-[16px] text-xs font-semibold" role="status" aria-live="polite" data-testid="voice-message">
        {message && <span className={message.kind === 'error' ? 'text-[#8A3A22]' : 'text-[#3D6B52]'}>{message.text}</span>}
      </p>
    </div>
  );
}

function VoicePlayer({ note }: { note: VoiceNoteRecord }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(note.blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [note.blob]);
  if (!url) return null;
  return (
    <div className="mt-2 space-y-2">
      <audio controls preload="metadata" src={url} className="h-11 w-full" aria-label={'Play voice memory by ' + note.author} data-testid="voice-audio" />
      <a
        href={url}
        download={'voice-memory-' + note.author.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.' + voiceFileExtension(note.mimeType)}
        className="no-print inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
      >
        <Download className="h-4 w-4 text-[#3D6B52]" aria-hidden="true" />
        Download audio
      </a>
    </div>
  );
}
