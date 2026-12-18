import { eq } from "drizzle-orm";
import { db } from "@/db";
import { projects } from "@/db/schema";
import { readStored } from "@/lib/vdr/storage";

export const dynamic = "force-dynamic";

/** VDR 登录页品牌图片（公开读取：登录前即需显示；仅返回项目管理员主动上传的品牌图） */
export async function GET(_: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return new Response("Not found", { status: 404 });
  const [p] = await db.select({ settings: projects.settings }).from(projects).where(eq(projects.id, projectId)).limit(1);
  const b = p?.settings?.vdrBrand;
  if (!b?.key || !b.storage) return new Response("Not found", { status: 404 });
  try {
    const buf = await readStored(b.storage, b.key);
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": b.mime || "image/jpeg",
        "Cache-Control": "public, max-age=300, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
