'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  Server,
  X,
} from 'lucide-react';
import {
  PROVIDER_PRESETS,
  type ProviderConfig,
  type ProviderId,
} from '@/lib/providers';
import {
  fetchDshModels,
  syncProviderToDsh,
  type DshDiscoveredModel,
} from '@/lib/dshClient';
import { ModelSelectMenu } from './ModelSelectMenu';

interface UnlimitedSvgHealthState {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface ProviderSaveMeta {
  configuredProviders?: Partial<Record<ProviderId, boolean>>;
  hasActiveApiKey?: boolean;
}

interface ProviderSettingsModalProps {
  open: boolean;
  config: ProviderConfig;
  configuredProviders?: Partial<Record<ProviderId, boolean>>;
  onClose: () => void;
  onSave: (next: ProviderConfig, meta?: ProviderSaveMeta) => void;
}

export function ProviderSettingsModal({
  open,
  config,
  configuredProviders,
  onClose,
  onSave,
}: ProviderSettingsModalProps) {
  const [draft, setDraft] = useState<ProviderConfig>(config);
  const [saving, setSaving] = useState(false);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [testingSvg, setTestingSvg] = useState(false);
  const [svgHealth, setSvgHealth] = useState<UnlimitedSvgHealthState | null>(null);
  const [fetchedModels, setFetchedModels] = useState<DshDiscoveredModel[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const testAbortRef = useRef<AbortController | null>(null);
  const modelsAbortRef = useRef<AbortController | null>(null);

  const loadModelsFromApi = async (
    providerId: ProviderId,
    baseUrl: string,
    apiKey: string,
  ) => {
    const trimmedUrl = baseUrl.trim();
    if (!trimmedUrl) {
      setFetchedModels([]);
      setModelsError('Enter a Base URL to fetch models.');
      return;
    }

    modelsAbortRef.current?.abort();
    const controller = new AbortController();
    modelsAbortRef.current = controller;
    setLoadingModels(true);
    setModelsError(null);

    try {
      const result = await fetchDshModels(
        { providerId, baseUrl: trimmedUrl, apiKey },
        controller.signal,
      );
      if (controller.signal.aborted) return;

      if (result.ok) {
        setFetchedModels(result.models);
        setModelsError(null);
        setDraft((prev) => {
          if (prev.providerId !== providerId) return prev;
          if ((!prev.modelId || prev.modelId === 'your-model-id') && result.models[0]) {
            return { ...prev, modelId: result.models[0].id };
          }
          return prev;
        });
      } else {
        setFetchedModels([]);
        setModelsError(result.error ?? 'Unable to fetch models from API');
      }
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        return;
      }
      setFetchedModels([]);
      setModelsError(error instanceof Error ? error.message : 'Unable to fetch models from API');
    } finally {
      if (modelsAbortRef.current === controller) {
        modelsAbortRef.current = null;
        setLoadingModels(false);
      }
    }
  };

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(config);
      setSyncWarning(null);
      setSvgHealth(null);
      setTestingSvg(false);
      void loadModelsFromApi(config.providerId, config.baseUrl, config.apiKey);
    }
    if (!open && wasOpenRef.current) {
      testAbortRef.current?.abort();
      testAbortRef.current = null;
      modelsAbortRef.current?.abort();
      modelsAbortRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
      modelsAbortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const activePreset =
    PROVIDER_PRESETS.find((p) => p.id === draft.providerId) ?? PROVIDER_PRESETS[0];
  const hasSavedKeyForDraft = Boolean(configuredProviders?.[draft.providerId]);

  const handleSelectProvider = (id: ProviderId) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      providerId: id,
      baseUrl: preset.defaultBaseUrl,
      modelId: preset.defaultModel,
    }));
    void loadModelsFromApi(id, preset.defaultBaseUrl, '');
  };

  const handleTestUnlimitedSvg = async () => {
    const endpoint = draft.unlimitedSvg.endpoint.trim();
    if (!endpoint) {
      setSvgHealth({
        ok: false,
        models: [],
        error: 'Enter a vLLM / Cloudflare Tunnel URL first',
      });
      return;
    }

    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTestingSvg(true);
    setSvgHealth(null);

    try {
      const res = await fetch('/api/unlimited-svg/health', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          endpoint,
          ...(draft.unlimitedSvg.apiKey.trim()
            ? { apiKey: draft.unlimitedSvg.apiKey.trim() }
            : {}),
        }),
      });
      const payload = (await res.json()) as UnlimitedSvgHealthState;
      if (controller.signal.aborted) return;
      setSvgHealth({
        ok: Boolean(payload.ok),
        models: Array.isArray(payload.models) ? payload.models : [],
        ...(payload.error ? { error: payload.error } : {}),
      });
    } catch (error) {
      if (controller.signal.aborted) return;
      setSvgHealth({
        ok: false,
        models: [],
        error: error instanceof Error ? error.message : 'Health check failed',
      });
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
        setTestingSvg(false);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncWarning(null);
    const normalized: ProviderConfig = {
      ...draft,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      modelId: draft.modelId.trim(),
      unlimitedSvg: {
        ...draft.unlimitedSvg,
        endpoint: draft.unlimitedSvg.endpoint.trim(),
      },
    };
    if (!normalized.modelId) {
      setSyncWarning('Select or enter a model from the menu before saving.');
      return;
    }
    setSaving(true);
    const result = await syncProviderToDsh(normalized);
    onSave(
      result.synced ? { ...normalized, apiKey: '' } : normalized,
      result.synced
        ? {
            configuredProviders: result.configuredProviders,
            hasActiveApiKey: result.hasActiveApiKey,
          }
        : undefined,
    );
    setSaving(false);

    if (result.synced) {
      onClose();
      return;
    }
    setSyncWarning(
      result.error ??
        'dsh is offline. Preferences (including Unlimited-SVG endpoint) were saved on this device; the API key remains only in this tab and was not synced.',
    );
  };

  const connectedModel =
    svgHealth?.models.find((m) => m.toLowerCase().includes('unlimited-svg')) ??
    svgHealth?.models[0] ??
    'baidu/Unlimited-SVG';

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
                onBlur={() => void loadModelsFromApi(draft.providerId, draft.baseUrl, draft.apiKey)}
                className="w-full px-3.5 py-2 text-xs font-mono rounded-2xl outline-none"
                style={{
                  background: 'var(--backdrop)',
                  border: '1px solid rgba(113, 54, 0, 0.2)',
                  color: 'var(--espresso)',
                }}
              />
            </div>

            <ModelSelectMenu
              value={draft.modelId}
              models={fetchedModels}
              loading={loadingModels}
              error={modelsError}
              fallbackModel={activePreset.defaultModel}
              onChange={(modelId) => setDraft((prev) => ({ ...prev, modelId }))}
              onRefresh={() => void loadModelsFromApi(draft.providerId, draft.baseUrl, draft.apiKey)}
            />

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-cocoa">API Key</label>
                {hasSavedKeyForDraft && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold m3-pill"
                    style={{
                      background: 'rgba(22, 163, 74, 0.12)',
                      color: '#15803D',
                    }}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Saved in dsh
                  </span>
                )}
              </div>
              <input
                type="password"
                value={draft.apiKey}
                placeholder={
                  hasSavedKeyForDraft
                    ? 'Saved — leave blank to keep existing key'
                    : activePreset.keyPlaceholder
                }
                onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                onBlur={() => {
                  if (draft.apiKey.trim()) {
                    void loadModelsFromApi(draft.providerId, draft.baseUrl, draft.apiKey);
                  }
                }}
                className="w-full px-3.5 py-2 text-xs font-mono rounded-2xl outline-none"
                style={{
                  background: 'var(--backdrop)',
                  border: '1px solid rgba(113, 54, 0, 0.2)',
                  color: 'var(--espresso)',
                }}
              />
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
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-cocoa mb-1">
                    vLLM / SGLang Endpoint
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      placeholder="https://<id>.trycloudflare.com/v1"
                      value={draft.unlimitedSvg.endpoint}
                      onChange={(e) => {
                        setSvgHealth(null);
                        setDraft({
                          ...draft,
                          unlimitedSvg: { ...draft.unlimitedSvg, endpoint: e.target.value },
                        });
                      }}
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-xl outline-none bg-white"
                      style={{ border: '1px solid rgba(113, 54, 0, 0.18)', color: 'var(--espresso)' }}
                    />
                    <button
                      type="button"
                      onClick={handleTestUnlimitedSvg}
                      disabled={testingSvg}
                      className="px-3 py-1.5 text-[11px] font-semibold m3-pill shrink-0 inline-flex items-center gap-1.5 transition-opacity hover:opacity-90 disabled:opacity-60"
                      style={{ background: 'var(--espresso)', color: 'var(--cream)' }}
                    >
                      {testingSvg && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>{testingSvg ? 'Testing…' : 'Test Connection'}</span>
                    </button>
                  </div>
                </div>

                {svgHealth && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      role="status"
                      title={svgHealth.error}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium m3-pill"
                      style={
                        svgHealth.ok
                          ? {
                              background: 'rgba(22, 163, 74, 0.12)',
                              color: '#15803D',
                              border: '1px solid rgba(22, 163, 74, 0.28)',
                            }
                          : {
                              background: 'var(--amber-soft)',
                              color: 'var(--amber)',
                              border: '1px solid rgba(192, 88, 0, 0.28)',
                            }
                      }
                    >
                      {svgHealth.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {svgHealth.ok
                          ? `Connected: ${connectedModel}`
                          : 'Offline — run scripts/kaggle_unlimited_svg.py on Kaggle'}
                      </span>
                    </span>
                    {!svgHealth.ok && svgHealth.error && (
                      <span className="text-[11px] font-mono text-cocoa truncate max-w-full">
                        {svgHealth.error}
                      </span>
                    )}
                  </div>
                )}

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
