import { describe, expect, it } from 'vitest';
import { APICallError } from '@ai-sdk/provider';
import { TimeoutReason } from '@deepseek-ai/dsh-timeout';
import { failureFromError, STREAM_IDLE_TIMEOUT_CODE } from './errors.ts';

describe('provider error normalization', () => {
  it('maps HTTP rate limits and response metadata without request bodies', () => {
    const error = new APICallError({
      message: 'Too many requests',
      url: 'https://example.test/chat',
      requestBodyValues: { authorization: 'never expose' },
      statusCode: 429,
      responseHeaders: { 'x-request-id': 'req-1', 'retry-after-ms': '1250' },
    });
    expect(failureFromError(error)).toMatchObject({
      code: 'RATE_LIMIT',
      status: 429,
      providerRetryAfterMs: 1250,
      requestId: 'req-1',
    });
    expect(JSON.stringify(failureFromError(error))).not.toContain('never expose');
  });

  it('distinguishes caller aborts from idle deadlines', () => {
    const abort = new AbortController();
    abort.abort(new Error('user cancelled'));
    expect(failureFromError(new Error('ignored'), abort.signal).code).toBe('ABORTED');

    const timeout = new AbortController();
    timeout.abort(new TimeoutReason(STREAM_IDLE_TIMEOUT_CODE, 10));
    expect(failureFromError(new Error('ignored'), timeout.signal).code).toBe('TIMEOUT');
  });
});
