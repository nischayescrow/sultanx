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
import { AuthRoutes } from "./lib/constants/ProtectedRoutes";
import {
  startLoading,
  stopLoading,
} from "./components/common/loader/loader.slice";
import {
  mapAuthSessionUser,
  removeUser,
  setUser,
} from "./features/user/user.slice";

function App() {
  const isLoading = useSelector((state: RootState) => state.loader.isLoading);
  const accessToken = useSelector((state: RootState) => state.user.access_token);
  const [isPageLoading, setPageLoading] = useState(true);
  const [isAuthReady, setAuthReady] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();

  const isAuthRoute = AuthRoutes.includes(location.pathname);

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

        if (!isAuthRoute) {
          navigate("/", { replace: true });
        }
      }
    } catch (error) {
      console.log(error);
      dispatch(removeUser());

      if (!isAuthRoute) {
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
