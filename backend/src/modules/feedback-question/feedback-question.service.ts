import { BadRequestException, Injectable } from '@nestjs/common';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizationService } from '../localization/localization.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { RedisService } from '../redis/redis.service';
import { MongoEntity } from '@/types/common.type';
import {
  CreateFeedbackQuestionDto,
  UpdateFeedbackQuestionDto,
} from './dto/create-feedback-question.dto';
import { FeedbackQuestionRepository } from './repositories/feedback-question.repository';
import { FeedbackQuestion } from './schemas/feedbackQue.schema';
import {
  FeedbackQuestionDoc,
  FeedbackQuestionFindAllResType,
  FeedbackQuestionFullDoc,
  FeedbackQuestionPayload,
} from './types/feedback-question.type';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    private readonly feedbackQuestionRepo: FeedbackQuestionRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: FeedbackQuestionFullDoc }> {
    const questionId = id.trim();
    let question: MongoEntity<FeedbackQuestion> | null = null;
    const cached = await this.redisService.get(`feedbackQueData:${questionId}`);

    if (cached) {
      question = JSON.parse(cached) as MongoEntity<FeedbackQuestion>;
    }

    if (!question) {
      question = await this.feedbackQuestionRepo.findById(questionId);
      await this.redisService.set(`feedbackQueData:${questionId}`, question);
    }

    return { data: this.toFullDocument(question) };
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
  ): Promise<FeedbackQuestionFindAllResType> {
    const questions = await this.feedbackQuestionRepo.findAll(limit, page, all);

    return {
      data: questions.data.map((question) => this.toEnglishDocument(question)),
      total: questions.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<FeedbackQuestionFindAllResType> {
    const questions = await this.feedbackQuestionRepo.search(
      text.trim(),
      limit,
      page,
    );

    return {
      data: questions.data.map((question) => this.toEnglishDocument(question)),
      total: questions.total,
      page,
      limit,
    };
  }

  async create(dto: CreateFeedbackQuestionDto) {
    const questionText = dto.question.trim();
    const duplicate =
      await this.feedbackQuestionRepo.findByQuestion(questionText);

    if (duplicate) {
      throw new BadRequestException('Question already exist!');
    }

    const payload: FeedbackQuestionPayload = {
      isActive: dto.isActive ?? true,
      question: await this.localize(questionText),
      questionType: dto.questionType,
      options: {},
    };

    if (dto.options) {
      payload.options = await this.localizeOptions(dto.options);
    }

    await this.feedbackQuestionRepo.create(payload);
    await this.invalidateCaches();

    return { message: 'Feedback Question created successfully' };
  }

  async updateById(id: string, dto: UpdateFeedbackQuestionDto) {
    const questionId = id.trim();
    await this.feedbackQuestionRepo.findById(questionId);
    const payload: Partial<FeedbackQuestionPayload> = {};

    if (dto.question !== undefined) {
      const questionText = dto.question.trim();
      const duplicate =
        await this.feedbackQuestionRepo.findByQuestion(questionText);

      if (duplicate && String(duplicate._id) !== questionId) {
        throw new BadRequestException('Feedback question already exist!');
      }

      payload.question = await this.localize(questionText);
    }

    if (dto.questionType !== undefined) {
      payload.questionType = dto.questionType;
    }

    if (dto.isActive !== undefined) {
      payload.isActive = dto.isActive;
    }

    if (dto.options !== undefined) {
      payload.options = await this.localizeOptions(dto.options);
    }

    await this.feedbackQuestionRepo.update(questionId, payload);
    await this.invalidateCaches(questionId);

    return { message: 'Feedback question updated successfully' };
  }

  async deleteById(id: string) {
    const questionId = id.trim();
    await this.feedbackQuestionRepo.deleteById(questionId);
    await this.invalidateCaches(questionId);

    return { message: 'Feedback question deleted successfully' };
  }

  private toFullDocument(
    question: MongoEntity<FeedbackQuestion>,
  ): FeedbackQuestionFullDoc {
    return {
      id: String(question._id),
      question: question.question,
      questionType: question.questionType,
      options: question.options ?? {},
      isActive: question.isActive,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
    };
  }

  private toEnglishDocument(
    question: MongoEntity<FeedbackQuestion>,
  ): FeedbackQuestionDoc {
    const options: Record<number, string> = {};

    if (question.options) {
      Object.entries(question.options).forEach(([key, value]) => {
        options[Number(key)] = value.en;
      });
    }

    return {
      id: String(question._id),
      question: question.question.en,
      questionType: question.questionType,
      options,
      isActive: question.isActive,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
    };
  }

  private async localize(text: string): Promise<LocalizedTextType> {
    return {
      en: text,
      ar: await this.localService.translateText(text, Language.ARABIC),
    };
  }

  private async localizeOptions(
    options: Record<number, string>,
  ): Promise<Record<number, LocalizedTextType>> {
    const localizedOptions: Record<number, LocalizedTextType> = {};

    await Promise.all(
      Object.entries(options).map(async ([key, value]) => {
        localizedOptions[Number(key)] = await this.localize(value);
      }),
    );

    return localizedOptions;
  }

  private async invalidateCaches(id?: string): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`feedbackQueData:${id}`) : Promise.resolve(),
      this.redisService.delPattern('feedbackQueData:all:lang:*'),
    ]);
  }
}
