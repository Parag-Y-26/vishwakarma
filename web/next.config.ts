import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const WEB_ROOT = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(WEB_ROOT, '..');

// Dev runs on webpack, not Turbopack. Turbopack only externalizes a server
// dependency when its *resolved* path still sits under a `node_modules`
// directory (its externalize plugin is gated on the `**/node_modules/**` glob).
// The `link:`-ed harness packages resolve to `harness/packages/...`, so
// Turbopack bundles them and their `new URL('./worker.ts', import.meta.url)`
// lookups fail to resolve, 500-ing every /api/dsh route. Webpack externalizes
// them by bare package name, which is why the harness runtime works there.
// Do not add `--turbopack` to the dev script without re-testing /api/dsh/health.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: PROJECT_ROOT,
  turbopack: {
    root: PROJECT_ROOT,
  },
  serverExternalPackages: [
    '@deepseek-ai/cordis',
    '@deepseek-ai/dsh',
    '@deepseek-ai/dsh-credentials',
    '@deepseek-ai/dsh-credentials-local',
    '@deepseek-ai/dsh-sdk-client',
    '@deepseek-ai/dsh-session',
    '@deepseek-ai/dsh-session-data',
    '@deepseek-ai/dsh-session-data-persisted',
    '@deepseek-ai/dsh-session-persistence',
    '@deepseek-ai/dsh-session-persistence-jsonl',
  ],
  webpack: (config, { isServer }) => {
    if (isServer) {
      const existing = config.externals;
      const baseExternals = Array.isArray(existing)
        ? existing
        : existing
          ? [existing]
          : [];
      config.externals = [
        ...baseExternals,
        (
          { request }: { request?: string },
          callback: (err?: Error | null, result?: string) => void,
        ) => {
          if (request && request.startsWith('@deepseek-ai/')) {
            callback(null, `commonjs ${request}`);
            return;
          }
          callback();
        },
      ];
    }
    return config;
  },
};

export default nextConfig;
