import {
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import { isMongoId } from 'class-validator';

@Injectable()
export class ParseMongoIdPipe implements PipeTransform<string, string> {
  /** Rejects route/param values that are not valid MongoDB ObjectId hex strings. */
  transform(value: string): string {
    const id = typeof value === 'string' ? value.trim() : '';

    if (!id || !isMongoId(id)) {
      throw new BadRequestException('Invalid mongo id');
    }

    return id;
  }
}
