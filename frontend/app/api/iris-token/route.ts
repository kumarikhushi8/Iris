import { createHmac } from "node:crypto";
import { auth } from "@/auth";

const LIFETIME_S = 10 * 60;

/**
 * A short-lived token that proves to the Iris API who is signed in here.
 * Checked by backend/src/auth/verify-token.ts with the same IRIS_API_SECRET.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  const session = await auth();
  if (!session?.githubId || !session.login) {
    return Response.json({ message: "Please sign in again." }, { status: 401, headers });
  }
  const secret = process.env.IRIS_API_SECRET ?? "";
  if (secret.length < 32) {
    console.error("IRIS_API_SECRET is missing or shorter than 32 characters, so nobody can use the Iris API.");
    return Response.json({ message: "Sign-in isn’t set up on this site yet." }, { status: 503, headers });
  }

  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "iris-web",
    aud: "iris-api",
    sub: session.githubId,
    login: session.login,
    name: session.user?.name ?? undefined,
    email: session.user?.email ?? undefined,
    iat: now,
    exp: now + LIFETIME_S,
  })}`;
  const token = `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
  return Response.json({ token, expiresIn: LIFETIME_S }, { headers });
}
