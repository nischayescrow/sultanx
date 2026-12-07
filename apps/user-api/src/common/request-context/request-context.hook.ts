import { Injectable, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { requestContext } from './request-context';

@Injectable()
export class RequestContextHook implements OnModuleInit {
  private registered = false;

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  /** Wraps each HTTP request in AsyncLocalStorage for per-request user/lang context. */
  onModuleInit() {
    if (this.registered) return;

    const instance = this.httpAdapterHost.httpAdapter?.getInstance?.();
    if (!instance || typeof instance.addHook !== 'function') {
      return;
    }

    instance.addHook(
      'onRequest',
      (_req: unknown, _reply: unknown, done: () => void) => {
        requestContext.run({}, () => done());
      },
    );

    this.registered = true;
  }
}
