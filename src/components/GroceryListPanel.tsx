import { useEffect, useMemo, useState } from 'react';
import { Check, Share2, ShoppingBasket } from 'lucide-react';
import type { HeirloomRecipe } from '../data/seedArchive';
import {
  GROCERY_MAX_RECIPES,
  buildGroceryList,
  groceryListToText,
  loadGroceryState,
  saveGroceryState,
} from '../utils/groceryList';

export function GroceryListPanel({ recipes }: { recipes: HeirloomRecipe[] }) {
  const initial = useMemo(() => loadGroceryState(), []);
  const [open, setOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initial.selectedIds.filter((id) => recipes.some((r) => r.id === id))
  );
  const [checkedKeys, setCheckedKeys] = useState<string[]>(initial.checkedKeys);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [manualText, setManualText] = useState<string | null>(null);

  useEffect(() => {
    saveGroceryState({ selectedIds, checkedKeys });
  }, [selectedIds, checkedKeys]);

  const items = useMemo(() => buildGroceryList(recipes, selectedIds, checkedKeys), [recipes, selectedIds, checkedKeys]);
  const remaining = items.filter((i) => !i.checked).length;

  function toggleRecipe(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= GROCERY_MAX_RECIPES) return prev;
      return [...prev, id];
    });
  }

  function toggleItem(key: string) {
    setCheckedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  }

  async function shareList() {
    const text = groceryListToText(items);
    setManualText(null);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'HearthBox grocery list', text });
        setShareMsg('Grocery list shared.');
        return;
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareMsg('Grocery list copied.');
    } catch {
      setManualText(text);
      setShareMsg('Copy the list below.');
    }
  }

  return (
    <section className="rounded-3xl border border-[#E8DDD0] bg-white p-4" data-testid="grocery-panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="grocery-body"
        className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
        data-testid="grocery-toggle"
      >
        <span className="flex items-center gap-2">
          <ShoppingBasket className="h-5 w-5 text-[#3D6B52]" aria-hidden="true" />
          <span>
            <span className="block text-sm font-extrabold text-[#2C221E]">Weekly grocery list</span>
            <span className="block text-xs text-[#6E5D55]">
              {selectedIds.length === 0
                ? 'Pick recipes for the week — matching ingredients combine automatically.'
                : selectedIds.length + ' recipes · ' + remaining + ' items left to buy'}
            </span>
          </span>
        </span>
        <span className="text-xs font-bold text-[#B8502A]">{open ? 'Hide' : 'Open'}</span>
      </button>

      {open && (
        <div id="grocery-body" className="mt-3 space-y-3">
          {recipes.length === 0 ? (
            <p className="rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#8C7A6F]">Add a recipe to this box to start a grocery list.</p>
          ) : (
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-extrabold uppercase tracking-wider text-[#3D6B52]">Recipes this week</legend>
              {recipes.map((r) => {
                const on = selectedIds.includes(r.id);
                return (
                  <label
                    key={r.id}
                    className={'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 text-xs font-semibold ' + (on ? 'border-[#3D6B52] bg-[#F1F7F3] text-[#2C221E]' : 'border-[#E8DDD0] bg-white text-[#6E5D55]')}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggleRecipe(r.id)}
                      className="h-5 w-5 accent-[#3D6B52]"
                      data-testid={'grocery-recipe-' + r.id}
                    />
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  </label>
                );
              })}
            </fieldset>
          )}

          {selectedIds.length === 0 ? (
            <p className="rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#8C7A6F]" data-testid="grocery-empty">
              No recipes picked yet. Tick the dishes you plan to cook and the list builds itself.
            </p>
          ) : items.length === 0 ? (
            <p className="rounded-xl bg-[#FBF7F0] p-3 text-xs text-[#8C7A6F]">The picked recipes have no ingredients listed.</p>
          ) : (
            <>
              <ul className="space-y-1.5" aria-label="Grocery items">
                {items.map((item) => (
                  <li key={item.key}>
                    <label
                      className={'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-1.5 ' + (item.checked ? 'border-[#E8DDD0] bg-[#FBF7F0]' : 'border-[#E8DDD0] bg-white')}
                    >
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleItem(item.key)}
                        className="h-5 w-5 shrink-0 accent-[#B8502A]"
                        data-testid="grocery-item"
                      />
                      <span className="min-w-0 flex-1">
                        <span className={'block text-sm font-semibold ' + (item.checked ? 'text-[#9A897E] line-through' : 'text-[#2C221E]')}>
                          {item.amount && <span className="font-bold">{item.amount} </span>}
                          {item.name}
                        </span>
                        <span className="block truncate text-xs text-[#8C7A6F]">
                          {item.recipes.length > 1 ? 'Used in ' + item.recipes.length + ' recipes' : item.recipes[0]}
                        </span>
                      </span>
                      {item.checked && <Check className="h-4 w-4 text-[#3D6B52]" aria-hidden="true" />}
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void shareList()}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#3D6B52] px-3 text-xs font-bold text-white"
                  data-testid="grocery-share"
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share list
                </button>
                <button
                  type="button"
                  onClick={() => setCheckedKeys([])}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#2C221E]"
                >
                  Uncheck all
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds([]);
                    setCheckedKeys([]);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#E8DDD0] bg-white px-3 text-xs font-bold text-[#8A3A22]"
                >
                  Clear list
                </button>
              </div>
              {manualText && (
                <textarea readOnly value={manualText} rows={5} aria-label="Grocery list text" className="w-full rounded-xl border border-[#E8DDD0] bg-white p-3 text-xs" />
              )}
            </>
          )}
          <p className="min-h-[16px] text-xs font-semibold text-[#3D6B52]" role="status" aria-live="polite">{shareMsg ?? ''}</p>
        </div>
      )}
    </section>
  );
}
