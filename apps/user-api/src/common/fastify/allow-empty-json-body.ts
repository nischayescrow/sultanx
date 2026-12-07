type ContentTypeParserDone = (err: Error | null, body?: unknown) => void;

/**
 * Structural view of the parser hooks we replace.
 * Nest bundles its own Fastify types, separate from this package's Fastify,
 * so the helper cannot import FastifyInstance without a compile break.
 */
type EmptyJsonFastify = {
  getDefaultJsonParser: (
    onProtoPoisoning: 'error',
    onConstructorPoisoning: 'error',
  ) => (request: unknown, body: string, done: ContentTypeParserDone) => void;
  removeContentTypeParser: (contentType: 'application/json') => void;
  addContentTypeParser: (
    contentType: 'application/json',
    opts: { parseAs: 'string' },
    parser: (
      request: unknown,
      body: string | Buffer,
      done: ContentTypeParserDone,
    ) => void,
  ) => void;
};

/**
 * Unity sets Content-Type: application/json on every call, including DELETE
 * with no body. Fastify rejects that empty payload before the route runs.
 */
export function allowEmptyJsonBody(fastify: object): void {
  const instance = fastify as EmptyJsonFastify;
  const defaultJsonParser = instance.getDefaultJsonParser('error', 'error');
  instance.removeContentTypeParser('application/json');
  instance.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (request, body, done) => {
      const raw = typeof body === 'string' ? body : body.toString('utf8');
      if (raw.length === 0) {
        done(null, {});
        return;
      }
      defaultJsonParser(request, raw, done);
    },
  );
}
