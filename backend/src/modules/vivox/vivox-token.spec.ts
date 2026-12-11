import {
  clampVivoxTtl,
  signVivoxToken,
  vivoxChannelKind,
  vivoxChannelOf,
  vivoxUserOf,
} from './vivox-token';

/** Contract test vectors (Vivox_Token_API.md §4): made-up key, not real. */
const KEY = 'example-key-not-real';
const ISS = 'example-issuer';
const DOMAIN = 'example.vivox.com';
const FROM = 'sip:.example-issuer.1234567890.@example.vivox.com';
const GLOBAL = 'sip:confctl-g-example-issuer.global-chat@example.vivox.com';
const ENV = '0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';

describe('signVivoxToken (contract test vectors)', () => {
  it('login', () => {
    expect(
      signVivoxToken(KEY, {
        iss: ISS,
        exp: 1800000090,
        vxa: 'login',
        vxi: 1,
        f: FROM,
      }),
    ).toBe(
      'e30.eyJpc3MiOiJleGFtcGxlLWlzc3VlciIsImV4cCI6MTgwMDAwMDA5MCwidnhhIjoibG9naW4iLCJ2eGkiOjEsImYiOiJzaXA6LmV4YW1wbGUtaXNzdWVyLjEyMzQ1Njc4OTAuQGV4YW1wbGUudml2b3guY29tIn0.1f1oIQtvvqL5FOJTl3mlWLavYFdj5tDEe_J6SVudzso',
    );
  });

  it('join', () => {
    expect(
      signVivoxToken(KEY, {
        iss: ISS,
        exp: 1800000090,
        vxa: 'join',
        vxi: 2,
        f: FROM,
        t: GLOBAL,
      }),
    ).toBe(
      'e30.eyJpc3MiOiJleGFtcGxlLWlzc3VlciIsImV4cCI6MTgwMDAwMDA5MCwidnhhIjoiam9pbiIsInZ4aSI6MiwiZiI6InNpcDouZXhhbXBsZS1pc3N1ZXIuMTIzNDU2Nzg5MC5AZXhhbXBsZS52aXZveC5jb20iLCJ0Ijoic2lwOmNvbmZjdGwtZy1leGFtcGxlLWlzc3Vlci5nbG9iYWwtY2hhdEBleGFtcGxlLnZpdm94LmNvbSJ9.q6YA2yaX2PzuRYBY7JWW02JIpaT6DJMfMPKNvXedBsc',
    );
  });

  it('header is e30 and no part carries = padding', () => {
    const t = signVivoxToken(KEY, {
      iss: ISS,
      exp: 1,
      vxa: 'login',
      vxi: 3,
      f: FROM,
    });
    const parts = t.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('e30');
    expect(t).not.toMatch(/[=+/]/);
  });

  it('another key gives another signature', () => {
    const claims = {
      iss: ISS,
      exp: 1,
      vxa: 'login' as const,
      vxi: 1,
      f: FROM,
    };
    expect(signVivoxToken(KEY, claims).split('.')[2]).not.toBe(
      signVivoxToken('other-key', claims).split('.')[2],
    );
  });
});

describe('clampVivoxTtl', () => {
  it.each([
    [undefined, 90],
    ['90', 90],
    [Number.NaN, 90],
    [90, 90],
    [5, 30],
    [30, 30],
    [300, 300],
    [3600, 300],
    [120.9, 120],
  ])('%p → %p', (input, out) => expect(clampVivoxTtl(input)).toBe(out));
});

describe('vivoxUserOf', () => {
  it('reads the player id', () =>
    expect(vivoxUserOf(FROM, ISS, DOMAIN)).toBe('1234567890'));
  it('accepts a Unity environment id segment', () =>
    expect(
      vivoxUserOf(`sip:.${ISS}.1234567890.${ENV}.@${DOMAIN}`, ISS, DOMAIN),
    ).toBe('1234567890'));
  it.each([
    ['another issuer', 'sip:.other-issuer.1234567890.@example.vivox.com'],
    ['another domain', 'sip:.example-issuer.1234567890.@evil.vivox.com'],
    ['no player', 'sip:.example-issuer..@example.vivox.com'],
    ['two ids', 'sip:.example-issuer.123.456.@example.vivox.com'],
    ['not sip', 'example-issuer.1234567890'],
    ['a channel', GLOBAL],
  ])('null for %s', (_, uri) =>
    expect(vivoxUserOf(uri, ISS, DOMAIN)).toBeNull(),
  );
});

describe('vivoxChannelOf + vivoxChannelKind', () => {
  const ch = (name: string, type = 'g', iss = ISS, dom = DOMAIN) =>
    `sip:confctl-${type}-${iss}.${name}@${dom}`;

  it('global-chat', () => {
    const c = vivoxChannelOf(GLOBAL, ISS, DOMAIN);
    expect(c).toEqual({ type: 'g', name: 'global-chat' });
    expect(vivoxChannelKind(c!.name)).toBe('global');
  });

  it('match voice and text (sanitized room ids)', () => {
    expect(vivoxChannelKind('match-Room_42.a(1)~')).toBe('match-voice');
    expect(vivoxChannelKind('privatematch-6b1bc19dd1a2fa510435b04d')).toBe(
      'match-text',
    );
  });

  it('drops a Unity environment id segment', () =>
    expect(vivoxChannelOf(ch(`global-chat.${ENV}`), ISS, DOMAIN)).toEqual({
      type: 'g',
      name: 'global-chat',
    }));

  it('keeps the channel type (echo / positional are refused later)', () =>
    expect(vivoxChannelOf(ch('global-chat', 'e'), ISS, DOMAIN)?.type).toBe(
      'e',
    ));

  it.each([
    ['another issuer', ch('global-chat', 'g', 'other-issuer')],
    ['another domain', ch('global-chat', 'g', ISS, 'evil.vivox.com')],
    ['no name', ch('')],
    ['too long', ch('match-' + 'a'.repeat(180))],
    ['a user URI', FROM],
  ])('null for %s', (_, uri) =>
    expect(vivoxChannelOf(uri, ISS, DOMAIN)).toBeNull(),
  );

  it.each([
    'global-chat-2',
    'match-',
    'privatematch-',
    'match-a b',
    'match-a/b',
    'lobby',
    'admin',
  ])('kind null for %p', (name) => expect(vivoxChannelKind(name)).toBeNull());
});
