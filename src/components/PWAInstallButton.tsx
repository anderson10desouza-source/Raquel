import { useState } from 'react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (isInstalled) {
    return null;
  }

  const isInIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (!accepted) {
          setShowGuide(false);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={installing}
        aria-label="Baixar aplicativo Raquel Hamburgueria"
        className={`inline-flex items-center gap-gutter-xs rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-60 ${
          compact ? 'px-3 py-1.5 min-h-[34px]' : 'px-gutter-md py-gutter-xs min-h-[36px]'
        }`}
      >
        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
          download
        </span>
        <span>{installing ? 'Instalando...' : 'Baixar App'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    install_mobile
                  </span>
                </div>
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="font-title text-title-lg text-light-on-surface dark:text-dark-on-surface leading-tight"
                  >
                    Instalar App Raquel
                  </h3>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Acesso rápido na tela inicial do celular ou PC
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar instruções de instalação"
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            {isInIframe && (
              <div className="rounded-md bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant px-3 py-2.5">
                <p className="font-body text-body-sm text-light-on-surface dark:text-dark-on-surface">
                  Abra o site diretamente no navegador (fora da visualização incorporada) para ativar o botão de instalação automática.
                </p>
              </div>
            )}

            {isIOS ? (
              <div className="flex flex-col gap-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                <p>No <strong>iPhone ou iPad (Safari)</strong>:</p>
                <ol className="list-decimal list-inside flex flex-col gap-1.5 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <li>
                    Toque no botão <strong>Compartilhar</strong> na barra do Safari.
                  </li>
                  <li>
                    Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.
                  </li>
                  <li>
                    Confirme tocando em <strong>Adicionar</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="flex flex-col gap-2 font-body text-body-md text-light-on-surface dark:text-dark-on-surface">
                <p>No <strong>Android, Chrome ou Edge</strong>:</p>
                <ol className="list-decimal list-inside flex flex-col gap-1.5 text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <li>
                    Toque no menu <strong>⋮</strong> (ou ícone de instalar na barra de endereço).
                  </li>
                  <li>
                    Escolha <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.
                  </li>
                  <li>
                    Confirme em <strong>Instalar</strong>.
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full rounded-full bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container py-2.5 font-label text-label-lg cursor-pointer hover:opacity-95"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-full bg-warning text-on-warning px-3.5 py-1.5 font-label text-label-sm shadow-lg"
    >
      <span className="w-2 h-2 rounded-full bg-on-warning animate-pulse" aria-hidden="true" />
      <span>Sem conexão — exibindo dados em cache</span>
    </div>
  );
}
