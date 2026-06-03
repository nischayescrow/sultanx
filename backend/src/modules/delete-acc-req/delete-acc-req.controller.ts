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
  Req,
} from '@nestjs/common';
import { DeleteAccReqService } from './delete-acc-req.service';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from './dto/create-delete-acc-req.dto';

@Controller('delete-acc-req')
export class DeleteAccReqController {
  constructor(private readonly deleteAccReqService: DeleteAccReqService) {}

  // @Get('find/:id')
  // @HttpCode(HttpStatus.OK)
  // findById(@Param('id') id: string) {
  //   return this.deleteAccReqService.findById(id.trim());
  // }

  // @Get('user/:id')
  // @HttpCode(HttpStatus.OK)
  // findByUserId(@Param('id') id: string) {
  //   return this.deleteAccReqService.findByUserId(id.trim());
  // }

  // @Post('create')
  // @HttpCode(HttpStatus.CREATED)
  // create(@Body() createDeleteAccReqDto: CreateDeleteAccReqDto) {
  //   return this.deleteAccReqService.create(createDeleteAccReqDto);
  // }

  // @Patch('update/:id')
  // @HttpCode(HttpStatus.OK)
  // updateById(
  //   @Param('id') id: string,
  //   @Body() updateDeleteAccReqDto: UpdateDeleteAccReqDto,
  // ) {
  //   return this.deleteAccReqService.updateById(id, updateDeleteAccReqDto);
  // }

  // @Delete('delete/:id')
  // @HttpCode(HttpStatus.OK)
  // deleteById(@Param('id') id: string) {
  //   return this.deleteAccReqService.deleteById(id.trim());
  // }
}
