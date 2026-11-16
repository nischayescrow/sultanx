import { IsIn, IsOptional, IsString } from 'class-validator';

export class CatalogQueryDto {
  @IsOptional()
  @IsString()
  assetType?: string;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  includeHidden?: string;
}
