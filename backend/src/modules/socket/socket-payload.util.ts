import { Socket } from 'socket.io';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';

function firstValidationMessage(errors: ValidationError[]): string {
  for (const error of errors) {
    if (error.constraints) {
      const messages = Object.values(error.constraints);
      if (messages[0]) return messages[0];
    }
    if (error.children?.length) {
      const nested = firstValidationMessage(error.children);
      if (nested) return nested;
    }
  }
  return 'Invalid socket payload.';
}

export async function validateSocketPayload<T extends object>(
  client: Socket,
  DtoClass: new () => T,
  payload: unknown,
): Promise<T | null> {
  const instance = plainToInstance(
    DtoClass,
    (payload ?? {}) as Record<string, unknown>,
  );
  const errors = await validate(instance as object);

  if (errors.length > 0) {
    client.emit('message', {
      status: 400,
      code: 'INVALID_SOCKET_PAYLOAD',
      message: firstValidationMessage(errors),
    });
    return null;
  }

  return instance;
}
