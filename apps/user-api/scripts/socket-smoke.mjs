import { io } from 'socket.io-client';

const BASE = process.env.SMOKE_BASE || 'http://localhost:5000';
const AUTH_ID = `smoke-socket-${Date.now()}`;

function waitForEvent(socket, event, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for "${event}"`));
    }, timeoutMs);

    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

async function guestLogin() {
  const res = await fetch(`${BASE}/auth/login/guest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_id: AUTH_ID }),
  });

  if (!res.ok) {
    throw new Error(`Guest login failed: ${res.status} ${await res.text()}`);
  }

  return res.json();
}

function connectSocket(token) {
  return io(`${BASE}/socket`, {
    auth: token ? { token } : {},
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 8000,
  });
}

async function testUnauthorized() {
  const socket = connectSocket(null);
  const message = await waitForEvent(socket, 'message');
  socket.close();

  if (message?.status !== 401) {
    throw new Error(
      `Expected 401 without token, got ${JSON.stringify(message)}`,
    );
  }

  console.log('PASS unauthorized connect -> 401');
}

async function testAuthorized(token) {
  const socket = connectSocket(token);
  const message = await waitForEvent(socket, 'message');

  if (message?.status !== 202) {
    socket.close();
    throw new Error(
      `Expected 202 with token, got ${JSON.stringify(message)}`,
    );
  }

  console.log('PASS authorized connect -> 202');

  await new Promise((resolve) => {
    socket.once('disconnect', resolve);
    socket.disconnect();
  });

  console.log('PASS disconnect');
}

try {
  console.log(`Smoke testing socket against ${BASE}`);
  await testUnauthorized();

  const login = await guestLogin();
  if (!login?.access_token) {
    throw new Error(
      `Guest login missing access_token: ${JSON.stringify(login)}`,
    );
  }
  console.log('PASS guest login');

  await testAuthorized(login.access_token);
  console.log('ALL SOCKET SMOKE TESTS PASSED');
  process.exit(0);
} catch (err) {
  console.error('SOCKET SMOKE TEST FAILED:', err.message || err);
  process.exit(1);
}
