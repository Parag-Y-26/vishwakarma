import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
