import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Query,
} from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';

/** M15 item master (read only; ADM-15 admin editing stays with M26). */
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /** `GET /catalog?assetType=decal&source=store&includeHidden=true` */
  @Get()
  @HttpCode(HttpStatus.OK)
  list(@Query() query: CatalogQueryDto) {
    return this.catalog.list({
      assetType: query.assetType,
      source: query.source,
      includeHidden: query.includeHidden === 'true',
    });
  }

  /** `GET /catalog/item/DEC-041` */
  @Get('item/:code')
  @HttpCode(HttpStatus.OK)
  findByCode(@Param('code') code: string) {
    return this.catalog.findByCode(code);
  }
}
