import { createPortal } from 'react-dom';
import { LogOut, X } from 'lucide-react';

interface SignOutConfirmModalProps {
  open: boolean;
  userEmail?: string | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function SignOutConfirmModal({
  open,
  userEmail,
  busy = false,
  onCancel,
  onConfirm,
}: SignOutConfirmModalProps) {
  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signout-dialog-title"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#161922] border border-white/10 p-5 sm:p-6 space-y-5 text-[#F4F4F6] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="signout-dialog-title" className="font-display text-lg font-semibold tracking-tight">
              Se déconnecter de DramaListe ?
            </h2>
            {userEmail ? (
              <p className="text-xs text-[#9CA3B4] truncate max-w-[280px]">{userEmail}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Fermer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-4 space-y-2 text-sm text-amber-100 leading-relaxed">
          <p className="font-medium text-amber-200">Conséquences de la déconnexion :</p>
          <ul className="space-y-1.5 text-xs sm:text-[13px] text-amber-100/90 list-disc pl-4">
            <li>La synchronisation entre vos appareils sera mise en pause jusqu’à votre reconnexion.</li>
            <li>
              Les nouveaux favoris, notes ou épisodes cochés après déconnexion resteront uniquement sur cet
              appareil (et pourraient être perdus si vous videz le cache).
            </li>
            <li>
              Vos données déjà sauvegardées sur votre compte Google ne sont <strong>pas supprimées</strong> et
              reviendront dès votre prochaine connexion.
            </li>
          </ul>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-50 text-sm font-medium text-[#F4F4F6] transition-colors"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:opacity-60 text-sm font-medium text-white transition-colors"
          >
            <LogOut className="w-4 h-4" />
            {busy ? 'Déconnexion…' : 'Oui, se déconnecter'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
