import { NextRequest, NextResponse } from 'next/server';

export interface MediaSearchItem {
  title: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  mime: string;
  attribution: string;
  license: string;
}

const WIKIMEDIA_API = 'https://commons.wikimedia.org/w/api.php';
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);

function stripHtml(value: string | undefined): string {
  if (!value) return '';
  return value.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * GET /api/media/search?q=<query>&limit=6
 * Free, zero-API-key open-license image & SVG diagram search via Wikimedia Commons.
 */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('q')?.trim() ?? '';
  const limitRaw = Number(request.nextUrl.searchParams.get('limit') ?? '6');
  const limit = Number.isFinite(limitRaw) ? Math.min(12, Math.max(1, Math.round(limitRaw))) : 6;

  if (query.length < 2 || query.length > 120) {
    return NextResponse.json(
      { error: 'Query parameter `q` must be between 2 and 120 characters.' },
      { status: 400 },
    );
  }

  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `${query} filetype:bitmap|drawing`,
    gsrnamespace: '6',
    gsrlimit: String(limit),
    prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata',
    iiurlwidth: '480',
    format: 'json',
    origin: '*',
  });

  try {
    const response = await fetch(`${WIKIMEDIA_API}?${params.toString()}`, {
      headers: {
        'User-Agent': 'VishwakarmaCanvas/1.0 (https://github.com/Parag-Y-26/vishwakarma)',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Wikimedia Commons returned HTTP ${response.status}` },
        { status: 502 },
      );
    }

    const data = (await response.json()) as {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              url?: string;
              thumburl?: string;
              width?: number;
              height?: number;
              mime?: string;
              extmetadata?: {
                Artist?: { value?: string };
                LicenseShortName?: { value?: string };
              };
            }>;
          }
        >;
      };
    };

    const pages = Object.values(data.query?.pages ?? {});
    const items: MediaSearchItem[] = [];

    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info?.url || !info.mime || !ALLOWED_MIMES.has(info.mime)) continue;
      if (!info.url.startsWith('https://')) continue;

      const thumb = info.thumburl && info.thumburl.startsWith('https://') ? info.thumburl : info.url;
      items.push({
        title: (page.title ?? '').replace(/^File:/i, ''),
        url: info.url,
        thumbnailUrl: thumb,
        width: info.width ?? 480,
        height: info.height ?? 320,
        mime: info.mime,
        attribution: stripHtml(info.extmetadata?.Artist?.value) || 'Wikimedia Commons',
        license: stripHtml(info.extmetadata?.LicenseShortName?.value) || 'Open License',
      });
    }

    return NextResponse.json({ query, items });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Media search failed';
    return NextResponse.json({ error: message.slice(0, 300) }, { status: 502 });
  }
}
