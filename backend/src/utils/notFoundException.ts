import { NotFoundException } from '@nestjs/common';

export function throwNotFoundException(
  message: string,
  id?: unknown,
): never {
  console.log(`NotFoundException: ${message}`, id);
  throw new NotFoundException(message);
}
