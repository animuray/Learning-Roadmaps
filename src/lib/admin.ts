import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Админка: вход по ADMIN_LOGIN и ADMIN_PASSWORD из .env, отдельно от учётных записей сайта.
 * Сессия — подписанная кука со сроком действия; подпись — HMAC на AUTH_SECRET.
 */
const COOKIE = "lr_admin";
const TTL_MS = 12 * 60 * 60 * 1000;

export function adminConfigured(): boolean {
  return !!(process.env.ADMIN_LOGIN && process.env.ADMIN_PASSWORD);
}

function secret(): string {
  return `${process.env.AUTH_SECRET ?? ""}:${process.env.ADMIN_PASSWORD ?? ""}`;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

const sha = (s: string) => createHash("sha256").update(s).digest();

/** Сравнение без утечки по времени. */
export function checkAdminCredentials(login: string, password: string): boolean {
  if (!adminConfigured()) return false;
  const okLogin = timingSafeEqual(sha(login), sha(process.env.ADMIN_LOGIN!));
  const okPassword = timingSafeEqual(sha(password), sha(process.env.ADMIN_PASSWORD!));
  return okLogin && okPassword;
}

export async function startAdminSession() {
  const exp = String(Date.now() + TTL_MS);
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: TTL_MS / 1000,
    secure: process.env.AUTH_URL?.startsWith("https://") ?? false,
  });
}

export async function endAdminSession() {
  (await cookies()).delete(COOKIE);
}

export async function isAdmin(): Promise<boolean> {
  if (!adminConfigured()) return false;
  const raw = (await cookies()).get(COOKIE)?.value ?? "";
  const [exp, sig] = raw.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = sign(exp);
  return sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}
