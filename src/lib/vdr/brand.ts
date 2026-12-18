import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { externalProject } from "@/lib/project-mask";
import type { VdrLoginBrand } from "@/components/vdr-site/VdrLoginView";

export const BRAND_MAX_BYTES = 8 * 1024 * 1024;
export const BRAND_MIME = ["image/png", "image/jpeg", "image/webp"];

/** 从登录页的 next 参数（如 /p/<id>/vdr）或 room 参数中解析项目 */
export function roomFrom(room?: string | null, next?: string | null) {
  if (room && /^[0-9a-f-]{36}$/i.test(room)) return room;
  const m = next?.match(/^\/p\/([0-9a-f-]{36})(\/|$|\?)/i);
  return m?.[1] ?? null;
}

export const brandImageUrl = (projectId: string, v?: number) => `/vdr-brand/${projectId}${v ? `?v=${v}` : ""}`;

/** 登录页品牌区：图片 + 标题（默认对外显示名称，不泄露真实项目名）+ 副标题 */
export async function loadLoginBrand(projectId: string | null): Promise<VdrLoginBrand & { projectId: string | null }> {
  if (!projectId) return { projectId: null };
  const [p] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!p) return { projectId: null };
  const b = p.settings?.vdrBrand ?? null;
  const ext = externalProject(p);
  return {
    projectId: p.id,
    imageUrl: b?.key ? brandImageUrl(p.id, b.v) : null,
    title: b?.title?.trim() || ext.name,
    subtitle: b?.subtitle?.trim() || null,
  };
}
