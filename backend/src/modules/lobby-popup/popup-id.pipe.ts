import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/** `POP-###` route param. */
@Injectable()
export class PopupIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^POP-\d{3}$/.test(value)) {
      throw new BadRequestException('popup id must be POP-###');
    }
    return value;
  }
}
