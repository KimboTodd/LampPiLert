import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { Auth } from 'googleapis';
import { ConfigError } from '../config.js';
import { CALENDAR_EVENTS_READONLY_SCOPE, type OAuthClientCredentials } from '../google/oauth.js';

/** The part of google-auth-library's OAuth2Client the auth-code flow uses. */
export interface AuthCodeClient {
  generateCodeVerifierAsync(): Promise<{ codeVerifier: string; codeChallenge?: string }>;
  generateAuthUrl(options: {
    access_type: 'offline';
    prompt: 'consent';
    scope: string[];
    state: string;
    redirect_uri: string;
    code_challenge: string;
    code_challenge_method: Auth.CodeChallengeMethod;
  }): string;
  getToken(options: {
    code: string;
    redirect_uri: string;
    codeVerifier: string;
  }): Promise<{ tokens: { refresh_token?: string | null } }>;
}

export interface RefreshTokenFlowOptions {
  client: AuthCodeClient;
  print: (text: string) => void;
  timeoutMs?: number;
}

export function readClientCredentials(env: NodeJS.ProcessEnv): OAuthClientCredentials {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const missing = [
    ...(clientId ? [] : ['GOOGLE_CLIENT_ID']),
    ...(clientSecret ? [] : ['GOOGLE_CLIENT_SECRET']),
  ];
  if (missing.length > 0) throw new ConfigError(missing);
  return { clientId, clientSecret };
}

/**
 * Runs Google's installed-app flow with a loopback redirect: prints the consent URL, waits for
 * the browser to come back to a one-off local server, and exchanges the code for a refresh token.
 * PKCE (S256) binds the code to this run, as Google recommends for desktop apps.
 */
export async function obtainRefreshToken({
  client,
  print,
  timeoutMs = 5 * 60_000,
}: RefreshTokenFlowOptions): Promise<string> {
  const state = randomBytes(16).toString('hex');
  const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
  if (!codeChallenge) throw new Error('No PKCE code challenge was generated');
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  try {
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('No loopback port');
    const redirectUri = `http://127.0.0.1:${address.port}`;
    const authUrl = client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: [CALENDAR_EVENTS_READONLY_SCOPE],
      state,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: Auth.CodeChallengeMethod.S256,
    });
    print(`Open this URL in a browser on this computer and allow access:\n\n${authUrl}\n`);

    const code = await waitForCode(server, state, timeoutMs);
    const { tokens } = await client.getToken({ code, redirect_uri: redirectUri, codeVerifier });
    if (!tokens.refresh_token) {
      throw new Error(
        'Google did not return a refresh token. Remove the app at https://myaccount.google.com/permissions and run this again.',
      );
    }
    return tokens.refresh_token;
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

function waitForCode(server: Server, state: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for the browser to finish signing in')),
      timeoutMs,
    );
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      settle();
    };

    server.on('request', (req, res) => {
      const url = URL.parse(req.url ?? '/', 'http://127.0.0.1');
      // Anything without our state (favicon, a stray, forged or unparsable request) is turned away.
      if (url?.pathname !== '/' || url.searchParams.get('state') !== state) {
        res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Unexpected request.');
        return;
      }
      const error = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      if (error || !code) {
        res.writeHead(400, { 'Content-Type': 'text/plain' }).end('Sign-in was not completed.');
        finish(() => reject(new Error(`Google sign-in failed: ${error ?? 'no code returned'}`)));
        return;
      }
      res
        .writeHead(200, { 'Content-Type': 'text/plain' })
        .end('LampPiLert is authorized. You can close this tab.');
      finish(() => resolve(code));
    });
  });
}
