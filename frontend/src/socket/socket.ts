import { io, Socket } from "socket.io-client";

export let socket: Socket | null = null;

export const connectSocket = (token: string) => {
  socket = io(import.meta.env.VITE_SOCKET_URL, {
    autoConnect: false,
    auth: {
      token,
    },
  });

  socket.connect();
};
