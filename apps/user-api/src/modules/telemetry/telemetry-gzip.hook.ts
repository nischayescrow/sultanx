import { Injectable, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { Transform, type TransformCallback } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { TELEMETRY_BODY_LIMIT_BYTES } from './telemetry.constants';

const TELEMETRY_ROUTE = /^\/matches\/[^/]+\/telemetry(\?|$)/;

/** Stops a gzip body once it decodes past the limit (no zip bombs). */
class LimitStream extends Transform {
  private seen = 0;

  constructor(private readonly limit: number) {
    super();
  }

  _transform(chunk: Buffer, _enc: BufferEncoding, done: TransformCallback) {
    this.seen += chunk.length;
    if (this.seen > this.limit) {
      const err = new Error('Telemetry body is over 64 KB') as Error & {
        statusCode: number;
      };
      err.statusCode = 413;
      done(err);
      return;
    }
    done(null, chunk);
  }
}

/**
 * Telemetry bodies may be gzip-encoded (P1 plan §2.1). Fastify does not
 * decode request bodies, so this preParsing hook gunzips telemetry posts
 * and caps the decoded size at 64 KB (413 above it).
 */
@Injectable()
export class TelemetryGzipHook implements OnModuleInit {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const fastify =
      this.adapterHost.httpAdapter?.getInstance<FastifyInstance>();
    if (!fastify?.addHook) return;
    fastify.addHook(
      'preParsing',
      (req: FastifyRequest, _reply, payload, done) => {
        if (
          req.headers['content-encoding'] !== 'gzip' ||
          !TELEMETRY_ROUTE.test(req.url)
        ) {
          done(null, payload);
          return;
        }
        delete req.headers['content-encoding'];
        delete req.headers['content-length'];
        const limit = new LimitStream(TELEMETRY_BODY_LIMIT_BYTES + 1);
        done(null, payload.pipe(createGunzip()).pipe(limit));
      },
    );
  }
}
