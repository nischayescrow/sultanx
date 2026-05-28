import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ItemService } from './item.service';

@Controller('reward-item')
export class ItemController {
  constructor(private readonly itemService: ItemService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.itemService.findById(id.trim());
  }
}
