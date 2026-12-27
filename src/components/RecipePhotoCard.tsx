import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import {
  PHOTO_ACCEPT_ATTR,
  formatPhotoSize,
  loadRecipePhoto,
  onRecipePhotoChanged,
  removeRecipePhoto,
  saveRecipePhotoFile,
  type RecipePhotoRecord,
} from '../utils/recipePhotoCards';

interface RecipePhotoCardProps {
  recipeId: string;
  recipeTitle: string;
  /** 'detail' shows upload / replace / remove controls; 'cookbook' is display-only for print. */
  variant?: 'detail' | 'cookbook';
  onToast?: (kind: 'success' | 'error', text: string) => void;
}

export function RecipePhotoCard({ recipeId, recipeTitle, variant = 'detail', onToast }: RecipePhotoCardProps) {
  const [photo, setPhoto] = useState<RecipePhotoRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    const record = await loadRecipePhoto(recipeId);
    setPhoto(record);
    setLoaded(true);
  }, [recipeId]);

  useEffect(() => {
    void refresh();
    return onRecipePhotoChanged((changedId) => {
      if (!changedId || changedId === recipeId) void refresh();
    });
  }, [refresh, recipeId]);

  useEffect(() => {
    if (!photo) {
      setPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(photo.blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const replacing = Boolean(photo);
      const saved = await saveRecipePhotoFile(recipeId, file);
      setPhoto(saved);
      onToast?.('success', (replacing ? 'Handwritten photo card replaced' : 'Handwritten photo card saved') + ' (' + formatPhotoSize(saved.byteSize) + ')');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not save that photo.';
      setError(message);
      onToast?.('error', message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    setBusy(true);
    setError(null);
    try {
      await removeRecipePhoto(recipeId);
      setPhoto(null);
      onToast?.('success', 'Handwritten photo card removed');
    } catch {
      setError('Could not remove that photo. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (variant === 'cookbook') {
    if (!photo || !previewUrl) return null;
    return (
      <figure className="mt-4 overflow-hidden rounded-2xl border border-[#E8DDD0] bg-[#FBF7F0]">
        <img
          src={previewUrl}
          alt={'Handwritten recipe card for ' + recipeTitle}
          className="mx-auto block max-h-[420px] w-full object-contain"
        />
        <figcaption className="px-3 py-2 text-center text-xs font-semibold text-[#6E5D55]">
          Original handwritten card
        </figcaption>
      </figure>
    );
  }

  return (
    <section
      className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-4"
      aria-label={'Handwritten photo card for ' + recipeTitle}
      data-testid="recipe-photo-card"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
          <Camera className="h-4 w-4" aria-hidden="true" />
          Handwritten Photo Card
        </h3>
        {photo && (
          <span className="text-xs font-semibold text-[#8C7A6F]">{formatPhotoSize(photo.byteSize)}</span>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_ACCEPT_ATTR}
        onChange={(e) => void handleFile(e)}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="recipe-photo-input"
      />

      {photo && previewUrl ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-[#EFE7DB] bg-[#FBF7F0]">
          <img
            src={previewUrl}
            alt={'Handwritten recipe card for ' + recipeTitle}
            className="mx-auto block max-h-[320px] w-full object-contain"
            data-testid="recipe-photo-preview"
          />
        </div>
      ) : (
        loaded && (
          <p className="mt-2 text-xs leading-relaxed text-[#6E5D55]">
            Snap or upload the original handwritten card or cookbook page. It stays beside the typed
            ingredients and prints in your Keepsake Cookbook.
          </p>
        )
      )}

      {error && (
        <p role="alert" className="mt-2 text-xs font-semibold text-[#B8502A]">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#B8502A] px-3 text-xs font-bold text-white disabled:opacity-60"
        >
          {photo ? (
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
          )}
          {busy ? 'Saving photo…' : photo ? 'Replace photo' : 'Add photo card'}
        </button>
        {photo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRemove()}
            aria-label={'Remove handwritten photo card for ' + recipeTitle}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-[#FDF1EE] px-3 text-xs font-bold text-[#B8502A] disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Remove
          </button>
        )}
      </div>
    </section>
  );
}
