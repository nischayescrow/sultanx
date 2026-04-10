import { io, Socket } from "socket.io-client";

const URL = `${import.meta.env.VITE_BACKEND_URL}/socket`;

export let socket: Socket | null = null;

export const connectSocket = (token: string) => {
  socket = io(URL, {
    autoConnect: false,
    auth: {
      token,
    },
  });

  socket.connect();
};
