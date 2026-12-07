import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Marks a route as skipping JWT auth (read by {@link AuthGuard}). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
