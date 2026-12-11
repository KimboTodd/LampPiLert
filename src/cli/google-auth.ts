import { createOAuthClient } from '../google/oauth.js';
import { obtainRefreshToken, readClientCredentials } from './refresh-token.js';

try {
  const client = createOAuthClient(readClientCredentials(process.env));
  const refreshToken = await obtainRefreshToken({ client, print: (text) => console.log(text) });
  console.log(
    `Refresh token (set it as GOOGLE_REFRESH_TOKEN in the NAS env file; never commit it):\n\n${refreshToken}\n`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
