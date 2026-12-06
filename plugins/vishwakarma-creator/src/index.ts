import { z } from 'zod';

/**
 * Vishwakarma Creator Mode Cordis Plugin (Phase 4)
 * Allows users to prompt DeepSeek Harness (`packages/extensions/`) to define and
 * hot-mount custom pure-SVG surface templates at runtime with strict safety validation.
 */

const UNSAFE_SVG_PATTERN = /<\s*(script|foreignObject|iframe)\b|\son[a-z]+\s*=|javascript:/i;

export const CustomSurfaceDefinitionSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z][a-z0-9-]{2,31}$/, 'Surface ID must be lowercase kebab-case (3-32 chars)'),
  title: z.string().min(2).max(60),
  description: z.string().min(4).max(240),
  layoutEngine: z.enum(['elk', 'force', 'grid']).default('elk'),
  triggerKeywords: z.array(z.string().min(2).max(32)).min(1).max(12),
  accentColor: z
    .enum(['#38240D', '#713600', '#C05800'])
    .default('#C05800'),
  svgTemplate: z
    .string()
    .min(10)
    .max(20_000)
    .refine((tpl) => tpl.includes('<svg') && tpl.includes('</svg>'), 'Template must contain valid <svg>...</svg>')
    .refine((tpl) => !UNSAFE_SVG_PATTERN.test(tpl), 'Template cannot include scripts, foreignObject, or inline event handlers'),
});

export type CustomSurfaceDefinition = z.infer<typeof CustomSurfaceDefinitionSchema>;

export interface CreatorRegistry {
  register(raw: unknown): CustomSurfaceDefinition;
  unregister(id: string): boolean;
  list(): CustomSurfaceDefinition[];
  get(id: string): CustomSurfaceDefinition | undefined;
}

export function createCustomSurfaceRegistry(): CreatorRegistry {
  const surfaces = new Map<string, CustomSurfaceDefinition>();
  return {
    register(raw: unknown) {
      const validated = CustomSurfaceDefinitionSchema.parse(raw);
      surfaces.set(validated.id, validated);
      return validated;
    },
    unregister(id: string) {
      return surfaces.delete(id);
    },
    list() {
      return Array.from(surfaces.values());
    },
    get(id: string) {
      return surfaces.get(id);
    },
  };
}

export const name = 'vishwakarma-creator';

export function apply(ctx: {
  effect?: (fn: () => () => void) => void;
  on?: (event: string, listener: (...args: unknown[]) => unknown) => () => void;
}) {
  const registry = createCustomSurfaceRegistry();

  ctx.effect?.(() => {
    const disposeRegister = ctx.on?.('creator/register-surface', (payload: unknown) => {
      return registry.register(payload);
    });
    const disposeUnregister = ctx.on?.('creator/unregister-surface', (id: unknown) => {
      return typeof id === 'string' ? registry.unregister(id) : false;
    });
    const disposeList = ctx.on?.('creator/list-surfaces', () => registry.list());

    return () => {
      disposeRegister?.();
      disposeUnregister?.();
      disposeList?.();
    };
  });

  return registry;
}
