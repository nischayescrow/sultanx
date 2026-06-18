import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpStatus,
  HttpCode,
  Query,
} from '@nestjs/common';
import { CustomRoomService } from './custom-room.service';

@Controller('admin/custom-room')
export class CustomRoomController {
  constructor(private readonly customRoomService: CustomRoomService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllRoom(@Query('limit') limit: number, @Query('page') page: number) {
    return this.customRoomService.findAll(limit, page);
  }
}
