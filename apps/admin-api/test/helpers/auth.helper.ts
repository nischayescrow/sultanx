import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';

const DEFAULT_E2E_EMAIL = 'e2e.admin@driftgame.test';
const DEFAULT_E2E_PASSWORD = 'E2eAdminPass123!';

/**
 * Logs in via POST /admin/auth/login/email and returns the access token.
 * Uses E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD when set; otherwise ensures a
 * dedicated e2e account via signup-or-login.
 */
export async function loginAsAdmin(
  app: INestApplication<App>,
): Promise<string> {
  const email = process.env.E2E_ADMIN_EMAIL ?? DEFAULT_E2E_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD ?? DEFAULT_E2E_PASSWORD;

  const server = app.getHttpServer();

  let loginRes = await request(server)
    .post('/admin/auth/login/email')
    .send({ email, password });

  if (loginRes.status === 401) {
    await request(server).post('/admin/auth/signup/email').send({
      email,
      password,
      first_name: 'E2E',
      last_name: 'Admin',
    });

    loginRes = await request(server)
      .post('/admin/auth/login/email')
      .send({ email, password });
  }

  if (loginRes.status !== 200 || !loginRes.body?.access_token) {
    throw new Error(
      `E2E login failed (${loginRes.status}): ${JSON.stringify(loginRes.body)}. ` +
        'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to a valid admin account.',
    );
  }

  return loginRes.body.access_token as string;
}

export function authHeader(accessToken: string): { Authorization: string } {
  return { Authorization: `Bearer ${accessToken}` };
}
