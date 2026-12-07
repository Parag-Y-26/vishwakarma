import { describe, expect, it } from 'vitest';
import {
  buildUniversalSvgMessages,
  isBaiduUnlimitedSvgModel,
  trimToLastCompleteSvgElement,
} from './universalSvgPrompt';

const SAMPLE_DATA_URL = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

describe('universalSvgPrompt', () => {
  it('detects baidu/Unlimited-SVG vs general VLMs', () => {
    expect(isBaiduUnlimitedSvgModel('baidu/Unlimited-SVG')).toBe(true);
    expect(isBaiduUnlimitedSvgModel('Unlimited-SVG')).toBe(true);
    expect(isBaiduUnlimitedSvgModel('openai/gpt-4o')).toBe(false);
    expect(isBaiduUnlimitedSvgModel('nvidia/nemotron-3-ultra-550b-a55b')).toBe(false);
  });

  it('preserves native <image> SVG: prompt for baidu/Unlimited-SVG', () => {
    const messages = buildUniversalSvgMessages({
      preparedImageDataUrl: SAMPLE_DATA_URL,
      imageMode: 'diagram',
      model: 'baidu/Unlimited-SVG',
    });
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    expect(JSON.stringify(messages[0].content)).toContain('<image> SVG:');
  });

  it('builds structured 2048x2048 layered SVG prompt for general vision models', () => {
    const messages = buildUniversalSvgMessages({
      preparedImageDataUrl: SAMPLE_DATA_URL,
      imageMode: 'diagram',
      model: 'openai/gpt-4o',
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(String(messages[0].content)).toContain('viewBox="0 0 2048 2048"');
    expect(String(messages[0].content)).toContain('layer-background');
  });

  it('trims truncated trailing tags and appends assistant continuation for multi-take SVG', () => {
    const truncated = '<svg viewBox="0 0 2048 2048"><g id="bg"><rect width="2048" height="2048"/></g><path d="M10 20 C30';
    const trimmed = trimToLastCompleteSvgElement(truncated);
    expect(trimmed).toBe('<svg viewBox="0 0 2048 2048"><g id="bg"><rect width="2048" height="2048"/></g>');

    const messages = buildUniversalSvgMessages({
      preparedImageDataUrl: SAMPLE_DATA_URL,
      imageMode: 'photo',
      model: 'qwen/qwen2.5-vl-72b-instruct',
      partialSvg: truncated,
      takeIndex: 2,
    });
    expect(messages).toHaveLength(3);
    expect(messages[2].role).toBe('assistant');
    expect(messages[2].content).toBe(trimmed);
  });
});
