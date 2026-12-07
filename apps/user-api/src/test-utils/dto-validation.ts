import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';

export async function validateDto<T extends object>(
  DtoClass: new () => T,
  plain: Record<string, unknown>,
): Promise<ValidationError[]> {
  const instance = plainToInstance(DtoClass, plain);
  return validate(instance);
}

export function hasErrorOn(
  errors: ValidationError[],
  property: string,
): boolean {
  return errors.some((e) => e.property === property);
}
