import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ChallengeService } from './challenge.service';

@Controller('challenge')
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  @Get('/all')
  @HttpCode(HttpStatus.OK)
  findAll() {
    return this.challengeService.findAll();
  }
}
