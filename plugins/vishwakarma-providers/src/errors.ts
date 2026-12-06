import { APICallError } from '@ai-sdk/provider';
import { brandString } from '@deepseek-ai/dsh-brand';
import { errorChain, isContextWindowExceededError, isQuotaExceededError, LlmError } from '@deepseek-ai/dsh-llm';
import type { LlmFailure, ProviderRequestId } from '@deepseek-ai/dsh-llm';
import { timeoutOf } from '@deepseek-ai/dsh-timeout';

export const STREAM_IDLE_TIMEOUT_CODE = 'VISHWAKARMA_STREAM_IDLE_TIMEOUT';

function retryAfterMs(headers: Readonly<Record<string, string>>): number | undefined {
  const normalized = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  const milliseconds = Number.parseFloat(normalized['retry-after-ms'] ?? '');
  if (Number.isFinite(milliseconds) && milliseconds > 0) return milliseconds;
  const retryAfter = normalized['retry-after'];
  if (!retryAfter) return undefined;
  const seconds = Number.parseFloat(retryAfter);
  const delay = Number.isNaN(seconds) ? Date.parse(retryAfter) - Date.now() : seconds * 1000;
  return Number.isFinite(delay) && delay > 0 ? delay : undefined;
}

function requestFacts(error: APICallError): Pick<LlmFailure, 'status' | 'providerRetryAfterMs' | 'requestId'> {
  const headers = Object.fromEntries(Object.entries(error.responseHeaders ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
  const requestId = headers['request-id'] ?? headers['x-request-id'] ?? headers['x-amzn-requestid'];
  return {
    ...error.statusCode !== undefined ? { status: error.statusCode } : {},
    ...retryAfterMs(headers) !== undefined ? { providerRetryAfterMs: retryAfterMs(headers) } : {},
    ...requestId ? { requestId: brandString<ProviderRequestId>(requestId) } : {},
  };
}

function codeFor(error: APICallError): string {
  const message = error.message;
  if (isContextWindowExceededError(message)) return 'CONTEXT_WINDOW_EXCEEDED';
  if (isQuotaExceededError(message)) return 'QUOTA';
  switch (error.statusCode) {
    case 401:
    case 403:
      return 'AUTH';
    case 408:
      return 'TIMEOUT';
    case 429:
      return 'RATE_LIMIT';
    case 400:
    case 404:
    case 413:
    case 422:
      return 'INVALID_REQUEST';
    default:
      if (error.statusCode !== undefined && error.statusCode >= 500) return 'SERVER';
      return error.isRetryable ? 'TRANSPORT' : 'UNKNOWN';
  }
}

/** Normalize provider, timeout, and cancellation failures without request bodies. */
export function failureFromError(error: unknown, signal?: AbortSignal): LlmFailure {
  const timeout = signal ? timeoutOf(signal, STREAM_IDLE_TIMEOUT_CODE) : undefined;
  if (timeout) return { message: timeout.message, code: 'TIMEOUT' };
  if (signal?.aborted) return { message: 'Provider request was aborted', code: 'ABORTED' };
  if (error instanceof LlmError) return error.failure;
  if (APICallError.isInstance(error)) {
    return {
      message: error.message,
      code: codeFor(error),
      ...requestFacts(error),
    };
  }
  const message = errorChain(error);
  return {
    message,
    code: isContextWindowExceededError(message) ? 'CONTEXT_WINDOW_EXCEEDED' : 'TRANSPORT',
  };
}

/** Preserve existing LlmError instances and wrap all other provider failures. */
export function asLlmError(error: unknown, signal?: AbortSignal): LlmError {
  if (error instanceof LlmError) return error;
  return LlmError.fromFailure(failureFromError(error, signal), { cause: error });
}
