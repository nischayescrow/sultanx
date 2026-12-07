import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { FeedabackQuestionTypes } from '../feedback-question/schemas/feedbackQue.schema';
import { FeedbackQuestionService } from '../feedback-question/feedback-question.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import {
  CreateFeedbackDto,
  UpdateFeedbackDto,
} from './dto/create-feedback.dto';
import { FeedbackRepository } from './repositories/feedback.repository';
import { Feedback } from './schemas/feedback.schema';
import {
  FeedbackDoc,
  FeedbackFindAllResType,
  FeedbackFindByUserIdResType,
  FeedbackFullDoc,
  FeedbackQuestionItem,
  FeedbackQuestionItemFull,
} from './types/feedback.type';

@Injectable()
export class FeedbackService {
  constructor(
    private readonly feedbackRepo: FeedbackRepository,
    private readonly feedbackQuestionService: FeedbackQuestionService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async findById(id: string): Promise<{ data: FeedbackFullDoc }> {
    const feedbackId = id.trim();
    let feedback: MongoEntity<Feedback> | null = null;
    const cached = await this.redisService.get(
      `userFeedbackData:${feedbackId}`,
    );

    if (cached) {
      return { data: JSON.parse(cached) as FeedbackFullDoc };
    }

    feedback = await this.feedbackRepo.findById(feedbackId);
    const data = await this.toFullDocument(feedback, true);

    await this.redisService.set(`userFeedbackData:${feedbackId}`, data);

    return { data };
  }

  async findByUserId(userId: string): Promise<FeedbackFindByUserIdResType> {
    const normalizedUserId = userId.trim();
    const cached = await this.redisService.get(
      `userFeedbackData:user:${normalizedUserId}`,
    );

    if (cached) {
      return { data: JSON.parse(cached) as FeedbackFullDoc[] };
    }

    const feedbacks = await this.feedbackRepo.findByUserId(normalizedUserId);

    if (!feedbacks.length) {
      return { data: [] };
    }

    const data = await Promise.all(
      feedbacks.map((feedback) => this.toFullDocument(feedback, false)),
    );

    await this.redisService.set(
      `userFeedbackData:user:${normalizedUserId}`,
      data,
    );

    return { data };
  }

  async findAll(limit = 10, page = 0): Promise<FeedbackFindAllResType> {
    const feedbacks = await this.feedbackRepo.findAll(limit, page);
    return this.toListResponse(feedbacks, limit, page);
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<FeedbackFindAllResType> {
    const feedbacks = await this.feedbackRepo.search(text.trim(), limit, page);
    return this.toListResponse(feedbacks, limit, page);
  }

  async create(userId: string, createFeedbackDto: CreateFeedbackDto) {
    const normalizedUserId = userId.trim();
    await this.validateQuestions(createFeedbackDto.questions);

    await this.feedbackRepo.create({
      ...createFeedbackDto,
      userId: new Types.ObjectId(normalizedUserId),
    });

    await this.invalidateCaches(undefined, normalizedUserId);

    return { message: 'Feedback created successfully' };
  }

  async updateById(id: string, updateFeedbackDto: UpdateFeedbackDto) {
    const feedbackId = id.trim();
    const current = await this.feedbackRepo.findById(feedbackId);

    if (updateFeedbackDto.questions) {
      await this.validateQuestions(updateFeedbackDto.questions);
    }

    await this.feedbackRepo.update(feedbackId, updateFeedbackDto);
    await this.invalidateCaches(feedbackId, String(current.userId));

    return { message: 'Feedback updated successfully' };
  }

  async deleteById(id: string) {
    const feedbackId = id.trim();
    const current = await this.feedbackRepo.findById(feedbackId);

    await this.feedbackRepo.deleteById(feedbackId);
    await this.invalidateCaches(feedbackId, String(current.userId));

    return { message: 'Feedback deleted successfully' };
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    const normalizedUserId = userId.trim();
    await this.feedbackRepo.deleteByUserId(normalizedUserId);
    await this.invalidateCaches(undefined, normalizedUserId);

    return { status: true };
  }

  private async toListResponse(
    feedbacks: { data: MongoEntity<Feedback>[]; total: number },
    limit: number,
    page: number,
  ): Promise<FeedbackFindAllResType> {
    return {
      data: await Promise.all(
        feedbacks.data.map((feedback) => this.toEnglishDocument(feedback)),
      ),
      total: feedbacks.total,
      page,
      limit,
    };
  }

  private async toFullDocument(
    feedback: MongoEntity<Feedback>,
    requireUser: boolean,
  ): Promise<FeedbackFullDoc> {
    const userName = await this.resolveUserName(
      String(feedback.userId),
      requireUser,
    );

    return {
      id: String(feedback._id),
      userId: String(feedback.userId),
      userName,
      rating: feedback.rating,
      description: feedback.description,
      questions: await this.expandQuestionsFull(feedback.questions),
      createdAt: feedback.createdAt,
      updatedAt: feedback.updatedAt,
    };
  }

  private async toEnglishDocument(
    feedback: MongoEntity<Feedback>,
  ): Promise<FeedbackDoc> {
    const userName = await this.resolveUserName(String(feedback.userId), false);

    return {
      id: String(feedback._id),
      userId: String(feedback.userId),
      userName,
      rating: feedback.rating,
      description: feedback.description,
      questions: await this.expandQuestionsEnglish(feedback.questions),
      createdAt: feedback.createdAt,
      updatedAt: feedback.updatedAt,
    };
  }

  private async resolveUserName(
    userId: string,
    requireUser: boolean,
  ): Promise<string> {
    try {
      const user = await this.userService.findById(userId);

      if (!user?.data) {
        if (requireUser) {
          throwNotFoundException('User do not found!', userId);
        }
        return 'Unknown user';
      }

      return this.formatUserName(user.data.firstName, user.data.lastName);
    } catch (error) {
      if (requireUser) {
        throw error;
      }
      return 'Unknown user';
    }
  }

  private async expandQuestionsFull(
    questions: Record<string, string>,
  ): Promise<FeedbackQuestionItemFull[]> {
    if (!questions || Object.keys(questions).length === 0) {
      return [];
    }

    return Promise.all(
      Object.entries(questions).map(async ([questionId, rawAnswer]) => {
        const findQuestion =
          await this.feedbackQuestionService.findById(questionId);
        const questionData = findQuestion.data;

        if (questionData.questionType !== FeedabackQuestionTypes.STRING) {
          const optionKeys = rawAnswer.split(',').filter(Boolean);
          const answersEn = optionKeys
            .map((opt) => questionData.options[opt]?.en ?? '')
            .filter(Boolean);
          const answersAr = optionKeys
            .map((opt) => questionData.options[opt]?.ar ?? '')
            .filter(Boolean);

          return {
            questionId,
            question: questionData.question,
            answer: {
              en: answersEn.join(','),
              ar: answersAr.join(','),
            },
          };
        }

        return {
          questionId,
          question: questionData.question,
          answer: rawAnswer,
        };
      }),
    );
  }

  private async expandQuestionsEnglish(
    questions: Record<string, string>,
  ): Promise<FeedbackQuestionItem[]> {
    const fullQuestions = await this.expandQuestionsFull(questions);
    return fullQuestions.map((question) =>
      this.toEnglishQuestionItem(question),
    );
  }

  private toEnglishQuestionItem(
    question: FeedbackQuestionItemFull,
  ): FeedbackQuestionItem {
    return {
      questionId: question.questionId,
      question: question.question.en,
      answer:
        typeof question.answer === 'string'
          ? question.answer
          : question.answer.en,
    };
  }

  private formatUserName(
    firstName?: string | null,
    lastName?: string | null,
  ): string {
    return firstName + (lastName ? ` ${lastName}` : '');
  }

  private async validateQuestions(
    questions?: Record<string, string>,
  ): Promise<void> {
    const questionIds = questions ? Object.keys(questions) : [];

    if (!questionIds.length) {
      return;
    }

    await Promise.all(
      questionIds.map(async (questionId) => {
        const findQuestion =
          await this.feedbackQuestionService.findById(questionId);

        if (!findQuestion?.data) {
          throw new BadRequestException('Invalid question Id!');
        }
      }),
    );
  }

  private async invalidateCaches(
    feedbackId?: string,
    userId?: string,
  ): Promise<void> {
    await Promise.all([
      feedbackId
        ? this.redisService.del(`userFeedbackData:${feedbackId}`)
        : Promise.resolve(),
      userId
        ? this.redisService.del(`userFeedbackData:user:${userId}`)
        : Promise.resolve(),
    ]);
  }
}
