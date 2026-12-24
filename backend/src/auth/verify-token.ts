import * as crypto from "crypto";

export interface TokenClaims {
  sub: string;
  login: string;
  name?: string;
  email?: string;
}

const CLOCK_SKEW_S = 30;

/**
 * Checks a token made by the website (frontend/app/api/iris-token/route.ts):
 * a JWT signed with HMAC-SHA256 and the secret both sides share. Returns null
 * for anything that is not valid right now.
 */
export function verifyToken(token: string, secret: string): TokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;

  const expected = crypto.createHmac("sha256", secret).update(`${header}.${payload}`).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;

  try {
    const { alg } = decode(header);
    const c = decode(payload);
    const valid =
      alg === "HS256" && c.iss === "iris-web" && c.aud === "iris-api" &&
      typeof c.exp === "number" && c.exp + CLOCK_SKEW_S > Date.now() / 1000 &&
      typeof c.sub === "string" && c.sub !== "" && typeof c.login === "string" && c.login !== "";
    return valid ? (c as unknown as TokenClaims) : null;
  } catch {
    return null;
  }
}

const decode = (part: string): Record<string, unknown> => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
