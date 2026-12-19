import { createPortal } from 'react-dom';
import { Cloud, LogIn, X } from 'lucide-react';

interface SignInPromptModalProps {
  open: boolean;
  actionLabel?: string;
  dramaTitle?: string;
  busy?: boolean;
  onSignIn: () => void;
  onContinueLocal: () => void;
  onCancel: () => void;
}

export function SignInPromptModal({
  open,
  actionLabel = 'enregistrer cette modification',
  dramaTitle,
  busy = false,
  onSignIn,
  onContinueLocal,
  onCancel,
}: SignInPromptModalProps) {
  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-prompt-title"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[#161922] border border-white/10 p-5 sm:p-6 space-y-5 text-[#F4F4F6] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E04F5F]/15 border border-[#E04F5F]/30 flex items-center justify-center shrink-0">
              <Cloud className="w-5 h-5 text-[#E04F5F]" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2 id="signin-prompt-title" className="font-display text-lg font-semibold tracking-tight">
                Sauvegarder dans le cloud ?
              </h2>
              {dramaTitle ? (
                <p className="text-xs text-[#9CA3B4] truncate">{dramaTitle}</p>
              ) : null}
            </div>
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

        <p className="text-sm text-[#D1D5DB] leading-relaxed">
          Connectez-vous avec Google pour <strong>{actionLabel}</strong> et retrouver vos favoris,
          épisodes vus, notes et alertes sur tous vos appareils.
        </p>

        <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-4 py-3 text-xs text-[#9CA3B4] leading-relaxed">
          Sans connexion, votre choix restera uniquement dans le cache de cet appareil et pourra être
          perdu si vous videz le navigateur ou changez de téléphone.
        </div>

        <div className="flex flex-col gap-2.5 pt-1">
          <button
            type="button"
            onClick={onSignIn}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] disabled:opacity-60 text-sm font-medium text-white transition-colors"
          >
            <LogIn className="w-4 h-4" />
            {busy ? 'Connexion…' : 'Se connecter avec Google'}
          </button>
          <button
            type="button"
            onClick={onContinueLocal}
            disabled={busy}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.07] hover:bg-white/[0.13] disabled:opacity-50 text-sm font-medium text-[#F4F4F6] transition-colors"
          >
            Continuer sur cet appareil
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
