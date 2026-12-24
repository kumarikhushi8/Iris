import { UnauthorizedException, ServiceUnavailableException } from "@nestjs/common";
import * as crypto from "crypto";
import { AuthGuard } from "./auth.guard";

const SECRET = "x".repeat(32);
const now = () => Math.floor(Date.now() / 1000);
const claims = (over = {}) => ({ iss: "iris-web", aud: "iris-api", sub: "77", login: "me", name: "Me", iat: now(), exp: now() + 600, ...over });
function sign(payload: object, secret = SECRET, header: object = { alg: "HS256", typ: "JWT" }) {
  const body = [header, payload].map((p) => Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
  return `${body}.${crypto.createHmac("sha256", secret).update(body).digest("base64url")}`;
}

function setup(secret: string | undefined = SECRET, isPublic = false) {
  const users = { resolve: jest.fn().mockResolvedValue("user-uuid") };
  const guard = new AuthGuard({ getAllAndOverride: () => isPublic } as any, { get: () => secret } as any, users as any);
  const check = async (headers: Record<string, string>) => {
    const req: any = { headers };
    const ok = await guard.canActivate({ switchToHttp: () => ({ getRequest: () => req }), getHandler: () => null, getClass: () => null } as any);
    return { ok, req };
  };
  return { users, check };
}

describe("AuthGuard", () => {
  it("lets a signed-in person through as themselves", async () => {
    const { check, users } = setup();
    const { ok, req } = await check({ authorization: `Bearer ${sign(claims())}` });
    expect(ok).toBe(true);
    expect(req.user).toEqual({ id: "user-uuid", githubId: "77", login: "me" });
    expect(users.resolve).toHaveBeenCalledWith({ githubId: "77", name: "Me", email: undefined });
  });

  it.each<[string, Record<string, string>]>([
    ["no token", {}],
    ["only the old X-User-Id header", { "x-user-id": "someone-else" }],
    ["garbage", { authorization: "Bearer nope" }],
    ["another secret", { authorization: `Bearer ${sign(claims(), "y".repeat(32))}` }],
    ["an unsigned token", { authorization: `Bearer ${sign(claims(), SECRET, { alg: "none" }).replace(/[^.]+$/, "")}` }],
    ["an expired token", { authorization: `Bearer ${sign(claims({ exp: now() - 120 }))}` }],
    ["no expiry", { authorization: `Bearer ${sign(claims({ exp: undefined }))}` }],
    ["a token for something else", { authorization: `Bearer ${sign(claims({ aud: "other" }))}` }],
    ["no user", { authorization: `Bearer ${sign(claims({ sub: "" }))}` }],
    ["a changed user", { authorization: `Bearer ${(() => { const t = sign(claims()).split("."); t[1] = Buffer.from(JSON.stringify(claims({ sub: "1" }))).toString("base64url"); return t.join("."); })()}` }],
  ])("refuses %s", async (_name, headers) => {
    const { check, users } = setup();
    await expect(check(headers)).rejects.toThrow(UnauthorizedException);
    expect(users.resolve).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "too-short"])("refuses everyone when the secret is %p, rather than trusting anyone", async (secret) => {
    const users = { resolve: jest.fn() };
    const guard = new AuthGuard({ getAllAndOverride: () => false } as any, { get: () => secret } as any, users as any);
    const ctx: any = { switchToHttp: () => ({ getRequest: () => ({ headers: { authorization: `Bearer ${sign(claims(), secret || "k")}` } }) }), getHandler: () => null, getClass: () => null };
    await expect(guard.canActivate(ctx)).rejects.toThrow(ServiceUnavailableException);
  });

  it("leaves public routes open", async () => {
    await expect(setup(SECRET, true).check({})).resolves.toMatchObject({ ok: true });
  });
});
