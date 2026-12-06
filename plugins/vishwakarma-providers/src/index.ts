import type { Context } from '@deepseek-ai/cordis';
import { Config as ConfigSchema, configurableProviders, resolveProfiles } from './config.ts';
import type { Config as ConfigDefinition } from './config.ts';
import { VercelAiSdkAdapter } from './adapter.ts';
import { discoverModels } from './discovery.ts';

export const name = 'vishwakarma-providers';
export const inject = ['llm'];

/** Provider plugin configuration. */
export interface Config extends ConfigDefinition {}
export const Config = ConfigSchema;

/** Register all configured Vercel provider routes and discovery with DSH. */
export function apply(ctx: Context, config: Config = {}): void {
  const profiles = resolveProfiles(config);
  const adapter = new VercelAiSdkAdapter(ctx, () => profiles);
  const routes = [...profiles.keys()];
  ctx.effect(function* () {
    if (routes.length > 0) yield ctx.llm.registerAdapter(routes, adapter);
    yield ctx.llm.registerConfigurableProviders(configurableProviders(profiles, name));
    yield ctx.llm.registerModelDiscovery(name, (request, signal) => {
      return discoverModels(ctx, () => profiles, request, signal);
    });
  });
}
