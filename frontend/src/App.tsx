import { Toaster } from "react-hot-toast";
import "./styles/App.css";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import Loader from "./components/common/loader/Loader";
import { useDispatch, useSelector } from "react-redux";
import type { AppDispatch, RootState } from "./store/store";
import { useEffect, useState } from "react";
import {
  refreshToken,
  verifyUser,
} from "./features/auth/services/auth.service";
import {
  isAuthRoute,
  isProtectedRoute,
} from "./lib/constants/ProtectedRoutes";
import {
  startLoading,
  stopLoading,
} from "./components/common/loader/loader.slice";
import {
  mapAuthSessionUser,
  removeUser,
  setUser,
} from "./features/user/user.slice";
import { isPushOnlyRole } from "./features/push-notification/push-access";

function App() {
  const isLoading = useSelector((state: RootState) => state.loader.isLoading);
  const accessToken = useSelector((state: RootState) => state.user.access_token);
  const role = useSelector((state: RootState) => state.user.data?.role);
  const [isPageLoading, setPageLoading] = useState(true);
  const [isAuthReady, setAuthReady] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();

  const onAuthPage = isAuthRoute(location.pathname);
  const onProtectedPage = isProtectedRoute(location.pathname);

  const restoreSession = async () => {
    dispatch(startLoading());

    try {
      let authenticated = false;

      if (accessToken) {
        authenticated = await verifyUser();
      }

      if (!authenticated) {
        const refreshRes = await refreshToken({ silent: true });

        if (refreshRes && refreshRes.data?.access_token) {
          dispatch(
            setUser({
              access_token: refreshRes.data.access_token,
              data: mapAuthSessionUser(refreshRes.data.data),
            }),
          );
          authenticated = true;
        }
      }

      if (!authenticated) {
        dispatch(removeUser());

        if (onProtectedPage || !onAuthPage) {
          navigate("/", { replace: true });
        }
      } else if (onAuthPage) {
        navigate("/dashboard", { replace: true });
      }
    } catch (error) {
      console.log(error);
      dispatch(removeUser());

      if (onProtectedPage || !onAuthPage) {
        navigate("/", { replace: true });
      }
    } finally {
      dispatch(stopLoading());
      setAuthReady(true);
    }
  };

  useEffect(() => {
    void restoreSession();
  }, []);

  // Keep auth gate in sync on client-side navigations after the initial restore.
  useEffect(() => {
    if (!isAuthReady) return;

    if (!accessToken && onProtectedPage) {
      navigate("/", { replace: true });
      return;
    }

    if (accessToken && onAuthPage) {
      navigate(isPushOnlyRole(role) ? "/push-notifications" : "/dashboard", { replace: true });
      return;
    }

    if (
      accessToken &&
      isPushOnlyRole(role) &&
      !location.pathname.startsWith("/push-notifications")
    ) {
      navigate("/push-notifications", { replace: true });
    }
  }, [
    isAuthReady,
    accessToken,
    role,
    onProtectedPage,
    onAuthPage,
    location.pathname,
    navigate,
  ]);

  useEffect(() => {
    setPageLoading(true);

    const delay = setTimeout(() => {
      setPageLoading(false);
    }, 500);

    return () => clearTimeout(delay);
  }, []);

  return (
    <div className="max-w-screen overflow-hidden min-h-screen max-h-screen flex flex-col">
      {(isLoading || isPageLoading || !isAuthReady) && <Loader />}

      <Toaster position="top-center" />
      {isAuthReady && <Outlet />}
    </div>
  );
}

export default App;
