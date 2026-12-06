'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Check, Server, Image as ImageIcon } from 'lucide-react';
import {
  PROVIDER_PRESETS,
  type ProviderConfig,
  type ProviderId,
} from '@/lib/providers';
import { syncProviderToDsh } from '@/lib/dshClient';

interface ProviderSettingsModalProps {
  open: boolean;
  config: ProviderConfig;
  onClose: () => void;
  onSave: (next: ProviderConfig) => void;
}

export function ProviderSettingsModal({
  open,
  config,
  onClose,
  onSave,
}: ProviderSettingsModalProps) {
  const [draft, setDraft] = useState<ProviderConfig>(config);
  const [saving, setSaving] = useState(false);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(config);
      setSyncWarning(null);
    }
    wasOpenRef.current = open;
  }, [open, config]);

  if (!open) return null;

  const activePreset =
    PROVIDER_PRESETS.find((p) => p.id === draft.providerId) ?? PROVIDER_PRESETS[0];

  const handleSelectProvider = (id: ProviderId) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      providerId: id,
      baseUrl: preset.defaultBaseUrl,
      modelId: preset.defaultModel,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSyncWarning(null);
    const synced = await syncProviderToDsh(draft);
    onSave(synced ? { ...draft, apiKey: '' } : draft);
    setSaving(false);

    if (synced) {
      onClose();
      return;
    }
    setSyncWarning(
      'dsh is offline. Preferences were saved on this device; the API key remains only in this tab and was not synced.',
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{ background: 'rgba(56, 36, 13, 0.35)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="w-full max-w-lg bg-white m3-card p-6"
        style={{ border: '1px solid rgba(113, 54, 0, 0.14)' }}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-2xl flex items-center justify-center"
              style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}
            >
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-espresso">AI Provider Settings</h2>
              <p className="text-xs text-cocoa">
                Synced to DeepSeek Harness · Offline text LLMs parked for V2
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 m3-pill flex items-center justify-center hover:opacity-80"
            style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
            aria-label="Close provider settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Primary Chat LLM Pills */}
          <div className="flex flex-wrap gap-1.5">
            {PROVIDER_PRESETS.map((preset) => {
              const selected = draft.providerId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectProvider(preset.id)}
                  className="px-3 py-1.5 text-xs font-medium m3-pill transition-colors"
                  style={
                    selected
                      ? { background: 'var(--espresso)', color: 'var(--cream)' }
                      : { background: 'var(--tonal)', color: 'var(--espresso)' }
                  }
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-medium text-cocoa mb-1">Base URL</label>
              <input
                type="url"
                required
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                className="w-full px-3.5 py-2 text-xs font-mono rounded-2xl outline-none"
                style={{
                  background: 'var(--backdrop)',
                  border: '1px solid rgba(113, 54, 0, 0.2)',
                  color: 'var(--espresso)',
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-cocoa mb-1">Model ID</label>
                <input
                  type="text"
                  required
                  value={draft.modelId}
                  onChange={(e) => setDraft({ ...draft, modelId: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-2xl outline-none"
                  style={{
                    background: 'var(--backdrop)',
                    border: '1px solid rgba(113, 54, 0, 0.2)',
                    color: 'var(--espresso)',
                  }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-cocoa mb-1">API Key</label>
                <input
                  type="password"
                  value={draft.apiKey}
                  placeholder={activePreset.keyPlaceholder}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                  className="w-full px-3.5 py-2 text-xs font-mono rounded-2xl outline-none"
                  style={{
                    background: 'var(--backdrop)',
                    border: '1px solid rgba(113, 54, 0, 0.2)',
                    color: 'var(--espresso)',
                  }}
                />
              </div>
            </div>
          </div>

          {syncWarning && (
            <p role="alert" className="text-xs leading-relaxed text-amberInk">
              {syncWarning}
            </p>
          )}

          {/* Default On-Demand baidu/Unlimited-SVG Specialist */}
          <div
            className="p-3.5 rounded-2xl space-y-2.5"
            style={{ background: 'var(--tonal)', border: '1px solid rgba(113, 54, 0, 0.14)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-amberInk" />
                <div>
                  <div className="text-xs font-semibold text-espresso">
                    baidu/Unlimited-SVG (On-Demand Image Specialist)
                  </div>
                  <div className="text-[11px] text-cocoa">
                    Activates only when you upload an image in chat
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.unlimitedSvg.enabled}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    unlimitedSvg: { ...draft.unlimitedSvg, enabled: e.target.checked },
                  })
                }
                className="w-4 h-4 accent-[#C05800]"
              />
            </div>

            {draft.unlimitedSvg.enabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-cocoa mb-1">
                    vLLM / SGLang Endpoint
                  </label>
                  <input
                    type="url"
                    value={draft.unlimitedSvg.endpoint}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        unlimitedSvg: { ...draft.unlimitedSvg, endpoint: e.target.value },
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-xl outline-none bg-white"
                    style={{ border: '1px solid rgba(113, 54, 0, 0.18)', color: 'var(--espresso)' }}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-cocoa mb-1">
                    Default Trace Mode
                  </label>
                  <select
                    value={draft.unlimitedSvg.imageMode}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        unlimitedSvg: {
                          ...draft.unlimitedSvg,
                          imageMode: e.target.value as 'diagram' | 'photo',
                        },
                      })
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-xl outline-none bg-white"
                    style={{ border: '1px solid rgba(113, 54, 0, 0.18)', color: 'var(--espresso)' }}
                  >
                    <option value="diagram">Diagram / CAD (Temp 0.1)</option>
                    <option value="photo">Photo / Scene (Temp 0.6)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium m3-pill"
              style={{ background: 'var(--tonal)', color: 'var(--espresso)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-semibold m3-pill inline-flex items-center gap-1.5"
              style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Provider'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
