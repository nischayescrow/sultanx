import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Local game backend unless GAME_API_URL says otherwise. */
const DEFAULT_GAME_API_URL = 'http://localhost:5000';
const TIMEOUT_MS = 15_000;

/**
 * Calls DriftGame's admin APIs (M26 decision 1: config, ledger and settlement
 * writes go through the game). The staff member's own Bearer token is
 * forwarded: both backends share ACCESS_TOKEN_SECRET and the Redis session,
 * so the game checks the same role (shared enum, M26a). A game error comes
 * back with the game's status and body.
 */
@Injectable()
export class GameApiService {
  private readonly logger = new Logger(GameApiService.name);

  constructor(private readonly env: ConfigService) {}

  get<T>(path: string, authorization: string | undefined): Promise<T> {
    return this.send<T>('GET', path, authorization);
  }

  post<T>(
    path: string,
    authorization: string | undefined,
    body: unknown = {},
  ): Promise<T> {
    return this.send<T>('POST', path, authorization, body);
  }

  patch<T>(
    path: string,
    authorization: string | undefined,
    body: unknown = {},
  ): Promise<T> {
    return this.send<T>('PATCH', path, authorization, body);
  }

  put<T>(
    path: string,
    authorization: string | undefined,
    body: unknown = {},
  ): Promise<T> {
    return this.send<T>('PUT', path, authorization, body);
  }

  delete<T>(
    path: string,
    authorization: string | undefined,
    body: unknown = {},
  ): Promise<T> {
    return this.send<T>('DELETE', path, authorization, body);
  }

  private get baseUrl(): string {
    return (
      this.env.get<string>('GAME_API_URL') ?? DEFAULT_GAME_API_URL
    ).replace(/\/+$/, '');
  }

  /** A stored file (M13 ticket screenshot or log), passed through as bytes. */
  async file(
    path: string,
    authorization: string | undefined,
  ): Promise<{ mime: string; data: Buffer }> {
    const res = await this.fetchOk('GET', path, authorization);
    return {
      mime: res.headers.get('content-type') ?? 'application/octet-stream',
      data: Buffer.from(await res.arrayBuffer()),
    };
  }

  private async send<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    authorization: string | undefined,
    body?: unknown,
  ): Promise<T> {
    const text = await (
      await this.fetchOk(method, path, authorization, body)
    ).text();
    return (text ? safeJson(text) : null) as T;
  }

  private async fetchOk(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    authorization: string | undefined,
    body?: unknown,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          ...(authorization ? { Authorization: authorization } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      this.logger.error(`Game API ${method} ${path} failed: ${String(err)}`);
      throw new BadGatewayException('The game server did not answer');
    }
    if (!res.ok) {
      const text = await res.text();
      const parsed: unknown = text ? safeJson(text) : null;
      throw new HttpException(
        parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>)
          : { message: text || res.statusText },
        res.status,
      );
    }
    return res;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}
