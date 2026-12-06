import { z } from 'zod';

/** Shared HTTP(S) endpoint validator for server-side Unlimited-SVG proxy routes. */
export const HttpEndpointSchema = z
  .string()
  .trim()
  .url()
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Endpoint must use http:// or https://');
