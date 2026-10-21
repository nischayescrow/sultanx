import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';
import { GrantPlateLeaseDto } from './dto/plate-lease.dto';
import { PlateLeaseService } from './plate-lease.service';
import { RequirePermission } from '@/common/access/access.decorators';

class RevokePlateAssetParamDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  plateAssetId: number;
}

@RequirePermission('store')
@Controller('admin/plate-lease')
export class PlateLeaseController {
  constructor(private readonly plateLeaseService: PlateLeaseService) {}

  @Get('findall')
  @HttpCode(HttpStatus.OK)
  findAll(
    @Query('limit') limit: number,
    @Query('page') page: number,
    @Query('activeOnly') activeOnly: boolean,
  ) {
    return this.plateLeaseService.findAll(limit, page, activeOnly === true);
  }

  @Get('find/:id')
  @HttpCode(HttpStatus.OK)
  findById(@Param('id') id: string) {
    if (!isObjectIdOrHexString(id)) {
      throw new BadRequestException('Invalid lease id!');
    }
    return this.plateLeaseService.findById(id.trim());
  }

  @Post('grant')
  @HttpCode(HttpStatus.OK)
  grant(@Body() dto: GrantPlateLeaseDto) {
    return this.plateLeaseService.grantLease(dto);
  }

  @Post('revoke/:plateAssetId')
  @HttpCode(HttpStatus.OK)
  revokeByPlateAssetId(@Param() params: RevokePlateAssetParamDto) {
    return this.plateLeaseService.revokeByPlateAssetId(params.plateAssetId);
  }

  @Post('reclaim-expired')
  @HttpCode(HttpStatus.OK)
  reclaimExpired() {
    return this.plateLeaseService.reclaimExpiredLeases();
  }
}
