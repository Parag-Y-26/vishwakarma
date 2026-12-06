'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Send, X } from 'lucide-react';
import { TopHeaderBar } from './TopHeaderBar';
import { ProviderSettingsModal } from './ProviderSettingsModal';
import {
  getDefaultProviderConfig,
  loadProviderConfig,
  saveProviderConfig,
  type ProviderConfig,
} from '@/lib/providers';
import { checkDshHealth } from '@/lib/dshClient';
import {
  makeSvgInteractive,
  prepareImageForUnlimitedSvg,
} from '@/lib/unlimitedSvgPrep';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  imagePreview?: string;
}

export function WorkspaceShell() {
  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(
    getDefaultProviderConfig
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dshConnected, setDshConnected] = useState(false);
  const [activeSurface, setActiveSurface] = useState<string>('graph');
  const [input, setInput] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [tracedSvgHtml, setTracedSvgHtml] = useState<string | null>(null);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [isTracing, setIsTracing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'Vishwakarma is ready. Chat normally for auto-selected SVG surfaces, or upload an image to trigger baidu/Unlimited-SVG on demand.',
    },
  ]);

  useEffect(() => {
    setProviderConfig(loadProviderConfig());
    checkDshHealth().then((status) => setDshConnected(status.connected));
  }, []);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setPendingImage({ file, previewUrl: URL.createObjectURL(file) });
    e.target.value = '';
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed && !pendingImage) return;

    const currentImage = pendingImage;
    setInput('');
    setPendingImage(null);

    setMessages((prev) => [
      ...prev,
      {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed || 'Convert this image into a live interactive SVG.',
        imagePreview: currentImage?.previewUrl,
      },
    ]);

    // On-demand activation: baidu/Unlimited-SVG runs ONLY when an image is attached
    if (currentImage && providerConfig.unlimitedSvg.enabled) {
      setActiveSurface('traced_svg');
      setIsTracing(true);
      try {
        await prepareImageForUnlimitedSvg(currentImage.file);
        // Phase 2 connects this prepared 2048x2048 payload directly to dsh plugin streamUnlimitedSvg
        const demoTraced = `<svg viewBox="0 0 640 360" xmlns="http://www.w3.org/2000/svg">
          <g id="traced-frame"><rect x="90" y="55" width="460" height="250" rx="22" fill="#FFFFFF" stroke="#713600" stroke-width="2"/></g>
          <g id="traced-subject"><circle cx="240" cy="180" r="64" fill="rgba(192,88,0,0.14)" stroke="#C05800" stroke-width="2.5"/><text x="240" y="185" text-anchor="middle" font-size="13" font-weight="600" fill="#38240D">Traced Vector</text></g>
          <g id="traced-callout"><rect x="340" y="135" width="180" height="90" rx="16" fill="#FDFBD4" stroke="#38240D" stroke-width="1.5"/><text x="430" y="174" text-anchor="middle" font-size="12" font-weight="600" fill="#38240D">baidu/Unlimited-SVG</text><text x="430" y="196" text-anchor="middle" font-size="10.5" font-family="JetBrains Mono, monospace" fill="#C05800">2048x2048 Ready</text></g>
        </svg>`;
        const { html } = makeSvgInteractive(demoTraced);
        setTracedSvgHtml(html);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now() + 1}`,
            role: 'ai',
            text: `Activated baidu/Unlimited-SVG (${providerConfig.unlimitedSvg.imageMode} mode). Image padded to 2048×2048 gray canvas and mounted on the interactive traced_svg surface—click any vector layer to focus it.`,
          },
        ]);
      } finally {
        setIsTracing(false);
      }
      return;
    }

    // Standard text-only turn (Unlimited-SVG stays completely dormant)
    setActiveSurface('graph');
    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now() + 1}`,
        role: 'ai',
        text: 'Text-only turn routed to your primary LLM (baidu/Unlimited-SVG stayed inactive). Phase 1 & 2 will stream live @chenglou/pretext + elkjs patches here.',
      },
    ]);
  };

  const handleExportSvg = () => {
    const svg = document.getElementById('vishwakarma-canvas-svg');
    if (!svg) return;
    const blob = new Blob([svg.outerHTML], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vishwakarma-${activeSurface}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const turnCount = Math.floor(messages.length / 2);

  return (
    <div className="min-h-screen flex flex-col">
      <TopHeaderBar
        activeSurface={activeSurface}
        turnLabel={`Turn ${turnCount}/${turnCount}`}
        providerConfig={providerConfig}
        dshConnected={dshConnected}
        onOpenProviders={() => setSettingsOpen(true)}
        onExportSvg={handleExportSvg}
      />

      <main className="flex-1 px-4 pb-4 pt-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* Left Pane: Tethered Chat */}
        <section
          className="lg:col-span-5 xl:col-span-4 bg-white m3-card flex flex-col overflow-hidden"
          style={{ border: '1px solid rgba(113, 54, 0, 0.09)' }}
        >
          <div
            className="px-5 pt-4 pb-3 flex items-center justify-between"
            style={{ borderBottom: '1px solid rgba(113, 54, 0, 0.08)' }}
          >
            <div>
              <h1 className="text-sm font-semibold text-espresso">Tethered Chat</h1>
              <p className="text-xs text-cocoa mt-0.5">
                Upload an image to trigger baidu/Unlimited-SVG live
              </p>
            </div>
            <span
              className="px-2.5 py-1 text-[11px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              {activeSurface}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {messages.map((msg) => (
              <div key={msg.id} className="flex items-start gap-2.5">
                <div
                  className="w-7 h-7 m3-pill shrink-0 flex items-center justify-center text-[11px] font-bold"
                  style={
                    msg.role === 'user'
                      ? { background: 'var(--espresso)', color: 'var(--cream)' }
                      : { background: 'var(--amber-soft)', color: 'var(--amber)' }
                  }
                >
                  {msg.role === 'user' ? 'U' : 'V'}
                </div>
                <div
                  className="px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed space-y-2"
                  style={
                    msg.role === 'user'
                      ? { background: 'var(--tonal)', color: 'var(--espresso)' }
                      : { color: 'var(--espresso)' }
                  }
                >
                  {msg.imagePreview && (
                    <img
                      src={msg.imagePreview}
                      alt="Uploaded reference"
                      className="max-h-36 rounded-xl border border-cocoa/15 object-contain bg-white"
                    />
                  )}
                  <p>{msg.text}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Floating Google-Style Pill Composer with On-Demand Image Upload */}
          <div className="p-3.5 pt-2 space-y-2">
            {(pendingImage || selectedLayerId) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {pendingImage && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                    style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
                  >
                    Image attached → Unlimited-SVG
                    <button
                      type="button"
                      onClick={() => setPendingImage(null)}
                      aria-label="Remove image"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {selectedLayerId && (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium m3-pill"
                    style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
                  >
                    Focused: {selectedLayerId}
                    <button
                      type="button"
                      onClick={() => setSelectedLayerId(null)}
                      aria-label="Clear focused layer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
            )}

            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 px-3 py-2 m3-pill"
              style={{
                background: 'var(--backdrop)',
                border: '1.5px solid rgba(113, 54, 0, 0.22)',
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImagePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 hover:opacity-80"
                style={{ background: 'var(--tonal)', color: 'var(--cocoa)' }}
                title="Upload image for baidu/Unlimited-SVG"
                aria-label="Upload image"
              >
                <ImagePlus className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Vishwakarma or upload an image..."
                className="flex-1 bg-transparent text-sm outline-none text-espresso"
              />

              <button
                type="submit"
                disabled={isTracing}
                className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 transition-transform active:scale-95"
                style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* Right Pane: Living Pure-SVG Canvas */}
        <section
          className="lg:col-span-7 xl:col-span-8 dot-grid m3-card relative flex flex-col overflow-hidden min-h-[520px]"
          style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
        >
          <div
            className="flex-1 w-full flex items-center justify-center p-6"
            onClick={(e) => {
              const target = (e.target as HTMLElement).closest('[data-svg-id]');
              if (target) {
                setSelectedLayerId(target.getAttribute('data-svg-id'));
              }
            }}
          >
            {tracedSvgHtml ? (
              <div
                className="w-full max-w-[700px]"
                dangerouslySetInnerHTML={{ __html: tracedSvgHtml }}
              />
            ) : (
              <svg
                id="vishwakarma-canvas-svg"
                viewBox="0 0 640 320"
                className="w-full max-w-[680px] h-auto"
              >
                <rect
                  x="130"
                  y="95"
                  width="380"
                  height="130"
                  rx="20"
                  fill="#FFFFFF"
                  stroke="#713600"
                  strokeWidth="1.5"
                />
                <text
                  x="320"
                  y="148"
                  textAnchor="middle"
                  fontSize="16"
                  fontWeight="600"
                  fill="#38240D"
                >
                  Vishwakarma Living SVG Canvas
                </text>
                <text
                  x="320"
                  y="174"
                  textAnchor="middle"
                  fontSize="11.5"
                  fontFamily="JetBrains Mono, monospace"
                  fill="#C05800"
                >
                  Upload an image → baidu/Unlimited-SVG activates live
                </text>
              </svg>
            )}
          </div>

          <div
            className="px-4 py-2.5 flex items-center justify-between text-xs"
            style={{
              background: 'rgba(253, 251, 212, 0.85)',
              borderTop: '1px solid rgba(113, 54, 0, 0.1)',
            }}
          >
            <div className="flex items-center gap-2">
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: 'var(--amber)' }}
              />
              <span className="font-medium text-cocoa">
                {isTracing
                  ? 'baidu/Unlimited-SVG streaming vector layers...'
                  : 'Unlimited-SVG standby (activates only on image upload)'}
              </span>
            </div>
            <span className="font-mono text-[11px] text-cocoa">
              dsh: {dshConnected ? 'connected' : 'standby'}
            </span>
          </div>
        </section>
      </main>

      <ProviderSettingsModal
        open={settingsOpen}
        config={providerConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          saveProviderConfig(next);
          setProviderConfig(next);
        }}
      />
    </div>
  );
}
