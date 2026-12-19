import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Already running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  // Android / Chrome / Edge native install prompt
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
        title="Installer Dramateque sur cet appareil"
      >
        <Download className="w-3.5 h-3.5 text-[#E04F5F]" />
        <span>Installer</span>
      </button>
    );
  }

  // iOS Safari guided install sheet
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-[#F4F4F6] transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#E04F5F]" />
          <span>Installer</span>
        </button>

        {showIOSGuide
          ? createPortal(
              <div
                className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                role="dialog"
                aria-modal="true"
                aria-label="Installer Dramateque sur iPhone ou iPad"
                onClick={() => setShowIOSGuide(false)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-sm rounded-2xl bg-[#161922] border border-white/10 p-5 space-y-4 text-[#F4F4F6]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-base font-semibold">Installer sur iPhone / iPad</h2>
                    <button
                      type="button"
                      onClick={() => setShowIOSGuide(false)}
                      aria-label="Fermer"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <ol className="space-y-2.5 text-sm text-[#D1D5DB] leading-relaxed">
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-xs text-[#E04F5F] mt-0.5">1.</span>
                      <span>
                        Appuyez sur le bouton <Share className="inline w-3.5 h-3.5 mx-0.5 -mt-0.5" />{' '}
                        <strong>Partager</strong> dans Safari.
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="font-mono text-xs text-[#E04F5F] mt-0.5">2.</span>
                      <span>
                        Choisissez <strong>Sur l’écran d’accueil</strong> puis validez.
                      </span>
                    </li>
                  </ol>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-full min-h-[44px] rounded-xl bg-[#E04F5F] hover:bg-[#EB6271] text-sm font-medium text-white transition-colors"
                  >
                    Compris
                  </button>
                </div>
              </div>,
              document.body,
            )
          : null}
      </>
    );
  }

  return null;
}
