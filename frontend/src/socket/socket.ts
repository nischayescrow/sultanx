import { io, Socket } from "socket.io-client";

export let socket: Socket | null = null;

export const connectSocket = (token: string) => {
  if (!socket) {
    console.log("SOcket crearted!");
    socket = io(import.meta.env.VITE_SOCKET_URL, {
      autoConnect: false,
      auth: {
        token,
      },
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });
  }

  socket.connect();
};
