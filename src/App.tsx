import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { PegPayCheckoutModal } from './components/PegPayCheckoutModal';
import { ToastBanner } from './components/StateViews';
import type { HeirloomRecipe, HearthBoxState } from './data/seedArchive';
import { CookbookPage } from './pages/CookbookPage';
import { FamilyBoxPage } from './pages/FamilyBoxPage';
import { HomePage } from './pages/HomePage';
import { PassesPage } from './pages/PassesPage';
import { SupportPage } from './pages/SupportPage';
import {
  addFamilyBoxToState,
  addGuestLinkToState,
  addMemoryToRecipe,
  addRecipeToState,
  addVariationToRecipe,
  applyFamilySealToRecipe,
  loadArchiveState,
  revokeGuestLinkInState,
  saveArchiveState,
  unlockSkuInState,
} from './utils/archiveStore';
import { createProvenanceSealHash, type PegPaySku } from './utils/pegpay';
import type { PiUser } from './utils/piSdk';

export function App() {
  const [user, setUser] = useState<PiUser | null>(null);
  const [archive, setArchive] = useState<HearthBoxState>(() => loadArchiveState());
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // PegPay checkout modal state
  const [checkoutSku, setCheckoutSku] = useState<PegPaySku | null>(null);
  const [checkoutGift, setCheckoutGift] = useState(false);
  const [sealTargetRecipe, setSealTargetRecipe] = useState<HeirloomRecipe | null>(null);

  useEffect(() => {
    if (!saveArchiveState(archive)) {
      showToast('error', 'Could not save your changes on this device. Free up storage, then try again. You can also download a backup.');
    }
  }, [archive]);

  function showToast(kind: 'success' | 'error', text: string) {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }

  const piHandle = user ? `@${user.username}` : '@pioneer_preview';

  function handleOpenCheckout(sku: PegPaySku, asGift = false) {
    setSealTargetRecipe(null);
    setCheckoutGift(asGift);
    setCheckoutSku(sku);
  }

  function handleRequestSeal(recipe: HeirloomRecipe) {
    setSealTargetRecipe(recipe);
    setCheckoutGift(false);
    setCheckoutSku('family_seal_stamp');
  }

  function handleCheckoutComplete(result: {
    sku: PegPaySku;
    piPaid: string;
    isGift: boolean;
    recipientName?: string;
    giftCode?: string;
  }) {
    if (result.sku === 'family_seal_stamp') {
      const target = sealTargetRecipe ?? archive.recipes.find((r) => !r.seal) ?? archive.recipes[0];
      if (target) {
        const stampedAtIso = new Date().toISOString();
        const sealHash = createProvenanceSealHash({
          recipeId: target.id,
          title: target.title,
          fromRelative: target.fromRelative,
          signedByPiUser: piHandle,
          stampedAtIso,
        });
        setArchive((prev) =>
          applyFamilySealToRecipe(prev, target.id, {
            sealHash,
            signedByPiUser: piHandle,
            fromRelative: target.fromRelative,
            generationLabel: 'Verified Family Heirloom',
            stampedAtIso,
            piPaid: result.piPaid,
          })
        );
        showToast('success', `Pi Family Seal ${sealHash} stamped on "${target.title}"!`);
      }
    } else if (result.isGift && result.giftCode) {
      setArchive((prev) =>
        unlockSkuInState(prev, result.sku as 'family_archive_pass' | 'heirloom_cookbook_pack', {
          code: result.giftCode!,
          sku: result.sku as 'family_archive_pass' | 'heirloom_cookbook_pack',
          recipientName: result.recipientName || 'Family Relative',
          piPaid: result.piPaid,
          createdAt: 'Today',
        })
      );
      showToast('success', `Gift Voucher ${result.giftCode} ready to share!`);
    } else {
      setArchive((prev) =>
        unlockSkuInState(prev, result.sku as 'family_archive_pass' | 'heirloom_cookbook_pack')
      );
      showToast('success', `Unlocked via PegPay (${result.piPaid})!`);
    }

    setCheckoutSku(null);
    setSealTargetRecipe(null);
  }

  return (
    <BrowserRouter>
      <ToastBanner toast={toast} onClose={() => setToast(null)} />
      <AppShell user={user}>
        <Routes>
          <Route
            path="/"
            element={<HomePage user={user} onSignedIn={setUser} onToast={showToast} />}
          />
          <Route
            path="/box"
            element={
              <FamilyBoxPage
                state={archive}
                currentPiUsername={piHandle}
                onSelectBox={(boxId) => setArchive((prev) => ({ ...prev, activeBoxId: boxId }))}
                onCreateBox={(name, dedication) =>
                  setArchive((prev) =>
                    addFamilyBoxToState(prev, {
                      name,
                      dedication,
                      ownerPiUser: piHandle,
                      seasonEdition: 'Everyday Hearth',
                    })
                  )
                }
                onAddRecipe={(rec) => setArchive((prev) => addRecipeToState(prev, rec))}
                onAddVariation={(recipeId, author, note) =>
                  setArchive((prev) => addVariationToRecipe(prev, recipeId, { author, note }))
                }
                onAddMemory={(recipeId, prompt, author, story) =>
                  setArchive((prev) => addMemoryToRecipe(prev, recipeId, { prompt, author, story }))
                }
                onRequestSeal={handleRequestSeal}
                onAddGuestLink={(boxId, scope, label, token) =>
                  setArchive((prev) => addGuestLinkToState(prev, { boxId, scope, label, token }))
                }
                onRevokeGuestLink={(linkId) =>
                  setArchive((prev) => revokeGuestLinkInState(prev, linkId))
                }
                onOpenUpgrade={() => handleOpenCheckout('family_archive_pass', false)}
                onToast={showToast}
              />
            }
          />
          <Route
            path="/cookbook"
            element={
              <CookbookPage
                state={archive}
                onOpenCheckout={(sku) => handleOpenCheckout(sku, false)}
                onRestoreState={(next) => setArchive(next)}
                onToast={showToast}
              />
            }
          />
          <Route
            path="/passes"
            element={
              <PassesPage
                state={archive}
                onOpenCheckout={handleOpenCheckout}
                onToast={showToast}
              />
            }
          />
          <Route path="/support" element={<SupportPage onToast={showToast} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppShell>

      <PegPayCheckoutModal
        sku={checkoutSku}
        defaultGift={checkoutGift}
        subtitle={sealTargetRecipe ? `Stamping "${sealTargetRecipe.title}"` : undefined}
        onClose={() => {
          setCheckoutSku(null);
          setSealTargetRecipe(null);
        }}
        onComplete={handleCheckoutComplete}
      />
    </BrowserRouter>
  );
}
