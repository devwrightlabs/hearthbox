import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Award,
  ChefHat,
  Clock,
  Copy,
  Link2,
  MessageCircleHeart,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { CookModeModal } from '../components/CookModeModal';
import { RecipePhotoCard } from '../components/RecipePhotoCard';
import { VoiceMemoryNotes } from '../components/VoiceMemoryNotes';
import { GroceryListPanel } from '../components/GroceryListPanel';
import { DinnerTimelinePanel } from '../components/DinnerTimelinePanel';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../components/StateViews';
import {
  ELDER_MEMORY_PROMPTS,
  type HearthBoxState,
  type HeirloomRecipe,
} from '../data/seedArchive';
import { hasArchivePass } from '../utils/archiveStore';
import { formatPiOnly, PEGPAY_PRODUCTS } from '../utils/pegpay';
import {
  generateGuestLinkToken,
  parseRescuedTextRecipe,
  scaleIngredientLine,
} from '../utils/recipeTools';

interface FamilyBoxPageProps {
  state: HearthBoxState;
  currentPiUsername: string;
  onSelectBox: (boxId: string) => void;
  onCreateBox: (name: string, dedication: string) => void;
  onAddRecipe: (
    recipe: Omit<HeirloomRecipe, 'id' | 'updatedAt' | 'variations' | 'memories'>
  ) => void;
  onAddVariation: (recipeId: string, author: string, note: string) => void;
  onAddMemory: (recipeId: string, prompt: string, author: string, story: string) => void;
  onRequestSeal: (recipe: HeirloomRecipe) => void;
  onAddGuestLink: (boxId: string, scope: 'view' | 'contribute', label: string, token: string) => void;
  onRevokeGuestLink: (linkId: string) => void;
  onOpenUpgrade: () => void;
  onToast: (kind: 'success' | 'error', text: string) => void;
}

const CATEGORIES = [
  'All',
  'Sunday Table',
  'Holiday Classic',
  'Weeknight Rescue',
  'Sweet Keepsake',
] as const;

const SCALE_STEPS = [0.5, 1, 1.5, 2, 3];

export function FamilyBoxPage({
  state,
  currentPiUsername,
  onSelectBox,
  onCreateBox,
  onAddRecipe,
  onAddVariation,
  onAddMemory,
  onRequestSeal,
  onAddGuestLink,
  onRevokeGuestLink,
  onOpenUpgrade,
  onToast,
}: FamilyBoxPageProps) {
  const activeBox = state.boxes.find((b) => b.id === state.activeBoxId) ?? state.boxes[0];
  const archiveUnlocked = hasArchivePass(state);
  const sealProduct = PEGPAY_PRODUCTS.find((p) => p.sku === 'family_seal_stamp')!;

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [loadingSwitch, setLoadingSwitch] = useState(false);

  // Recipe detail + cook mode
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [scaleFactor, setScaleFactor] = useState(1);
  const [cookModeOpen, setCookModeOpen] = useState(false);

  // Modals / Drawers
  const [showAddRecipe, setShowAddRecipe] = useState(false);
  const [showGuestLinks, setShowGuestLinks] = useState(false);
  const [showNewBox, setShowNewBox] = useState(false);

  // Add Recipe form (with Smart Text Rescue!)
  const [rawRescueText, setRawRescueText] = useState('');
  const [title, setTitle] = useState('');
  const [fromRelative, setFromRelative] = useState('');
  const [recipeCategory, setRecipeCategory] =
    useState<HeirloomRecipe['category']>('Sunday Table');
  const [servings, setServings] = useState(6);
  const [cookMinutes, setCookMinutes] = useState(35);
  const [ingredientsText, setIngredientsText] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [storySnippet, setStorySnippet] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Variation & Elder Memory Prompt inputs
  const [varAuthor, setVarAuthor] = useState('');
  const [varNote, setVarNote] = useState('');
  const [selectedPrompt, setSelectedPrompt] = useState(ELDER_MEMORY_PROMPTS[0]);
  const [memAuthor, setMemAuthor] = useState('');
  const [memStory, setMemStory] = useState('');

  // Guest link QR state
  const [guestLabel, setGuestLabel] = useState('Family Group Chat');
  const [guestScope, setGuestScope] = useState<'view' | 'contribute'>('view');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // New box state
  const [newBoxName, setNewBoxName] = useState('');
  const [newBoxDedication, setNewBoxDedication] = useState('');

  const boxRecipes = useMemo(
    () => state.recipes.filter((r) => r.boxId === activeBox.id),
    [state.recipes, activeBox.id]
  );

  const filteredRecipes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return boxRecipes.filter((r) => {
      if (category !== 'All' && r.category !== category) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.fromRelative.toLowerCase().includes(q) ||
        r.ingredients.some((i) => i.toLowerCase().includes(q))
      );
    });
  }, [boxRecipes, category, query]);

  const selectedRecipe = useMemo(
    () => state.recipes.find((r) => r.id === selectedRecipeId) ?? null,
    [state.recipes, selectedRecipeId]
  );

  const activeGuestLinks = useMemo(
    () => state.guestLinks.filter((g) => g.boxId === activeBox.id && g.active),
    [state.guestLinks, activeBox.id]
  );

  useEffect(() => {
    if (!showGuestLinks || activeGuestLinks.length === 0) return;
    const latest = activeGuestLinks[0];
    const url = `${window.location.origin}/box?guest=${latest.token}`;
    QRCode.toDataURL(url, { width: 180, margin: 1, color: { dark: '#2C221E', light: '#FFFFFF' } })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [showGuestLinks, activeGuestLinks]);

  function handleSwitchBox(boxId: string) {
    if (boxId === activeBox.id) return;
    setLoadingSwitch(true);
    setSelectedRecipeId(null);
    onSelectBox(boxId);
    window.setTimeout(() => setLoadingSwitch(false), 260);
  }

  function handleSmartRescueParse() {
    if (!rawRescueText.trim()) {
      setFormError('Paste a texted recipe or family note above first.');
      return;
    }
    const parsed = parseRescuedTextRecipe(rawRescueText, fromRelative || 'Family Group Chat');
    setTitle(parsed.title);
    setFromRelative(parsed.fromRelative);
    setServings(parsed.servings);
    setCookMinutes(parsed.cookMinutes);
    setIngredientsText(parsed.ingredients.join('\n'));
    setStepsText(parsed.steps.join('\n'));
    if (parsed.notes) setStorySnippet(parsed.notes);
    setFormError(null);
    onToast('success', 'Parsed texted recipe into clean ingredients & steps!');
  }

  function handleSaveRecipe(e: React.FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanIngredients = ingredientsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanSteps = stepsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (!cleanTitle || cleanIngredients.length === 0 || cleanSteps.length === 0) {
      setFormError('Add a recipe title, at least one ingredient, and one step.');
      return;
    }

    onAddRecipe({
      boxId: activeBox.id,
      title: cleanTitle,
      category: recipeCategory,
      fromRelative: fromRelative.trim() || currentPiUsername,
      eraLabel: 'Rescued Dec 2026',
      servings: Math.max(1, servings),
      prepMinutes: 15,
      cookMinutes: Math.max(1, cookMinutes),
      storySnippet: storySnippet.trim(),
      ingredients: cleanIngredients,
      steps: cleanSteps,
    });

    setRawRescueText('');
    setTitle('');
    setFromRelative('');
    setIngredientsText('');
    setStepsText('');
    setStorySnippet('');
    setFormError(null);
    setShowAddRecipe(false);
    onToast('success', `Saved "${cleanTitle}" to ${activeBox.name}`);
  }

  function handleAddVariationSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRecipe || !varNote.trim()) return;
    onAddVariation(selectedRecipe.id, varAuthor.trim() || currentPiUsername, varNote.trim());
    setVarAuthor('');
    setVarNote('');
    onToast('success', 'Family variation added!');
  }

  function handleAddMemorySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRecipe || !memStory.trim()) return;
    onAddMemory(
      selectedRecipe.id,
      selectedPrompt,
      memAuthor.trim() || selectedRecipe.fromRelative,
      memStory.trim()
    );
    setMemAuthor('');
    setMemStory('');
    onToast('success', 'Elder memory card saved to this heirloom recipe!');
  }

  function handleCreateGuestLink() {
    if (guestScope === 'contribute' && !archiveUnlocked) {
      onOpenUpgrade();
      return;
    }
    const token = generateGuestLinkToken(activeBox.id, guestScope);
    onAddGuestLink(activeBox.id, guestScope, guestLabel.trim() || 'Family Link', token);
    onToast('success', 'Signed guest link ready to share!');
  }

  function handleCreateBoxSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!archiveUnlocked && state.boxes.length >= 1) {
      onOpenUpgrade();
      return;
    }
    if (!newBoxName.trim()) return;
    onCreateBox(
      newBoxName.trim(),
      newBoxDedication.trim() || 'Every dish remembered, every relative credited.'
    );
    setNewBoxName('');
    setNewBoxDedication('');
    setShowNewBox(false);
    onToast('success', 'New Family Box created!');
  }

  return (
    <div className="space-y-4">
      {/* Box Header & Switcher */}
      <section className="rounded-3xl border border-[#E8DDD0] bg-white p-4 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[#B8502A]">
              {activeBox.seasonEdition}
            </span>
            <h1 className="font-editorial truncate text-2xl font-bold text-[#2C221E]">
              {activeBox.name}
            </h1>
            <p className="mt-0.5 text-xs text-[#6E5D55]">
              {boxRecipes.length} preserved recipes • Curated by {activeBox.ownerPiUser}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGuestLinks(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-xs font-bold text-[#2C221E]"
          >
            <Link2 className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
            Invite
          </button>
        </div>

        {/* Box switcher pills */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {state.boxes.map((box) => (
            <button
              key={box.id}
              type="button"
              onClick={() => handleSwitchBox(box.id)}
              className={`min-h-[44px] rounded-xl px-3 text-xs font-bold transition ${
                box.id === activeBox.id
                  ? 'bg-[#2C221E] text-white'
                  : 'bg-[#F5EFE6] text-[#6E5D55] hover:text-[#2C221E]'
              }`}
            >
              {box.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowNewBox((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-dashed border-[#D8C7B4] px-3 text-xs font-bold text-[#6E5D55]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New Box
          </button>
        </div>

        {showNewBox && (
          <form onSubmit={handleCreateBoxSubmit} className="mt-3 space-y-2 rounded-2xl bg-[#FBF7F0] p-3">
            <input
              type="text"
              value={newBoxName}
              onChange={(e) => setNewBoxName(e.target.value)}
              placeholder="Box name (e.g., Dad's Grill Book)"
              className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
            />
            <input
              type="text"
              value={newBoxDedication}
              onChange={(e) => setNewBoxDedication(e.target.value)}
              placeholder="Short family dedication (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-[44px] w-full rounded-xl bg-[#B8502A] text-xs font-extrabold text-white"
            >
              {archiveUnlocked ? 'Create Family Box' : 'Unlock up to 3 Boxes with Archive Pass'}
            </button>
          </form>
        )}
      </section>

      {/* Primary Action + Search */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C7A6F]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dish, ingredient, relative..."
            aria-label="Search recipes"
            className="min-h-[46px] w-full rounded-2xl border border-[#E8DDD0] bg-white pl-10 pr-3 text-sm text-[#2C221E] placeholder:text-[#9A897E]"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowAddRecipe(true)}
          className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-2xl bg-[#B8502A] px-4 text-xs font-extrabold text-white shadow-xs hover:bg-[#963E1E]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Rescue
        </button>
      </div>

      {/* Category Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`min-h-[44px] min-w-[48px] shrink-0 rounded-xl px-3.5 text-xs font-bold transition ${
              category === cat
                ? 'bg-[#3D6B52] text-white'
                : 'border border-[#E8DDD0] bg-white text-[#6E5D55]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <GroceryListPanel recipes={boxRecipes} />

      <DinnerTimelinePanel recipes={boxRecipes} />

      {/* Recipe List (4 states: Loading, Empty, Recipes) */}
      {loadingSwitch ? (
        <LoadingSkeleton rows={3} />
      ) : filteredRecipes.length === 0 ? (
        <EmptyState
          title="No matching recipes found"
          description="Try clearing your search filter or rescue a new family dish from a text message."
          actionLabel={query || category !== 'All' ? 'Reset Filters' : 'Rescue a Recipe'}
          onAction={() => {
            if (query || category !== 'All') {
              setQuery('');
              setCategory('All');
            } else {
              setShowAddRecipe(true);
            }
          }}
        />
      ) : (
        <div className="space-y-3">
          {filteredRecipes.map((recipe) => (
            <article
              key={recipe.id}
              className="rounded-3xl border border-[#E8DDD0] bg-white p-4 shadow-[0_2px_10px_rgba(44,34,30,0.03)]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-[#F5EFE6] px-2.5 py-0.5 text-xs font-bold text-[#6E5D55]">
                      {recipe.category}
                    </span>
                    {recipe.seal && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF6E3] px-2.5 py-0.5 text-xs font-bold text-[#8A5D12]">
                        <Award className="h-3 w-3" aria-hidden="true" />
                        Pi Sealed
                      </span>
                    )}
                  </div>
                  <h2 className="font-editorial mt-2 text-lg font-bold leading-snug text-[#2C221E]">
                    {recipe.title}
                  </h2>
                  <p className="mt-0.5 text-xs font-semibold text-[#6E5D55]">
                    From <span className="text-[#B8502A]">{recipe.fromRelative}</span> •{' '}
                    {recipe.eraLabel}
                  </p>
                </div>
              </div>

              {recipe.storySnippet && (
                <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#6E5D55]">
                  {recipe.storySnippet}
                </p>
              )}

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#F3ECE2] pt-3">
                <div className="flex items-center gap-3 text-xs font-semibold text-[#8C7A6F]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {recipe.prepMinutes + recipe.cookMinutes}m
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                    {recipe.servings} srv
                  </span>
                  {recipe.memories.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[#3D6B52]">
                      <MessageCircleHeart className="h-3.5 w-3.5" aria-hidden="true" />
                      {recipe.memories.length} story
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedRecipeId(recipe.id);
                    setScaleFactor(1);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2C221E] px-3.5 text-xs font-bold text-white"
                >
                  Open Recipe
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Selected Recipe Detail Sheet */}
      {selectedRecipe && (
        <div
          className="no-print fixed inset-0 z-40 flex items-end justify-center bg-[#2C221E]/55 p-2 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={selectedRecipe.title}
        >
          <div className="max-h-[92dvh] w-full max-w-[414px] overflow-y-auto rounded-[28px] border border-[#E8DDD0] bg-[#FBF7F0] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-[#B8502A]">
                  From {selectedRecipe.fromRelative} • {selectedRecipe.eraLabel}
                </span>
                <h2 className="font-editorial mt-1 text-2xl font-bold leading-tight text-[#2C221E]">
                  {selectedRecipe.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecipeId(null)}
                aria-label="Close recipe"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#E8DDD0] bg-white text-[#6E5D55]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Hands-Free Cook Mode CTA */}
            <button
              type="button"
              onClick={() => setCookModeOpen(true)}
              className="mt-4 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#B8502A] px-4 text-sm font-extrabold text-white shadow-sm hover:bg-[#963E1E]"
            >
              <ChefHat className="h-5 w-5" aria-hidden="true" />
              Start Hands-Free Cook Mode
            </button>

            {/* Pi-Stamped Family Seal Card */}
            <div className="mt-4 rounded-2xl border border-[#E6CE97] bg-[#FDF8EB] p-3.5">
              {selectedRecipe.seal ? (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#8A5D12]">
                      <Award className="h-4 w-4" aria-hidden="true" />
                      Pi-Verified Family Seal
                    </span>
                    <span className="font-mono text-xs font-bold text-[#6E5D55]">
                      {selectedRecipe.seal.sealHash}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#5D4C44]">
                    Passed down by <strong>{selectedRecipe.seal.fromRelative}</strong> • Signed by{' '}
                    <strong>{selectedRecipe.seal.signedByPiUser}</strong> (
                    {selectedRecipe.seal.generationLabel})
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-extrabold text-[#8A5D12]">
                      Stamp Pi-Verified Family Seal
                    </p>
                    <p className="mt-0.5 text-xs text-[#6E5D55]">
                      Timestamp this heirloom lineage on the recipe &amp; cookbook card.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRequestSeal(selectedRecipe)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-[#2C221E] px-3 text-xs font-extrabold text-[#F3C969]"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {formatPiOnly(sealProduct.usdCents)}
                  </button>
                </div>
              )}
            </div>

            {/* Handwritten recipe photo card (IndexedDB, keyed by recipe ID) */}
            <RecipePhotoCard
              recipeId={selectedRecipe.id}
              recipeTitle={selectedRecipe.title}
              onToast={onToast}
            />

            {/* Ingredient Scaler */}
            <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
                  Ingredients ({Math.max(1, Math.round(selectedRecipe.servings * scaleFactor))}{' '}
                  servings)
                </h3>
                <span className="text-xs font-bold text-[#8C7A6F]">Scale batch</span>
              </div>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {SCALE_STEPS.map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    onClick={() => setScaleFactor(factor)}
                    className={`min-h-[44px] rounded-xl text-xs font-extrabold transition ${
                      scaleFactor === factor
                        ? 'bg-[#B8502A] text-white'
                        : 'bg-[#F5EFE6] text-[#2C221E]'
                    }`}
                  >
                    {factor}×
                  </button>
                ))}
              </div>
              <ul className="mt-3 space-y-1.5 text-sm text-[#2C221E]">
                {selectedRecipe.ingredients.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B8502A]" />
                    <span>{scaleIngredientLine(line, scaleFactor)}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Steps */}
            <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
                Directions
              </h3>
              <ol className="mt-2 space-y-2.5 text-sm leading-relaxed text-[#2C221E]">
                {selectedRecipe.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F5EFE6] text-xs font-extrabold text-[#B8502A]">
                      {i + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Family Variations */}
            <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-white p-4">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">
                Family Variations ({selectedRecipe.variations.length})
              </h3>
              {selectedRecipe.variations.length > 0 && (
                <ul className="mt-2 space-y-2">
                  {selectedRecipe.variations.map((v) => (
                    <li key={v.id} className="rounded-xl bg-[#FBF7F0] p-2.5 text-xs">
                      <span className="font-extrabold text-[#2C221E]">{v.author}:</span>{' '}
                      <span className="text-[#5D4C44]">{v.note}</span>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={handleAddVariationSubmit} className="mt-3 space-y-2">
                <input
                  type="text"
                  value={varAuthor}
                  onChange={(e) => setVarAuthor(e.target.value)}
                  placeholder="Your name (e.g., Cousin Mia)"
                  className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-xs"
                />
                <input
                  type="text"
                  value={varNote}
                  onChange={(e) => setVarNote(e.target.value)}
                  placeholder="Add a tweak (e.g., use salted butter & honey)"
                  className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-xl bg-[#2C221E] text-xs font-bold text-white"
                >
                  Save Variation Note
                </button>
              </form>
            </div>

            {/* Elder Memory Prompts */}
            <div className="mt-4 rounded-2xl border border-[#E8DDD0] bg-[#FFFDF9] p-4">
              <div className="flex items-center gap-1.5">
                <MessageCircleHeart className="h-4 w-4 text-[#B8502A]" aria-hidden="true" />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#B8502A]">
                  Elder Memory Prompts
                </h3>
              </div>
              {selectedRecipe.memories.length > 0 && (
                <div className="mt-2 space-y-2">
                  {selectedRecipe.memories.map((m) => (
                    <blockquote
                      key={m.id}
                      className="rounded-xl border border-[#EFE5D8] bg-white p-3 text-xs"
                    >
                      <p className="font-bold text-[#8C7A6F]">{m.prompt}</p>
                      <p className="font-editorial mt-1 text-sm italic text-[#2C221E]">
                        “{m.story}”
                      </p>
                      <footer className="mt-1 text-xs font-bold text-[#3D6B52]">
                        — {m.author}
                      </footer>
                    </blockquote>
                  ))}
                </div>
              )}
              <form onSubmit={handleAddMemorySubmit} className="mt-3 space-y-2">
                <label htmlFor="elder-prompt-select" className="sr-only">
                  Choose a memory prompt
                </label>
                <select
                  id="elder-prompt-select"
                  value={selectedPrompt}
                  onChange={(e) => setSelectedPrompt(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-semibold text-[#2C221E]"
                >
                  {ELDER_MEMORY_PROMPTS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={memAuthor}
                  onChange={(e) => setMemAuthor(e.target.value)}
                  placeholder="Storyteller (e.g., Grandma Ruth)"
                  className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs"
                />
                <textarea
                  rows={2}
                  value={memStory}
                  onChange={(e) => setMemStory(e.target.value)}
                  placeholder="Two sentences is plenty — no homework!"
                  className="w-full rounded-xl border border-[#E8DDD0] bg-white p-3 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-xl bg-[#3D6B52] text-xs font-bold text-white"
                >
                  Attach Memory Card
                </button>
              </form>
            </div>

            <VoiceMemoryNotes recipeId={selectedRecipe.id} recipeTitle={selectedRecipe.title} />
          </div>
        </div>
      )}

      {/* Rescue / Add Recipe Modal */}
      {showAddRecipe && (
        <div
          className="no-print fixed inset-0 z-40 flex items-end justify-center bg-[#2C221E]/55 p-2 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Rescue a family recipe"
        >
          <div className="max-h-[92dvh] w-full max-w-[414px] overflow-y-auto rounded-[28px] border border-[#E8DDD0] bg-[#FBF7F0] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-editorial text-xl font-bold text-[#2C221E]">
                Rescue a Family Recipe
              </h2>
              <button
                type="button"
                onClick={() => setShowAddRecipe(false)}
                aria-label="Close rescue modal"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Smart Text Rescue box */}
            <div className="mt-3 rounded-2xl border border-[#D4E4DA] bg-[#EEF7F1] p-3">
              <label htmlFor="rescue-paste" className="block text-xs font-extrabold text-[#224A34]">
                Paste from a text thread or group chat
              </label>
              <textarea
                id="rescue-paste"
                rows={3}
                value={rawRescueText}
                onChange={(e) => setRawRescueText(e.target.value)}
                placeholder={"Nana's Peach Cobbler\nFrom: Auntie Kay\n2 cups peaches\n1 cup flour\nBake at 350 for 40 min"}
                className="mt-1.5 w-full rounded-xl border border-[#C6DFCF] bg-white p-2.5 text-xs text-[#2C221E]"
              />
              <button
                type="button"
                onClick={handleSmartRescueParse}
                className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#3D6B52] text-xs font-extrabold text-white"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Auto-Parse Text Message
              </button>
            </div>

            {formError && (
              <div className="mt-3">
                <ErrorBanner message={formError} onDismiss={() => setFormError(null)} />
              </div>
            )}

            <form onSubmit={handleSaveRecipe} className="mt-3 space-y-3">
              <div>
                <label htmlFor="rec-title" className="block text-xs font-bold text-[#2C221E]">
                  Recipe title
                </label>
                <input
                  id="rec-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Nana's Peach Cobbler"
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="rec-from" className="block text-xs font-bold text-[#2C221E]">
                    Who sent it?
                  </label>
                  <input
                    id="rec-from"
                    type="text"
                    value={fromRelative}
                    onChange={(e) => setFromRelative(e.target.value)}
                    placeholder="e.g. Grandma Ruth"
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="rec-cat" className="block text-xs font-bold text-[#2C221E]">
                    Category
                  </label>
                  <select
                    id="rec-cat"
                    value={recipeCategory}
                    onChange={(e) =>
                      setRecipeCategory(e.target.value as HeirloomRecipe['category'])
                    }
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-2.5 text-xs font-bold"
                  >
                    <option value="Sunday Table">Sunday Table</option>
                    <option value="Holiday Classic">Holiday Classic</option>
                    <option value="Weeknight Rescue">Weeknight Rescue</option>
                    <option value="Sweet Keepsake">Sweet Keepsake</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="rec-servings" className="block text-xs font-bold text-[#2C221E]">
                    Servings
                  </label>
                  <input
                    id="rec-servings"
                    type="number"
                    min={1}
                    value={servings}
                    onChange={(e) => setServings(Number(e.target.value) || 4)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="rec-cook" className="block text-xs font-bold text-[#2C221E]">
                    Cook mins
                  </label>
                  <input
                    id="rec-cook"
                    type="number"
                    min={1}
                    value={cookMinutes}
                    onChange={(e) => setCookMinutes(Number(e.target.value) || 30)}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-white px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rec-ing" className="block text-xs font-bold text-[#2C221E]">
                  Ingredients (one per line)
                </label>
                <textarea
                  id="rec-ing"
                  rows={3}
                  value={ingredientsText}
                  onChange={(e) => setIngredientsText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E8DDD0] bg-white p-2.5 text-xs"
                />
              </div>

              <div>
                <label htmlFor="rec-steps" className="block text-xs font-bold text-[#2C221E]">
                  Steps (one per line)
                </label>
                <textarea
                  id="rec-steps"
                  rows={3}
                  value={stepsText}
                  onChange={(e) => setStepsText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E8DDD0] bg-white p-2.5 text-xs"
                />
              </div>

              <button
                type="submit"
                className="min-h-[48px] w-full rounded-2xl bg-[#B8502A] text-sm font-extrabold text-white"
              >
                Save to {activeBox.name}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Signed Guest Links & QR Sheet */}
      {showGuestLinks && (
        <div
          className="no-print fixed inset-0 z-40 flex items-end justify-center bg-[#2C221E]/55 p-2 backdrop-blur-xs sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Share signed guest link"
        >
          <div className="max-h-[90dvh] w-full max-w-[414px] overflow-y-auto rounded-[28px] border border-[#E8DDD0] bg-[#FBF7F0] p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-editorial text-xl font-bold text-[#2C221E]">
                  Signed Guest Links
                </h2>
                <p className="text-xs text-[#6E5D55]">
                  Relatives view or cook with zero app downloads or Pi account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuestLinks(false)}
                aria-label="Close guest links"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {qrDataUrl && (
              <div className="mt-4 flex flex-col items-center rounded-2xl border border-[#E8DDD0] bg-white p-4">
                <img
                  src={qrDataUrl}
                  alt="Family Box guest QR code"
                  className="h-40 w-40 rounded-xl"
                />
                <p className="mt-2 text-xs font-bold text-[#2C221E]">
                  Scan at Sunday dinner to open {activeBox.name}
                </p>
              </div>
            )}

            <div className="mt-4 space-y-2 rounded-2xl border border-[#E8DDD0] bg-white p-3.5">
              <input
                type="text"
                value={guestLabel}
                onChange={(e) => setGuestLabel(e.target.value)}
                placeholder="Label (e.g. Thanksgiving Cousins)"
                className="min-h-[44px] w-full rounded-xl border border-[#E8DDD0] bg-[#FBF7F0] px-3 text-xs"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setGuestScope('view')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold ${
                    guestScope === 'view' ? 'bg-[#2C221E] text-white' : 'bg-[#F5EFE6] text-[#6E5D55]'
                  }`}
                >
                  View &amp; Cook (Free)
                </button>
                <button
                  type="button"
                  onClick={() => setGuestScope('contribute')}
                  className={`min-h-[44px] rounded-xl text-xs font-bold ${
                    guestScope === 'contribute'
                      ? 'bg-[#B8502A] text-white'
                      : 'bg-[#F5EFE6] text-[#6E5D55]'
                  }`}
                >
                  Contributor {!archiveUnlocked && '★'}
                </button>
              </div>
              <button
                type="button"
                onClick={handleCreateGuestLink}
                className="min-h-[46px] w-full rounded-xl bg-[#3D6B52] text-xs font-extrabold text-white"
              >
                Create Signed Guest Link
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {activeGuestLinks.map((link) => {
                const shareUrl = `${window.location.origin}/box?guest=${link.token}`;
                return (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#E8DDD0] bg-white p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#2C221E]">{link.label}</p>
                      <p className="font-mono text-xs text-[#6E5D55]">
                        {link.scope.toUpperCase()} • {link.token}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(shareUrl).catch(() => {});
                          onToast('success', 'Guest link copied!');
                        }}
                        aria-label="Copy guest link"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#F5EFE6] text-[#2C221E]"
                      >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRevokeGuestLink(link.id);
                          onToast('success', 'Guest link revoked');
                        }}
                        aria-label="Revoke guest link"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-[#FDF1EE] text-[#B8502A]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Hands-Free Cook Mode Modal */}
      <CookModeModal
        recipe={cookModeOpen ? selectedRecipe : null}
        scaleFactor={scaleFactor}
        onScaleChange={setScaleFactor}
        onClose={() => setCookModeOpen(false)}
      />
    </div>
  );
}
