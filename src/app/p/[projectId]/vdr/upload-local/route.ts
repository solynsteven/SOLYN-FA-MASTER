import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { vdrFiles, vdrFolders, trackerItems } from "@/db/schema";
import { uploadGuard } from "@/lib/vdr/access";
import { saveLocal, storageMode, STORAGE_MISSING } from "@/lib/vdr/storage";
import { logVdr } from "@/lib/vdr/events";
import { newFileKey, sveEncrypt } from "@/lib/vdr/file-crypto";

export const runtime = "nodejs";

/** 本地开发用：未配置 Vercel Blob 时，文件经服务器写入本地目录 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const mode = storageMode();
  if (mode === "none") return NextResponse.json({ error: STORAGE_MISSING }, { status: 400 });
  if (mode !== "local") return NextResponse.json({ error: "已启用 Vercel Blob，请刷新页面后重试" }, { status: 400 });
  const fd = await req.formData();
  const file = fd.get("file");
  const folderId = String(fd.get("folderId") ?? "");
  let a;
  try { a = (await uploadGuard(projectId, folderId)).access; } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "无权上传" }, { status: 403 }); }
  if (!(file instanceof File)) return NextResponse.json({ error: "缺少文件" }, { status: 400 });
  const [folder] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, folderId), eq(vdrFolders.projectId, projectId), isNull(vdrFolders.deletedAt)));
  if (!folder) return NextResponse.json({ error: "目录不存在" }, { status: 400 });
  const taskCode = String(fd.get("taskCode") ?? "").trim() || null;
  const ddCode = String(fd.get("ddCode") ?? "").trim() || null;
  for (const [mk, code, label] of [["fa", taskCode, "项目任务编码"], ["dd", ddCode, "材料编码"]] as const) {
    if (!code) continue;
    const rows = await db.select({ id: trackerItems.id }).from(trackerItems).where(and(eq(trackerItems.projectId, projectId), eq(trackerItems.moduleKey, mk), eq(trackerItems.externalKey, code), isNull(trackerItems.deletedAt))).limit(1);
    if (!rows.length) return NextResponse.json({ error: `${label}「${code}」不存在` }, { status: 400 });
  }
  // 静态加密：生成文件专属数据密钥，加密后才写入存储
  const id = randomUUID();
  const { dek, enc } = newFileKey(projectId, id);
  const key = `vdr/${projectId}/${id}.sve`;
  await saveLocal(key, sveEncrypt(Buffer.from(await file.arrayBuffer()), dek, id));
  const [f] = await db.insert(vdrFiles).values({
    id, enc, projectId, folderId, name: file.name.replace(/[\\/:*?"<>|]/g, "_"), size: file.size, contentType: file.type || null, storage: "local", storageKey: key,
    taskCode, ddCode, description: String(fd.get("description") ?? "").trim() || null, uploadedBy: a.user.id,
  }).returning();
  await logVdr(projectId, a.user.id, "upload", { fileId: f.id, folderId, detail: { name: f.name, size: f.size } });
  return NextResponse.json({ id: f.id });
}
