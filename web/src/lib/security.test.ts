import { describe, expect, it } from 'vitest';
import { isSafeImageUrl, sanitizeInlineSvg } from './nodeVisuals';
import { trimToLastCompleteSvgElement } from './universalSvgPrompt';

describe('Security: SVG sanitization (XSS prevention)', () => {
  const maliciousPayloads = [
    '<script>alert(1)</script>',
    '<rect width="10" height="10" onload="alert(1)"/>',
    '<rect/onload=alert(1) width="10" height="10"/>',
    '<svg/onload=alert(1)><path d="M0 0"/></svg>',
    '<foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><script>alert(1)</script></body></foreignObject>',
    '<style>@import url(https://evil.example/x.css);</style><rect width="10" height="10"/>',
    '<animate onbegin="alert(1)" attributeName="x" from="0" to="10"/>',
    '<set attributeName="onmouseover" to="alert(1)"/>',
    '<a href="javascript:alert(1)"><rect width="10" height="10"/></a>',
    '<a xlink:href="javascript:alert(1)"><rect width="10" height="10"/></a>',
    '<use href="data:image/svg+xml;base64,PHN2Zz4="/>',
    '<image href="https://tracker.evil.example/pixel.png" width="10" height="10"/>',
    '<feImage href="https://evil.example/leak.png"/>',
    '<iframe src="https://evil.example"></iframe>',
    '<rect style="background:url(https://evil.example/leak)" width="10" height="10"/>',
  ];

  for (const payload of maliciousPayloads) {
    it(`blocks malicious SVG payload: ${payload.slice(0, 48)}`, () => {
      expect(sanitizeInlineSvg(payload)).toBeNull();
    });
  }

  it('allows clean pure-SVG vector illustrations', () => {
    const safe =
      '<svg viewBox="0 0 80 48"><g><rect x="4" y="4" width="72" height="40" rx="6" fill="#FDFBD4"/><path d="M10 30 L40 10 L70 30 Z" fill="#C05800"/></g></svg>';
    const result = sanitizeInlineSvg(safe);
    expect(result).toContain('<path d="M10 30 L40 10 L70 30 Z"');
    expect(result).not.toContain('<svg');
  });

  it('rejects oversized SVG payloads (>8000 chars)', () => {
    const huge = `<path d="M0 0 ${'L10 10 '.repeat(1200)}"/>`;
    expect(sanitizeInlineSvg(huge)).toBeNull();
  });
});

describe('Security: Image URL validation (SSRF prevention)', () => {
  const blockedUrls = [
    'http://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'https://localhost/secret.png',
    'https://127.0.0.1/secret.png',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.1/internal.png',
    'https://172.16.0.5/internal.png',
    'https://192.168.1.1/router.png',
    'https://[::1]/loopback.png',
    'https://user:pass@upload.wikimedia.org/img.png',
    'https://upload.wikimedia.org:8443/img.png',
    'https://service.internal/img.png',
    'https://printer.local/img.png',
    'https://2130706433/decimal-ip.png',
  ];

  for (const url of blockedUrls) {
    it(`blocks unsafe image URL: ${url}`, () => {
      expect(isSafeImageUrl(url)).toBe(false);
    });
  }

  it('allows valid public HTTPS Wikimedia Commons URLs', () => {
    expect(
      isSafeImageUrl('https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Bauxite.jpg/480px-Bauxite.jpg'),
    ).toBe(true);
  });
});

describe('Security & integrity: Multi-take SVG trimmer', () => {
  it('strips incomplete trailing tags cleanly without leaving broken XML', () => {
    const truncated = '<svg viewBox="0 0 2048 2048"><g id="bg"><rect width="2048" height="2048"/></g><path d="M12 34';
    expect(trimToLastCompleteSvgElement(truncated)).toBe(
      '<svg viewBox="0 0 2048 2048"><g id="bg"><rect width="2048" height="2048"/></g>',
    );
  });
});
