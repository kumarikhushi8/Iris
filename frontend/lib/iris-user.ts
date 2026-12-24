import { api } from "./api";

const STORAGE_KEY = "iris_user";

interface Identity { githubId: string; name?: string | null; email?: string | null }

/**
 * FR-1: makes sure a User row exists for this GitHub account and returns its
 * Iris id. The id is cached together with the GitHub id it belongs to, so
 * signing in as someone else on the same browser never reuses the old one.
 */
export async function resolveIrisUserId({ githubId, name, email }: Identity): Promise<string> {
  const cached = read();
  if (cached?.githubId === githubId) return cached.id;

  const user = await api<{ id: string }>("/users/upsert", {
    method: "POST",
    body: { githubId, name: name ?? undefined, email: email ?? undefined },
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ githubId, id: user.id }));
  } catch {
    // Storage can be blocked; the id is simply looked up again next time.
  }
  return user.id;
}

function read(): { githubId: string; id: string } | null {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return null;
  }
}
