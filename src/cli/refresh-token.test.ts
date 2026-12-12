import { request } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../config.js';
import { CALENDAR_EVENTS_READONLY_SCOPE } from '../google/oauth.js';
import { type AuthCodeClient, obtainRefreshToken, readClientCredentials } from './refresh-token.js';

function fakeClient(refreshToken: string | null = 'refresh-123') {
  const client = {
    generateCodeVerifierAsync: vi.fn<AuthCodeClient['generateCodeVerifierAsync']>(async () => ({
      codeVerifier: 'verifier-xyz',
      codeChallenge: 'challenge-xyz',
    })),
    generateAuthUrl: vi.fn<AuthCodeClient['generateAuthUrl']>(
      (options) => `https://accounts.example/auth?state=${options.state}`,
    ),
    getToken: vi.fn<AuthCodeClient['getToken']>(async () => ({
      tokens: { refresh_token: refreshToken },
    })),
  };
  return client;
}

/** Starts the flow and returns what the browser would be redirected to. */
async function start(client: ReturnType<typeof fakeClient>, timeoutMs?: number) {
  const printed = Promise.withResolvers<void>();
  const result = obtainRefreshToken({ client, print: () => printed.resolve(), timeoutMs });
  // Rejections are asserted later; this stops them counting as unhandled in the meantime.
  result.catch(() => {});
  await printed.promise;
  const options = client.generateAuthUrl.mock.calls[0]?.[0];
  if (!options) throw new Error('auth URL was not generated');
  const redirect = (params: Record<string, string>) =>
    fetch(`${options.redirect_uri}/?${new URLSearchParams(params).toString()}`);
  return { result, options, redirect };
}

describe('obtainRefreshToken', () => {
  it('asks for offline read-only access to events with a loopback redirect', async () => {
    const client = fakeClient();
    const { result, options, redirect } = await start(client);
    expect(options).toMatchObject({
      access_type: 'offline',
      prompt: 'consent',
      scope: [CALENDAR_EVENTS_READONLY_SCOPE],
    });
    expect(CALENDAR_EVENTS_READONLY_SCOPE).toBe(
      'https://www.googleapis.com/auth/calendar.events.readonly',
    );
    expect(options.redirect_uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    await redirect({ state: options.state, code: 'abc' });
    await result;
  });

  it('exchanges the returned code for the refresh token', async () => {
    const client = fakeClient();
    const { result, options, redirect } = await start(client);
    const page = await redirect({ state: options.state, code: 'auth-code' });

    expect(page.status).toBe(200);
    await expect(result).resolves.toBe('refresh-123');
    expect(client.getToken).toHaveBeenCalledWith({
      code: 'auth-code',
      redirect_uri: options.redirect_uri,
      codeVerifier: 'verifier-xyz',
    });
  });

  it('sends a S256 PKCE challenge and proves it with the matching verifier', async () => {
    const client = fakeClient();
    const { result, options, redirect } = await start(client);
    expect(options).toMatchObject({
      code_challenge: 'challenge-xyz',
      code_challenge_method: 'S256',
    });
    await redirect({ state: options.state, code: 'abc' });
    await result;
    expect(client.getToken).toHaveBeenCalledWith(
      expect.objectContaining({ codeVerifier: 'verifier-xyz' }),
    );
  });

  it('refuses to start without a PKCE challenge', async () => {
    const client = fakeClient();
    client.generateCodeVerifierAsync.mockResolvedValueOnce({ codeVerifier: 'verifier-xyz' });
    await expect(obtainRefreshToken({ client, print: () => {} })).rejects.toThrow('PKCE');
    expect(client.generateAuthUrl).not.toHaveBeenCalled();
  });

  it('ignores requests with the wrong state and keeps waiting', async () => {
    const client = fakeClient();
    const { result, options, redirect } = await start(client);
    expect((await redirect({ state: 'forged', code: 'evil' })).status).toBe(400);
    await redirect({ state: options.state, code: 'good' });
    await expect(result).resolves.toBe('refresh-123');
    expect(client.getToken).toHaveBeenCalledTimes(1);
    expect(client.getToken).toHaveBeenCalledWith(expect.objectContaining({ code: 'good' }));
  });

  it('turns away a request path that is not a valid URL', async () => {
    const { result, options, redirect } = await start(fakeClient());
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(options.redirect_uri, { path: '//' }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
        .on('error', reject)
        .end();
    });
    expect(status).toBe(400);
    await redirect({ state: options.state, code: 'abc' });
    await expect(result).resolves.toBe('refresh-123');
  });

  it('fails when the user denies access', async () => {
    const { result, options, redirect } = await start(fakeClient());
    await redirect({ state: options.state, error: 'access_denied' });
    await expect(result).rejects.toThrow('access_denied');
  });

  it('fails when Google returns no refresh token', async () => {
    const { result, options, redirect } = await start(fakeClient(null));
    await redirect({ state: options.state, code: 'abc' });
    await expect(result).rejects.toThrow('did not return a refresh token');
  });

  it('gives up after the timeout', async () => {
    const { result } = await start(fakeClient(), 20);
    await expect(result).rejects.toThrow('Timed out');
  });
});

describe('readClientCredentials', () => {
  it('needs only the client ID and secret', () => {
    expect(
      readClientCredentials({ GOOGLE_CLIENT_ID: ' id ', GOOGLE_CLIENT_SECRET: 'secret' }),
    ).toEqual({ clientId: 'id', clientSecret: 'secret' });
  });

  it('names whatever is missing', () => {
    expect(() => readClientCredentials({ GOOGLE_CLIENT_SECRET: 'secret' })).toThrow(
      new ConfigError(['GOOGLE_CLIENT_ID']),
    );
  });
});
