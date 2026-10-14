import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserService } from './user.service';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';

@Controller('admin/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.userService.findById(id.trim());
  }

  @Get('findAll')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Req() req: Request,
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('all') all: boolean,
  ) {
    return this.userService.findAll(limit, page, all, req.user);
  }

  @Get('search')
  @HttpCode(HttpStatus.OK)
  searchUser(
    @Req() req: Request,
    @Query('text') text: string,
    @Query('limit') limit: number,
    @Query('page') page: number,
  ) {
    if (!text?.trim()) {
      return this.userService.findAll(limit, page, false, req.user);
    }
    return this.userService.search(text, limit, page, req.user);
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createUserDto: CreateUserDto) {
    return this.userService.create(createUserDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    return this.userService.updateById(id.trim(), updateUserDto, req.user);
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Req() req: Request, @Param('id') id: string) {
    return this.userService.deleteById(id.trim(), req.user);
  }
}
