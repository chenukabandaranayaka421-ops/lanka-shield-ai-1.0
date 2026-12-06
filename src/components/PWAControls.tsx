import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../i18n/LanguageContext';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const currentUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const handleCopyUrl = async () => {
    if (!currentUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write unavailable in restricted context
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleAction}
        className={`inline-flex items-center gap-1.5 rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
          isInstallable
            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25'
            : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:border-cyan-500/50'
        } ${compact ? 'px-2.5 py-1.5 text-xs font-medium' : 'w-full justify-center px-3 py-2 text-xs font-semibold'}`}
        title={t('installModalTitle')}
      >
        {isInstallable ? (
          <Download className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        )}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isInstallable ? t('installApp') : isIOS ? t('installOnIOS') : t('getMobileApp')}
        </span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#0B1629] border border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/src/assets/images/lanka_shield_logo_1796462377483.jpg"
                  alt={t('appName')}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-lg object-cover border border-cyan-500/30"
                />
                <div>
                  <h3 className="font-display font-bold text-sm text-slate-100">
                    {t('installModalTitle')}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {t('installModalSub')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label={t('done')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {currentUrl && (
              <div className="rounded-xl bg-[#060D1A] border border-slate-800 p-3 space-y-1.5">
                <div className="text-[11px] font-medium text-slate-400">
                  {t('installModalOpenUrl')}
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[11px] font-mono text-cyan-300 truncate">
                    {currentUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-[11px] text-slate-200 hover:border-cyan-500/50 cursor-pointer shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        {t('copied')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        {t('copy')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2.5 text-xs text-slate-300">
              <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1">
                <div className="font-semibold text-cyan-300">{t('androidGuideTitle')}</div>
                <p className="text-slate-400 leading-relaxed">
                  {t('androidGuideBody')}
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-3 space-y-1">
                <div className="font-semibold text-cyan-300">{t('iosGuideTitle')}</div>
                <p className="text-slate-400 leading-relaxed">
                  {t('iosGuideBody')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 transition-colors cursor-pointer"
            >
              {t('done')}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>{t('offlineBanner')}</span>
    </div>
  );
};
