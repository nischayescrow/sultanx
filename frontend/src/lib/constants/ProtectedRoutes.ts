import { NAV_ITEMS } from "../navigation/nav.config";

/** Admin routes that require an authenticated session (every menu page). */
export const ProtectedRoutes: readonly string[] = NAV_ITEMS.map((item) => item.to);

/** Public auth pages (no session required). */
export const AuthRoutes = ["/", "/signup"] as const;

export type AuthRoute = (typeof AuthRoutes)[number];

export const isProtectedRoute = (pathname: string): boolean =>
  ProtectedRoutes.includes(pathname);

export const isAuthRoute = (pathname: string): boolean =>
  (AuthRoutes as readonly string[]).includes(pathname);
