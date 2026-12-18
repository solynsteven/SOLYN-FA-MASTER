import "server-only";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects, vdrInvitations } from "@/db/schema";
import type { ProjectKind } from "@/db/schema";
import { hashToken } from "./vdr/token";

/**
 * 站点与域名：
 * - SITE_URL       FA MASTER 主站（如 https://fa.solynadvisory.com）
 * - VDR_SITE_URL   VDR 独立站（如 https://vdr.solynadvisory.com），与主站是同一个部署，按访问域名区分
 * 两个变量都可以只写域名，会自动补 https://
 */
export function normOrigin(env?: string | null): string | null {
  const v = env?.trim();
  if (!v) return null;
  const withProto = /^https?:\/\//i.test(v) ? v : `${/^(localhost|127\.|[\w.-]+\.localhost)/.test(v) ? "http" : "https"}://${v}`;
  try {
    return new URL(withProto).origin;
  } catch {
    return null;
  }
}

export const faOrigin = () => normOrigin(process.env.SITE_URL);
export const vdrOrigin = () => normOrigin(process.env.VDR_SITE_URL);

export async function requestOrigin() {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host && /^(localhost|127\.|[\w.-]+\.localhost)/.test(host) ? "http" : "https");
    if (host) return `${proto}://${host}`;
  } catch {}
  return "http://localhost:3000";
}

async function requestHost() {
  try {
    const h = await headers();
    return (h.get("x-forwarded-host") ?? h.get("host") ?? "").toLowerCase();
  } catch {
    return "";
  }
}

/** 当前请求是否来自 VDR 独立域名 */
export async function isVdrSite() {
  const v = vdrOrigin();
  if (!v) return false;
  return new URL(v).host.toLowerCase() === (await requestHost());
}

/** 某类项目对外链接（邀请邮件、分享链接）使用的站点地址 */
export async function originFor(kind: ProjectKind) {
  if (kind === "vdr") return vdrOrigin() ?? faOrigin() ?? (await requestOrigin());
  return faOrigin() ?? (await requestOrigin());
}

/** 客户端跳转用：两个站点的根地址（未配置时为空字符串 = 当前站点） */
export async function siteBases() {
  const onVdr = await isVdrSite();
  return { onVdr, fa: faOrigin() ?? "", vdr: vdrOrigin() ?? "" };
}

/**
 * 页面配色：VDR 站点、VDR 登录页、VDR 类型项目及其邀请页使用 Canopy 配色，其余为 FA 主站配色。
 * 由根布局根据 middleware 传入的 x-pathname 决定。
 */
export async function resolveTheme(): Promise<"fa" | "vdr"> {
  if (await isVdrSite()) return "vdr";
  let path = "";
  try {
    path = (await headers()).get("x-pathname") ?? "";
  } catch {}
  if (path.startsWith("/vdr-login")) return "vdr";
  const pm = path.match(/^\/p\/([0-9a-f-]{36})(\/|$)/i);
  if (pm) {
    const [p] = await db.select({ kind: projects.kind }).from(projects).where(eq(projects.id, pm[1])).limit(1).catch(() => []);
    return p?.kind === "vdr" ? "vdr" : "fa";
  }
  const im = path.match(/^\/invite\/([A-Za-z0-9_-]{20,64})/);
  if (im) {
    const [r] = await db
      .select({ kind: projects.kind })
      .from(vdrInvitations)
      .innerJoin(projects, eq(projects.id, vdrInvitations.projectId))
      .where(eq(vdrInvitations.tokenHash, hashToken(im[1])))
      .limit(1)
      .catch(() => []);
    return r?.kind === "vdr" ? "vdr" : "fa";
  }
  return "fa";
}
