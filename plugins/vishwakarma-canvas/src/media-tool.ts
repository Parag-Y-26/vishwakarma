import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools';

const WIKIMEDIA_API = 'https://commons.wikimedia.org/w/api.php';
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);

export interface VisualMediaHit {
  title: string;
  thumbnailUrl: string;
  url: string;
  mime: string;
  license: string;
}

function stripHtml(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Native dsh tool allowing the agent to fetch real, verified HTTPS image/diagram URLs
 * from Wikimedia Commons (zero API key required) for `node.visual = { type: "image", url }`.
 */
export function createSearchVisualMediaTool() {
  return defineTool({
    name: 'search_visual_media',
    description:
      'Search Wikimedia Commons for real, open-license photographs and diagrams (zero API key). Returns verified HTTPS thumbnailUrl values you can pass directly into `update_canvas` node `visual: { type: "image", url }`.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: {
          type: 'string',
          minLength: 2,
          description: 'Concise visual search query (e.g. "bauxite ore", "Hall-Heroult electrolysis cell", "aluminium ingots").',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of image results to return (1-8, default 4).',
        },
      },
      required: ['query'],
    },
    async execute(rawArgs, { signal }) {
      const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as {
        query?: unknown;
        limit?: unknown;
      };
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (query.length < 2 || query.length > 120) {
        throw new ToolArgsError('query must be a string between 2 and 120 characters');
      }
      const limitRaw = typeof args.limit === 'number' && Number.isFinite(args.limit) ? args.limit : 4;
      const limit = Math.min(8, Math.max(1, Math.round(limitRaw)));

      const params = new URLSearchParams({
        action: 'query',
        generator: 'search',
        gsrsearch: `${query} filetype:bitmap|drawing`,
        gsrnamespace: '6',
        gsrlimit: String(limit),
        prop: 'imageinfo',
        iiprop: 'url|mime|extmetadata',
        iiurlwidth: '480',
        format: 'json',
      });

      const res = await fetch(`${WIKIMEDIA_API}?${params.toString()}`, {
        headers: {
          'User-Agent': 'VishwakarmaCanvas/1.0 (https://github.com/Parag-Y-26/vishwakarma)',
        },
        signal: signal ?? AbortSignal.timeout(8_000),
      });

      if (!res.ok) {
        return JSON.stringify({ query, items: [], error: `HTTP ${res.status}` });
      }

      const data = (await res.json()) as {
        query?: {
          pages?: Record<
            string,
            {
              title?: string;
              imageinfo?: Array<{
                url?: string;
                thumburl?: string;
                mime?: string;
                extmetadata?: { LicenseShortName?: { value?: string } };
              }>;
            }
          >;
        };
      };

      const items: VisualMediaHit[] = [];
      for (const page of Object.values(data.query?.pages ?? {})) {
        const info = page.imageinfo?.[0];
        if (!info?.url || !info.mime || !ALLOWED_MIMES.has(info.mime)) continue;
        if (!info.url.startsWith('https://')) continue;
        const thumbnailUrl =
          info.thumburl && info.thumburl.startsWith('https://') ? info.thumburl : info.url;
        items.push({
          title: (page.title ?? '').replace(/^File:/i, ''),
          thumbnailUrl,
          url: info.url,
          mime: info.mime,
          license: stripHtml(info.extmetadata?.LicenseShortName?.value) || 'Open License',
        });
      }

      return JSON.stringify({ query, items });
    },
  });
}
