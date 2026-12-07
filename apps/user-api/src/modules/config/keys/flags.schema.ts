import * as z from 'zod';

/** `flags` key: client feature flags, `snake_case` name → on/off. */
export const flagsSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, 'flag names are snake_case'),
  z.boolean(),
);
