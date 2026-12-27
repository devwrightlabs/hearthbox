import { Award, Download, Printer, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { HearthBoxState } from '../data/seedArchive';
import { MediaBackupPanel } from '../components/MediaBackupPanel';
import { RecipePhotoCard } from '../components/RecipePhotoCard';
import { VoiceMemoryNotes } from '../components/VoiceMemoryNotes';
import { DEVICE_LOCAL_MEDIA_NOTICE } from '../utils/voiceNotes';
import { hasCookbookPack, serializeArchiveBackup } from '../utils/archiveStore';
import { formatPiOnly, PEGPAY_PRODUCTS } from '../utils/pegpay';

interface CookbookPageProps {
  state: HearthBoxState;
  onOpenCheckout: (sku: 'heirloom_cookbook_pack') => void;
  onRestoreState: (next: HearthBoxState) => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

export function CookbookPage({ state, onOpenCheckout, onRestoreState, onToast }: CookbookPageProps) {
  const activeBox = state.boxes.find((b) => b.id === state.activeBoxId) ?? state.boxes[0];
  const boxRecipes = state.recipes.filter((r) => r.boxId === activeBox.id);
  const cookbookUnlocked = hasCookbookPack(state);
  const packProduct = PEGPAY_PRODUCTS.find((p) => p.sku === 'heirloom_cookbook_pack')!;

  function handleDownloadJson() {
    const json = serializeArchiveBackup(state);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hearthbox-${activeBox.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', 'Full family archive backup downloaded (.json)');
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center justify-between gap-2">
        <div>
          <h1 className="font-editorial text-2xl font-bold text-[#2C221E]">Keepsake Cookbook</h1>
          <p className="text-xs text-[#6E5D55]">
            Print-ready editorial layout for {activeBox.name}
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B8502A] px-3.5 text-xs font-bold text-white shadow-xs"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print / PDF
        </button>
      </div>

      {/* Escape Hatch Backup + Upgrade Strip */}
      <div className="no-print flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDownloadJson}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
        >
          <Download className="h-4 w-4 text-[#3D6B52]" aria-hidden="true" />
          Backup JSON
        </button>
        {!cookbookUnlocked && (
          <button
            type="button"
            onClick={() => onOpenCheckout('heirloom_cookbook_pack')}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2C221E] px-3 text-xs font-bold text-[#F3C969]"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Unlock Pack ({formatPiOnly(packProduct.usdCents)})
          </button>
        )}
      </div>

      <p
        className="no-print rounded-2xl border border-[#E8DDD0] bg-[#FFFDF9] p-3 text-xs leading-relaxed text-[#6E5D55]"
        data-testid="backup-device-local-note"
      >
        <span className="font-bold text-[#2C221E]">Backup / Restore: </span>
        {DEVICE_LOCAL_MEDIA_NOTICE} Keep this phone, or download each photo and voice note, before switching devices.
      </p>

      <MediaBackupPanel state={state} onRestoreState={onRestoreState} onToast={onToast} />

      {/* Editorial Cover Page */}
      <section className="print-break-after rounded-[28px] border-2 border-[#D8C7B4] bg-[#FFFDF9] p-6 text-center shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#B8502A]">
          {activeBox.seasonEdition} • Family Heirloom Edition
        </p>
        <h2 className="font-editorial mt-3 text-3xl font-bold text-[#2C221E]">
          {activeBox.name}
        </h2>
        <div className="mx-auto my-4 h-0.5 w-16 bg-[#C48B28]" />
        <p className="font-editorial mx-auto max-w-[300px] text-sm italic leading-relaxed text-[#5D4C44]">
          “{activeBox.dedication}”
        </p>
        <p className="mt-5 text-xs font-semibold text-[#8C7A6F]">
          Curated by {activeBox.ownerPiUser} • {boxRecipes.length} Preserved Recipes
        </p>
        {cookbookUnlocked && (
          <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#C48B28]/15 px-3 py-1 text-xs font-bold text-[#8A5D12]">
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            Heirloom Cookbook Pack Active
          </span>
        )}
      </section>

      {/* Formatted Printable Recipe Cards */}
      {boxRecipes.length === 0 ? (
        <div className="rounded-2xl border border-[#E8DDD0] bg-white p-6 text-center">
          <p className="text-sm font-bold text-[#2C221E]">No recipes in this box yet</p>
          <Link
            to="/box"
            className="mt-3 inline-flex min-h-[44px] items-center rounded-xl bg-[#B8502A] px-4 text-xs font-bold text-white"
          >
            Add your first recipe
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {boxRecipes.map((recipe, idx) => (
            <article
              key={recipe.id}
              className="print-break-after rounded-3xl border border-[#E8DDD0] bg-white p-5 shadow-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider text-[#B8502A]">
                    Chapter {idx + 1} • {recipe.category}
                  </span>
                  <h3 className="font-editorial mt-0.5 text-xl font-bold text-[#2C221E]">
                    {recipe.title}
                  </h3>
                  <p className="text-xs font-semibold text-[#6E5D55]">
                    From {recipe.fromRelative} • {recipe.eraLabel} • Serves {recipe.servings}
                  </p>
                </div>
                {recipe.seal && (
                  <div className="shrink-0 rounded-2xl border border-[#E6CE97] bg-[#FDF8EB] px-2.5 py-1.5 text-right">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold uppercase tracking-wider text-[#8A5D12]">
                      <Award className="h-3 w-3" aria-hidden="true" />
                      Family Seal
                    </span>
                    <p className="font-mono text-xs font-bold text-[#6E5D55]">
                      {recipe.seal.sealHash}
                    </p>
                  </div>
                )}
              </div>

              <RecipePhotoCard recipeId={recipe.id} recipeTitle={recipe.title} variant="cookbook" />

              <VoiceMemoryNotes recipeId={recipe.id} recipeTitle={recipe.title} variant="cookbook" />

              {recipe.storySnippet && (
                <p className="font-editorial mt-3 rounded-2xl bg-[#FBF7F0] p-3 text-xs italic leading-relaxed text-[#5D4C44]">
                  “{recipe.storySnippet}”
                </p>
              )}

              <div className="mt-4">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
                  Ingredients
                </h4>
                <ul className="mt-1.5 space-y-1 text-xs text-[#2C221E]">
                  {recipe.ingredients.map((ing, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B8502A]" />
                      <span>{ing}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
                  Directions
                </h4>
                <ol className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-[#2C221E]">
                  {recipe.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="font-extrabold text-[#B8502A]">{i + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {recipe.memories.length > 0 && (
                <div className="mt-4 border-t border-[#EFE7DB] pt-3">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#8A5D12]">
                    Elder Memory Note
                  </p>
                  <p className="font-editorial mt-1 text-xs italic text-[#5D4C44]">
                    “{recipe.memories[0].story}” — {recipe.memories[0].author}
                  </p>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
