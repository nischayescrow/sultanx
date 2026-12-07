import axios from "axios";
import AppStore from "../store/store";
import { refreshToken } from "../features/auth/services/auth.service";
import {
  mapAuthSessionUser,
  removeUser,
  setUser,
} from "../features/user/user.slice";
import AppRouter from "../router/AppRouter";
import toast from "react-hot-toast";

const api = axios.create({
  baseURL: import.meta.env.VITE_BACKEND_URL!,
  timeout: 100000,
  withCredentials: true,
});

export default api;

let isRefreshing: boolean = false;
let UnprotectedPaths = ["/admin/auth/login/email", "/admin/auth/refresh"];
let failedQueue: {
  resolve: (value: any) => void;
  reject: (error: any) => void;
}[] = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((req) => {
    error ? req.reject(error) : req.resolve(token);
  });

  failedQueue = [];
};

api.interceptors.request.use(
  (config) => {
    const token = AppStore.getState()?.user?.access_token;

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    // The reason is optional on most admin writes (Lobby Config #10), and the
    // game refuses an empty string where it is optional (min length 1), so an
    // empty reason is left out. Routes that need one are blocked in the
    // dialog before the request (`ReasonDialog reasonRequired`).
    const body = config.data as Record<string, unknown> | undefined;
    if (body && typeof body === "object" && !Array.isArray(body) && body.reason === "") {
      const rest = { ...body };
      delete rest.reason;
      config.data = rest;
    }

    return config;
  },
  (error) => Promise.reject(error),
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    console.log(
      error.response ? error.response.status : error.status,
      "originalRequest.url : ",
      originalRequest?.url,
    );

    if (
      !error.response ||
      error.response.status !== 401 ||
      originalRequest._retry ||
      UnprotectedPaths.includes(originalRequest?.url)
    ) {
      return Promise.reject(error);
    }

    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        failedQueue.push({
          resolve,
          reject,
        });
      })
        .then((token) => {
          originalRequest.headers = originalRequest.headers ?? {};
          originalRequest.headers.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        })
        .catch((err) => Promise.reject(err));
    }

    isRefreshing = true;
    originalRequest._retry = true;

    try {
      console.log("We have got 401!!");

      const refresh = await refreshToken();

      console.log("refresh: ", refresh);

      if (!refresh || !refresh.data.access_token) {
        AppStore.dispatch(removeUser());
        AppRouter.navigate("/");
        toast.error("Please login again!");
        return Promise.reject(error);
      }

      const accessToken = refresh.data.access_token as string;

      AppStore.dispatch(
        setUser({
          access_token: accessToken,
          data: mapAuthSessionUser(refresh.data.data),
        }),
      );

      processQueue(null, accessToken);

      originalRequest.headers = originalRequest.headers ?? {};
      originalRequest.headers.Authorization = `Bearer ${accessToken}`;
      return api(originalRequest);
    } catch (error) {
      console.log(error);

      processQueue(error);

      return Promise.reject(error);
    } finally {
      isRefreshing = false;
    }
  },
);
