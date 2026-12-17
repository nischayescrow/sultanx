import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { StoreService } from './store.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('store')
@Controller('admin/store')
export class StoreController {
  constructor(private readonly storeService: StoreService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  // No body DTO: the refusal (BF68 item 18) must answer whatever is sent.
  create() {
    return this.storeService.create();
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.storeService.findAll(limit, page, all);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.storeService.findById(id);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) return this.storeService.findAll(limit, page, false);
    return this.storeService.search(text, limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  update(@Param('id') id: string) {
    return this.storeService.updateById(id);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  delete(@Param('id') id: string) {
    return this.storeService.deleteById(id);
  }
}
