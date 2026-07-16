import type { INestApplication } from '@nestjs/common';
import { Types } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';
import { FeedabackQuestionTypes } from '../src/modules/feedback-question/schemas/feedbackQue.schema';
import { closeE2eApp, createE2eApp } from './helpers/app.helper';
import { authHeader, loginAsAdmin } from './helpers/auth.helper';

describe('FeedbackQuestionModule (e2e)', () => {
  let app: INestApplication<App>;
  let accessToken: string;
  let createdId: string;

  const suffix = `${Date.now()}`;
  const questionText = `E2E Feedback Q ${suffix}`;

  const createPayload = {
    question: questionText,
    questionType: FeedabackQuestionTypes.RADIO,
    options: {
      0: 'Excellent',
      1: 'Average',
      2: 'Poor',
    },
    isActive: true,
  };

  beforeAll(async () => {
    app = await createE2eApp();
    accessToken = await loginAsAdmin(app);
  }, 120_000);

  afterAll(async () => {
    if (createdId) {
      await request(app.getHttpServer())
        .delete(`/admin/feedback-question/delete/${createdId}`)
        .set(authHeader(accessToken));
    }
    await closeE2eApp(app);
  });

  it('POST /admin/feedback-question/create → 400 on invalid body', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/feedback-question/create')
      .set(authHeader(accessToken))
      .send({
        question: '',
        questionType: 99,
        unknownField: true,
      });

    expect(res.status).toBe(400);
  });

  it('POST /admin/feedback-question/create → 201', async () => {
    const res = await request(app.getHttpServer())
      .post('/admin/feedback-question/create')
      .set(authHeader(accessToken))
      .send(createPayload);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      message: 'Feedback Question created successfully',
    });

    const searchRes = await request(app.getHttpServer())
      .get('/admin/feedback-question/search')
      .query({ text: questionText, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(searchRes.status).toBe(200);
    const row = searchRes.body.data.find(
      (item: { question: string }) => item.question === questionText,
    );
    expect(row).toBeDefined();
    expect(Types.ObjectId.isValid(row.id)).toBe(true);
    createdId = row.id;
  });

  it('GET /admin/feedback-question/findall → 200 camelCase English list rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/feedback-question/findall')
      .query({ limit: 50, page: 0, all: false })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 50,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => item.id === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: createdId,
        question: questionText,
        questionType: FeedabackQuestionTypes.RADIO,
        isActive: true,
        options: expect.objectContaining({
          0: 'Excellent',
          1: 'Average',
          2: 'Poor',
        }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(typeof row.question).toBe('string');
  });

  it('GET /admin/feedback-question/find/:id → 200 full localized document', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get(`/admin/feedback-question/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: expect.objectContaining({
        id: createdId,
        question: expect.objectContaining({
          en: questionText,
          ar: expect.any(String),
        }),
        questionType: FeedabackQuestionTypes.RADIO,
        isActive: true,
        options: expect.objectContaining({
          0: expect.objectContaining({
            en: 'Excellent',
            ar: expect.any(String),
          }),
        }),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    });
  });

  it('GET /admin/feedback-question/find/:id → 404 on unknown id', async () => {
    const missingId = new Types.ObjectId().toHexString();

    const res = await request(app.getHttpServer())
      .get(`/admin/feedback-question/find/${missingId}`)
      .set(authHeader(accessToken));

    expect(res.status).toBe(404);
  });

  it('GET /admin/feedback-question/search → 200 matching camelCase rows', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .get('/admin/feedback-question/search')
      .query({ text: questionText, limit: 10, page: 0 })
      .set(authHeader(accessToken));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        data: expect.any(Array),
        total: expect.any(Number),
        page: 0,
        limit: 10,
      }),
    );

    const row = res.body.data.find(
      (item: { id: string }) => item.id === createdId,
    );
    expect(row).toEqual(
      expect.objectContaining({
        id: createdId,
        question: questionText,
        questionType: FeedabackQuestionTypes.RADIO,
      }),
    );
  });

  it('PATCH /admin/feedback-question/update/:id → 200 and persists changes', async () => {
    expect(createdId).toBeDefined();

    const updatedQuestion = `${questionText} Updated`;
    const updateRes = await request(app.getHttpServer())
      .patch(`/admin/feedback-question/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({
        question: updatedQuestion,
        isActive: false,
        questionType: FeedabackQuestionTypes.CHECKBOX,
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toEqual({
      message: 'Feedback question updated successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/feedback-question/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(200);
    expect(findRes.body.data).toEqual(
      expect.objectContaining({
        id: createdId,
        question: expect.objectContaining({ en: updatedQuestion }),
        isActive: false,
        questionType: FeedabackQuestionTypes.CHECKBOX,
      }),
    );
  });

  it('PATCH /admin/feedback-question/update/:id → 400 on invalid body', async () => {
    expect(createdId).toBeDefined();

    const res = await request(app.getHttpServer())
      .patch(`/admin/feedback-question/update/${createdId}`)
      .set(authHeader(accessToken))
      .send({ questionType: 99, unknownField: true });

    expect(res.status).toBe(400);
  });

  it('DELETE /admin/feedback-question/delete/:id → 200', async () => {
    expect(createdId).toBeDefined();

    const deleteRes = await request(app.getHttpServer())
      .delete(`/admin/feedback-question/delete/${createdId}`)
      .set(authHeader(accessToken));

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({
      message: 'Feedback question deleted successfully',
    });

    const findRes = await request(app.getHttpServer())
      .get(`/admin/feedback-question/find/${createdId}`)
      .set(authHeader(accessToken));

    expect(findRes.status).toBe(404);

    createdId = '';
  });
});
