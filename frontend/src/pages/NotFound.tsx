import Button from "@mui/material/Button";
import { useSelector } from "react-redux";
import { Link, isRouteErrorResponse, useRouteError } from "react-router-dom";
import AuthLayout from "../components/layouts/AuthLayout";
import type { RootState } from "../store/store";
import { firstPathFor } from "../lib/navigation/nav.config";

/**
 * SX-83: unknown routes and route errors. Replaces React Router's raw
 * "Unexpected Application Error" page; needs no permission (not in
 * ProtectedRoutes), and links to the dashboard, or to sign-in when signed out.
 */
const NotFoundView = ({ error = false }: { error?: boolean }) => {
  const signedIn = useSelector((state: RootState) => !!state.user.access_token);
  const role = useSelector((state: RootState) => state.user.data?.role);
  return (
    <AuthLayout>
      <div className="myContainer flex-1 flex justify-end items-center py-10">
        <div className="w-full max-w-md">
          <div className="sx-pnl hi sx-auth-pnl flex flex-col gap-4">
            <div className="sx-brand" aria-label="SULTAN X Admin">
              <b>SULTAN X</b>
              <span>Admin</span>
            </div>
            <div className="flex flex-col gap-y-2">
              <h1 className="sx-h1">{error ? "Something went wrong" : "Page not found"}</h1>
              <p className="text-sm font-medium text-slate-600">
                {error
                  ? "This page could not be shown. Try again, or go back and open it from the menu."
                  : "There is no admin page at this address. Check the link, or open the page from the menu."}
              </p>
            </div>
            <Button fullWidth variant="contained" component={Link} to={signedIn ? firstPathFor(role) : "/"}>
              {signedIn ? "Back to dashboard" : "Go to sign in"}
            </Button>
          </div>
        </div>
      </div>
    </AuthLayout>
  );
};

/** Catch-all route (`path: "*"`). */
const NotFound = () => <NotFoundView />;

/** Router `errorElement`: a 404 response reads as not found, anything else as an error. */
export const RouteError = () => {
  const error = useRouteError();
  if (import.meta.env.DEV && !(isRouteErrorResponse(error) && error.status === 404)) {
    console.error(error);
  }
  // Rendered outside <App />, so it brings its own full-height column.
  return (
    <div className="min-h-screen max-h-screen flex flex-col">
      <NotFoundView error={!(isRouteErrorResponse(error) && error.status === 404)} />
    </div>
  );
};

export default NotFound;
