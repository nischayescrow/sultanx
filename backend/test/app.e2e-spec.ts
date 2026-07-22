import { Test, TestingModule } from '@nestjs/testing';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  }, 60000);

  afterAll(async () => {
    await app.close();
  });

  it('/health (GET)', async () => {
    const res = await request(app.getHttpServer() as App).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBeDefined();
  });

  it('/greet (GET)', async () => {
    const res = await request(app.getHttpServer() as App).get('/greet?lang=en');
    expect(res.status).toBe(200);
  });

  it('/auth/login/guest (POST)', async () => {
    const res = await request(app.getHttpServer() as App)
      .post('/auth/login/guest')
      .send({ auth_id: `e2e-guest-${Date.now()}` });
    expect(res.status).toBe(200);
    expect(res.body.access_token).toBeDefined();
  });
});
