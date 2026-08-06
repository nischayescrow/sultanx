import {
  Body,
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
import { UserAuthProviderService } from './user-auth-provider.service';
import {
  CreateUserAuthProviderDto,
  UpdateUserAuthProviderDto,
} from './dto/user-auth-provider.dto';
import { AuthType } from './schemas/user-auth-provider.schema';
import { ParseMongoIdPipe } from '@/common/pipes/parse-mongo-id.pipe';

@Controller('user-auth-provider')
export class UserAuthProviderController {
  constructor(
    private readonly userAuthProviderService: UserAuthProviderService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.userAuthProviderService.findById(id);
  }

  @Get('userAll/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id', ParseMongoIdPipe) id: string) {
    return this.userAuthProviderService.findByUserId(id);
  }

  @Get('lookup')
  @HttpCode(HttpStatus.OK)
  findByAuthTypeAndAuthId(
    @Query('authType') authType: AuthType,
    @Query('authId') authId: string,
  ) {
    return this.userAuthProviderService.findByAuthTypeAndAuthId(
      Number(authType),
      authId.trim(),
    );
  }

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  create(@Body() createUserAuthProviderDto: CreateUserAuthProviderDto) {
    return this.userAuthProviderService.create(createUserAuthProviderDto);
  }

  @Patch('update/:id')
  @HttpCode(HttpStatus.OK)
  updateById(
    @Param('id', ParseMongoIdPipe) id: string,
    @Body() updateUserAuthProviderDto: UpdateUserAuthProviderDto,
  ) {
    return this.userAuthProviderService.updateById(
      id,
      updateUserAuthProviderDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id', ParseMongoIdPipe) id: string) {
    return this.userAuthProviderService.deleteById(id);
  }

  @Delete('deleteByUser/:id')
  @HttpCode(HttpStatus.OK)
  deleteByUserId(@Param('id', ParseMongoIdPipe) id: string) {
    return this.userAuthProviderService.deleteByUserId(id);
  }
}
