import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('AuthModule (e2e)', () => {
  let app: INestApplication<App>;
  let adminToken: string;
  let createdUserId: string;

  const suffix = `${Date.now()}`;
  const email = `e2e.auth.${suffix}@driftgame.test`;
  const password = 'E2eAuthPass123!';
  const signupPayload = {
    email,
    password,
    first_name: 'AuthE2E',
    last_name: `User${suffix.slice(-4)}`,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    adminToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdUserId) {
      await request(app.getHttpServer())
        .delete(`/admin/user/delete/${createdUserId}`)
        .set(authHeader(adminToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/auth/signup/email → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/signup/email')
      .send({
        email: 'not-an-email',
        password: '',
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/auth/login/email → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({
        email: 'bad',
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/auth/signup/email → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/signup/email')
      .send(signupPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'You have signed up successfully',
    });
  });

  it('POST /admin/auth/signup/email → 400 on duplicate email', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/signup/email')
      .send(signupPayload);

    expect(res.status).toBe(400);
  });

  it('POST /admin/auth/login/email → 401 on wrong password', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({
        email,
        password: 'WrongPassword!!!',
      });

    expect(res.status).toBe(401);
  });

  it('POST /admin/auth/login/email → 200 with access_token and camelCase user', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({ email, password });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      message: 'You have logged in successfully',
      access_token: expect.any(String),
      data: expect.objectContaining({
        id: expect.any(String),
        firstName: signupPayload.first_name,
        lastName: signupPayload.last_name,
        createdAt: expect.any(String),
      }),
    });
    expect(res.headers['set-cookie']).toEqual(
      expect.arrayContaining([expect.stringContaining('refresh_token=')]),
    );

    createdUserId = res.body.data.id;
  });

  it('GET /admin/auth/verify/me → 200 when authenticated', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({ email, password });

    expect(loginRes.status).toBe(200);

    const res = await request(app.getHttpServer())
      .get('/admin/auth/verify/me')
      .set(authHeader(loginRes.body.access_token));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('GET /admin/auth/refresh → 401 without cookie', async () => {
    const res = await request(app.getHttpServer()).get('/admin/auth/refresh');

    expect(res.status).toBe(401);
  });

  it('GET /admin/auth/refresh → 200 with refresh cookie', async () => {
    const agent = request.agent(app.getHttpServer());

    const loginRes = await agent
      .post('/admin/auth/login/email')
      .send({ email, password });

    expect(loginRes.status).toBe(200);

    const refreshRes = await agent.get('/admin/auth/refresh');

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body).toEqual({
      message: 'You have logged in successfully',
      access_token: expect.any(String),
      data: expect.objectContaining({
        id: createdUserId,
        firstName: signupPayload.first_name,
      }),
    });
  });

  it('GET /admin/auth/logout → 200 and revokes session', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/admin/auth/login/email')
      .send({ email, password });

    expect(loginRes.status).toBe(200);
    const accessToken = loginRes.body.access_token as string;

    const logoutRes = await request(app.getHttpServer())
      .get('/admin/auth/logout')
      .set(authHeader(accessToken));

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({
      message: 'User logout successfully',
    });

    const verifyRes = await request(app.getHttpServer())
      .get('/admin/auth/verify/me')
      .set(authHeader(accessToken));

    expect(verifyRes.status).toBe(401);
  });
});
