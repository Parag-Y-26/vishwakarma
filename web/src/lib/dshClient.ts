import type { ProviderConfig } from './providers';

const DEFAULT_DSH_URL = process.env.NEXT_PUBLIC_DSH_URL ?? 'http://127.0.0.1:3080';

export interface DshHealthStatus {
  connected: boolean;
  endpoint: string;
}

export async function checkDshHealth(): Promise<DshHealthStatus> {
  try {
    const res = await fetch(`${DEFAULT_DSH_URL}/api/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(2000),
    });
    return { connected: res.ok, endpoint: DEFAULT_DSH_URL };
  } catch {
    return { connected: false, endpoint: DEFAULT_DSH_URL };
  }
}

export async function syncProviderToDsh(config: ProviderConfig): Promise<boolean> {
  try {
    const res = await fetch(`${DEFAULT_DSH_URL}/api/settings/provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    });
    return res.ok;
  } catch {
    // Falls back gracefully to local browser storage until dsh server is running
    return false;
  }
}
