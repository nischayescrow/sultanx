/** Admin routes that require an authenticated session. */
export const ProtectedRoutes = [
  "/dashboard",
  "/achievement",
  "/asset-data",
  "/cars",
  "/client-config",
  "/custom-room",
  "/daily-reward",
  "/feedback-question",
  "/game-data",
  "/gamemodes",
  "/playerlevels",
  "/playerranks",
  "/score-config",
  "/rank-config",
  "/challenges",
  "/car-grab-config",
  "/missions",
  "/store",
  "/user-feedback",
  "/users",
  "/push-notifications",
  "/push-notifications/templates",
  "/push-notifications/review",
  "/crews",
  "/crew-config",
] as const;

/** Public auth pages (no session required). */
export const AuthRoutes = ["/", "/signup"] as const;

export type ProtectedRoute = (typeof ProtectedRoutes)[number];
export type AuthRoute = (typeof AuthRoutes)[number];

export const isProtectedRoute = (pathname: string): boolean =>
  (ProtectedRoutes as readonly string[]).includes(pathname);

export const isAuthRoute = (pathname: string): boolean =>
  (AuthRoutes as readonly string[]).includes(pathname);
