import { IsArray, IsMongoId, IsOptional } from 'class-validator';

export class GameMetaDataDto {
  @IsOptional()
  @IsMongoId()
  carRefId?: string;

  @IsOptional()
  @IsMongoId()
  carAssetRefId?: string;

  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  decalAssetIds?: string[];
}
