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

@Controller('user-auth-provider')
export class UserAuthProviderController {
  constructor(
    private readonly userAuthProviderService: UserAuthProviderService,
  ) {}

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    return this.userAuthProviderService.findById(id.trim());
  }

  @Get('userAll/:id')
  @HttpCode(HttpStatus.OK)
  findByUserId(@Param('id') id: string) {
    return this.userAuthProviderService.findByUserId(id.trim());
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
    @Param('id') id: string,
    @Body() updateUserAuthProviderDto: UpdateUserAuthProviderDto,
  ) {
    return this.userAuthProviderService.updateById(
      id,
      updateUserAuthProviderDto,
    );
  }

  @Delete('delete/:id')
  @HttpCode(HttpStatus.OK)
  deleteById(@Param('id') id: string) {
    return this.userAuthProviderService.deleteById(id.trim());
  }

  @Delete('deleteByUser/:id')
  @HttpCode(HttpStatus.OK)
  deleteByUserId(@Param('id') id: string) {
    return this.userAuthProviderService.deleteByUserId(id.trim());
  }
}
