'use client';

import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { TopHeaderBar } from './TopHeaderBar';
import { ProviderSettingsModal } from './ProviderSettingsModal';
import {
  getDefaultProviderConfig,
  loadProviderConfig,
  saveProviderConfig,
  type ProviderConfig,
} from '@/lib/providers';
import { checkDshHealth } from '@/lib/dshClient';

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
}

export function WorkspaceShell() {
  const [providerConfig, setProviderConfig] = useState<ProviderConfig>(
    getDefaultProviderConfig
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dshConnected, setDshConnected] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'Vishwakarma Phase 0 workspace is ready. Configure your AI provider in the top bar and start talking—the right canvas will automatically select and morph the right SVG surface.',
    },
  ]);

  useEffect(() => {
    setProviderConfig(loadProviderConfig());
    checkDshHealth().then((status) => setDshConnected(status.connected));
  }, []);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setInput('');
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
      {
        id: `a-${Date.now() + 1}`,
        role: 'ai',
        text: 'Phase 0 shell captured your prompt. Phase 1 & 2 will wire @chenglou/pretext, elkjs, and the DeepSeek Harness update_canvas stream here.',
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
    a.download = 'vishwakarma-canvas.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const turnCount = Math.floor(messages.length / 2);

  return (
    <div className="min-h-screen flex flex-col">
      <TopHeaderBar
        activeSurface="graph"
        turnLabel={`Turn ${turnCount}/${turnCount}`}
        providerConfig={providerConfig}
        dshConnected={dshConnected}
        onOpenProviders={() => setSettingsOpen(true)}
        onExportSvg={handleExportSvg}
      />

      <main className="flex-1 px-4 pb-4 pt-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* Left Pane (38% -> 4/5 cols): Tethered Chat */}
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
                Messages link directly to live SVG nodes
              </p>
            </div>
            <span
              className="px-2.5 py-1 text-[11px] font-mono font-medium m3-pill"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              phase-0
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
                  className="px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed"
                  style={
                    msg.role === 'user'
                      ? { background: 'var(--tonal)', color: 'var(--espresso)' }
                      : { color: 'var(--espresso)' }
                  }
                >
                  {msg.text}
                </div>
              </div>
            ))}
          </div>

          {/* Floating Google-Style Pill Composer */}
          <div className="p-3.5 pt-2">
            <form
              onSubmit={handleSend}
              className="flex items-center gap-2 px-3.5 py-2 m3-pill"
              style={{
                background: 'var(--backdrop)',
                border: '1.5px solid rgba(113, 54, 0, 0.22)',
              }}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Vishwakarma to draft or reshape the canvas..."
                className="flex-1 bg-transparent text-sm outline-none text-espresso"
              />
              <button
                type="submit"
                className="w-8 h-8 m3-pill flex items-center justify-center shrink-0 transition-transform active:scale-95"
                style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                aria-label="Send message"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </section>

        {/* Right Pane (62% -> 7/8 cols): Living Pure-SVG Canvas */}
        <section
          className="lg:col-span-7 xl:col-span-8 dot-grid m3-card relative flex flex-col overflow-hidden min-h-[520px]"
          style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
        >
          <div className="flex-1 w-full flex items-center justify-center p-6">
            <svg
              id="vishwakarma-canvas-svg"
              viewBox="0 0 640 320"
              className="w-full max-w-[680px] h-auto"
            >
              <rect
                x="150"
                y="95"
                width="340"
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
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fill="#C05800"
              >
                Phase 0 Ready · Next: @chenglou/pretext + elkjs
              </text>
            </svg>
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
                Chocolate Truffle Material 3 Shell · Pure SVG Stage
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
