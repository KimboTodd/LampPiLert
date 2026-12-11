import { Auth } from 'googleapis';
import type { Config } from '../config.js';

export const CALENDAR_READONLY_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

export interface OAuthClientCredentials {
  clientId: string;
  clientSecret: string;
}

export function createOAuthClient({
  clientId,
  clientSecret,
}: OAuthClientCredentials): Auth.OAuth2Client {
  return new Auth.OAuth2Client({ clientId, clientSecret });
}

/** An OAuth client that trades the stored refresh token for access tokens as needed. */
export function authorizedOAuthClient(
  google: Pick<Config['google'], 'clientId' | 'clientSecret' | 'refreshToken'>,
): Auth.OAuth2Client {
  const client = createOAuthClient(google);
  client.setCredentials({ refresh_token: google.refreshToken });
  return client;
}
