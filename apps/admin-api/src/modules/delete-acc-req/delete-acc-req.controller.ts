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
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './dto/create-delete-acc-req.dto';
import { DeleteAccReqService } from './delete-acc-req.service';
import { RequirePermission } from '@/common/access/access.decorators';

@RequirePermission('players')
@Controller('admin/delete-acc-req')
export class DeleteAccReqController {
  constructor(private readonly deleteAccReqService: DeleteAccReqService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createDeleteAccReq(@Body() createDeleteAccReqDto: CreateDeleteAccReqDto) {
    return this.deleteAccReqService.create(createDeleteAccReqDto);
  }

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAllDeleteAccReqs(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all?: string,
  ) {
    return this.deleteAccReqService.findAll(limit, page, all === 'true');
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findDeleteAccReqById(@Param('id') id: string) {
    return this.deleteAccReqService.findById(id.trim());
  }

  @Get('user/:id')
  @HttpCode(HttpStatus.OK)
  findDeleteAccReqsByUserId(@Param('id') id: string) {
    return this.deleteAccReqService.findByUserId(id.trim());
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchDeleteAccReqs(
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text || text.length < 1) {
      return this.deleteAccReqService.findAll(limit, page, false);
    }

    return this.deleteAccReqService.search(text.trim(), limit, page);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateDeleteAccReq(
    @Param('id') id: string,
    @Body() updateDeleteAccReqDto: UpdateDeleteAccReqDto,
  ) {
    return this.deleteAccReqService.updateById(
      id.trim(),
      updateDeleteAccReqDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  removeDeleteAccReq(@Param('id') id: string) {
    return this.deleteAccReqService.deleteById(id.trim());
  }
}
