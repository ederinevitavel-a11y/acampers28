import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Share, MoreVertical, Smartphone, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide once already running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Baixar aplicativo no celular"
        title="Instalar aplicativo no celular"
        className={`min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${className}`}
      >
        <Download size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
        <span className="hidden lg:inline text-slate-700 dark:text-slate-200">
          Baixar
        </span>
      </button>

      {showGuide &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/55 dark:bg-slate-950/75 backdrop-blur-xs"
            onClick={() => setShowGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pwa-install-title"
              className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-2xl relative space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Fechar instruções"
              >
                <X size={18} />
              </button>

              <div className="flex items-center gap-3 pr-6">
                <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 flex items-center justify-center shrink-0">
                  <Smartphone size={20} className="text-blue-400" />
                </div>
                <div>
                  <h3 id="pwa-install-title" className="text-base font-extrabold text-slate-900 dark:text-slate-50 leading-tight">
                    Instalar Central 28
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Acesse direto da tela inicial do celular
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
                <div
                  className={`p-3.5 rounded-xl border ${
                    isIOS
                      ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/70'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <p className="font-bold text-slate-900 dark:text-slate-50 mb-1.5 flex items-center gap-1.5">
                    <Share size={14} className="text-blue-600 dark:text-blue-400" />
                    iPhone / iPad (Safari)
                  </p>
                  <ol className="space-y-1 pl-4 list-decimal text-slate-600 dark:text-slate-300 leading-relaxed">
                    <li>Toque no ícone <strong>Compartilhar</strong> na barra inferior do Safari.</li>
                    <li>Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.</li>
                    <li>Toque em <strong>Adicionar</strong> no canto superior direito.</li>
                  </ol>
                </div>

                <div
                  className={`p-3.5 rounded-xl border ${
                    !isIOS
                      ? 'bg-blue-50/70 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/70'
                      : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/80'
                  }`}
                >
                  <p className="font-bold text-slate-900 dark:text-slate-50 mb-1.5 flex items-center gap-1.5">
                    <MoreVertical size={14} className="text-blue-600 dark:text-blue-400" />
                    Android (Google Chrome)
                  </p>
                  <ol className="space-y-1 pl-4 list-decimal text-slate-600 dark:text-slate-300 leading-relaxed">
                    <li>Toque nos <strong>três pontinhos (⋮)</strong> no canto superior direito.</li>
                    <li>Escolha <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
                    <li>Confirme tocando em <strong>Instalar</strong>.</li>
                  </ol>
                </div>
              </div>

              <div className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>Depois de instalado, o app abre em tela cheia com o ícone do Acampa Central 2028 e se atualiza sozinho.</span>
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
