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
  Query,
} from '@nestjs/common';
import { CreateItemDto, UpdateItemDto } from './dto/item.dto';
import { ItemService } from './item.service';

@Controller('admin/item')
export class ItemController {
  constructor(private readonly itemService: ItemService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.itemService.findById(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchLevel(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.itemService.findAll(limit, page);
    }

    return this.itemService.search(text, limit, page);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createRewardItemDto: CreateItemDto) {
    return this.itemService.create(createRewardItemDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id') id: string,
    @Body() updateRewardItemDto: UpdateItemDto,
  ) {
    return this.itemService.updateById(id, updateRewardItemDto);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.itemService.deleteById(id.trim());
  }
}
