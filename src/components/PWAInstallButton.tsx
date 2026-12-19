import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Download, ExternalLink, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'compact' }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, browserHint, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Only hide when the app is already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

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

  const handleCopyUrl = async () => {
    if (!appUrl) return;
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  const buttonClasses =
    variant === 'card'
      ? isInstallable
        ? 'w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors cursor-pointer'
        : 'w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold border border-emerald-800/30 text-emerald-900 bg-emerald-50/70 rounded-md hover:bg-emerald-100/80 transition-colors cursor-pointer'
      : isInstallable
      ? 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer'
      : 'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-emerald-800/30 text-emerald-900 bg-emerald-50/70 rounded-md hover:bg-emerald-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  const label = isIOS && !isInstallable ? 'Install on iOS' : 'Install App';

  const renderGuideContent = () => {
    if (isIOS) {
      return (
        <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 border border-slate-200 rounded-lg p-3.5">
          <li className="flex items-center gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">1.</span>
            <span>
              Tap the{' '}
              <strong className="inline-flex items-center gap-1 text-slate-900">
                Share <Share className="w-3.5 h-3.5 inline" />
              </strong>{' '}
              button in Safari&apos;s toolbar.
            </span>
          </li>
          <li className="flex items-center gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">2.</span>
            <span>
              Scroll down and select <strong className="text-slate-900">Add to Home Screen</strong>.
            </span>
          </li>
          <li className="flex items-center gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">3.</span>
            <span>
              Tap <strong className="text-slate-900">Add</strong> in the top right corner.
            </span>
          </li>
        </ol>
      );
    }

    if (isInIframe) {
      return (
        <div className="space-y-3 text-xs text-slate-700">
          <p className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-950">
            Browsers block one-click app installation inside embedded preview frames. Open the app in its own browser tab to install it on your desktop or phone.
          </p>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-slate-600">App URL</label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={appUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono-nums bg-slate-50 border border-slate-200 rounded text-slate-800"
              />
              <button
                type="button"
                onClick={() => void handleCopyUrl()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium border border-slate-200 rounded bg-white text-slate-700 hover:bg-slate-50 shrink-0"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
          <a
            href={appUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-800 text-white rounded-md hover:bg-emerald-900"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open in New Tab to Install
          </a>
        </div>
      );
    }

    if (browserHint === 'chromium') {
      return (
        <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 border border-slate-200 rounded-lg p-3.5">
          <li className="flex items-start gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">1.</span>
            <span>
              Click the <strong className="text-slate-900">Install</strong> icon on the right side of the browser address bar (or open the browser menu <strong className="text-slate-900">&#8942;</strong>).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">2.</span>
            <span>
              Choose <strong className="text-slate-900">Cast, save, and share &rarr; Install Tours &amp; Travels Agency Operations</strong> (or <strong className="text-slate-900">Add to Home screen</strong> on Android).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">3.</span>
            <span>
              Confirm <strong className="text-slate-900">Install</strong> to launch it as a standalone app.
            </span>
          </li>
        </ol>
      );
    }

    if (browserHint === 'safari') {
      return (
        <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 border border-slate-200 rounded-lg p-3.5">
          <li className="flex items-start gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">1.</span>
            <span>
              In Safari&apos;s top menu bar, click <strong className="text-slate-900">File</strong> (or the Share button).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <span className="font-mono-nums font-bold text-emerald-800">2.</span>
            <span>
              Select <strong className="text-slate-900">Add to Dock</strong> (macOS) or <strong className="text-slate-900">Add to Home Screen</strong>.
            </span>
          </li>
        </ol>
      );
    }

    return (
      <ol className="space-y-2.5 text-xs text-slate-700 bg-stone-50 border border-slate-200 rounded-lg p-3.5">
        <li className="flex items-start gap-2">
          <span className="font-mono-nums font-bold text-emerald-800">1.</span>
          <span>
            Open this site in <strong className="text-slate-900">Chrome</strong>, <strong className="text-slate-900">Edge</strong>, or <strong className="text-slate-900">Safari</strong>.
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span className="font-mono-nums font-bold text-emerald-800">2.</span>
          <span>
            Use the browser&apos;s <strong className="text-slate-900">Install app</strong> or <strong className="text-slate-900">Add to Home screen</strong> option to install it.
          </span>
        </li>
      </ol>
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={buttonClasses}
        title={
          isInstallable
            ? 'Install Tours & Travels Agency Operations on your device'
            : 'How to install Tours & Travels Agency Operations as an app'
        }
      >
        {isIOS && !isInstallable ? (
          <Smartphone className="w-3.5 h-3.5 text-emerald-800" />
        ) : (
          <Download className="w-3.5 h-3.5" />
        )}
        <span>{label}</span>
      </button>

      {showGuide &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-950 font-display">
                    {isIOS ? 'Install on iPhone / iPad' : 'Install App on Your Device'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Add Tours &amp; Travels Agency Operations for full-screen standalone access.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label="Close install instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {renderGuideContent()}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full py-2 text-xs font-medium border border-slate-200 bg-white text-slate-800 rounded-md hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
