"use server";

import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, isNotNull, desc, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { vdrFolders, vdrFiles, vdrPermissions, vdrEvents, users, trackerItems, vdrAnnotations, projectMembers } from "@/db/schema";
import type { VdrGroup, VdrCap, VdrSecurity, VdrDownloadMode, VdrFileEnc } from "@/db/schema";
import { run } from "@/lib/action";
import { loadVdr, setPhaseUnlocked, phaseIsOpen, faTaskStatuses, requireVdr, capsResolver } from "@/lib/vdr/access";
import { logVdr } from "@/lib/vdr/events";
import { deleteStored, headStored, storageMode, blobAccess } from "@/lib/vdr/storage";
import { has, levelOf, normCaps, ALL_CAPS } from "@/lib/vdr/caps";
import { createInvitation } from "@/lib/vdr/invites";
import { newFileKey, unwrapDek } from "@/lib/vdr/file-crypto";
import { sveEncryptedSize } from "@/lib/vdr/sve";

/** 数据室操作统一入口：先过门禁（管理员除外），manage = true 时仅项目管理员 */
async function guard(projectId: string, manage: boolean) {
  const c = await requireVdr(projectId, { manage });
  return { ...c, user: c.access.user, canManage: c.isManager };
}

/** 非管理员操作文件 / 目录时校验权限开关 */
async function guardCap(projectId: string, need: VdrCap, target: { fileId?: string; folderId?: string }) {
  const c = await guard(projectId, false);
  const data = await loadVdr(projectId);
  const file = target.fileId ? data.files.find((f) => f.id === target.fileId) : undefined;
  const folderId = file?.folderId ?? target.folderId;
  if (!folderId || !data.folders.some((f) => f.id === folderId)) throw new Error("对象不存在");
  if (c.isManager) return { c, file, data };
  const R = capsResolver(c, data);
  const caps = file ? R.fileCaps(file) : R.folderCaps(folderId);
  if (!has(caps, need)) throw new Error("没有执行此操作的权限");
  const phase = R.phaseOf(folderId);
  if (!phase || !phaseIsOpen(phase, await faTaskStatuses(projectId))) throw new Error("该 Phase 区尚未开放");
  return { c, file, data };
}
const refresh = (projectId: string) => {
  revalidatePath(`/p/${projectId}/vdr`, "layout");
  revalidatePath(`/p/${projectId}/settings`);
};
const cleanName = (s: string) => {
  const n = s.trim().replace(/[\\/:*?"<>|]/g, "_");
  if (!n) throw new Error("名称不能为空");
  if (n.length > 120) throw new Error("名称过长");
  return n;
};

/* ------------------------------ Phase 区 ------------------------------ */

type PhaseInput = { name: string; password?: string | null; openMode: "closed" | "open" | "by_task"; openTaskCode?: string | null; openTrigger?: "started" | "done" };

export async function createPhase(projectId: string, input: PhaseInput) {
  return run(async () => {
    const a = await guard(projectId, true);
    const siblings = await db.select({ s: vdrFolders.sortOrder }).from(vdrFolders).where(and(eq(vdrFolders.projectId, projectId), isNull(vdrFolders.parentId)));
    if (input.openMode === "by_task" && !input.openTaskCode) throw new Error("请选择用于判断开放的 FA 任务");
    const [p] = await db.insert(vdrFolders).values({
      projectId, parentId: null, isPhase: true, name: cleanName(input.name), sortOrder: Math.max(0, ...siblings.map((x) => x.s)) + 10,
      passwordHash: input.password ? await bcrypt.hash(input.password, 10) : null,
      openMode: input.openMode, openTaskCode: input.openTaskCode || null, openTrigger: input.openTrigger ?? "started", createdBy: a.user.id,
    }).returning();
    await logVdr(projectId, a.user.id, "phase_create", { folderId: p.id, detail: { name: p.name, openMode: p.openMode, password: !!input.password } });
    refresh(projectId);
    return { id: p.id };
  }, "Phase 区已创建");
}

export async function updatePhase(projectId: string, phaseId: string, input: PhaseInput & { changePassword: boolean }) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [p] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, phaseId), eq(vdrFolders.projectId, projectId)));
    if (!p || !p.isPhase) throw new Error("Phase 区不存在");
    if (input.openMode === "by_task" && !input.openTaskCode) throw new Error("请选择用于判断开放的 FA 任务");
    const patch: Partial<typeof vdrFolders.$inferInsert> = {
      name: cleanName(input.name), openMode: input.openMode, openTaskCode: input.openTaskCode || null, openTrigger: input.openTrigger ?? "started", updatedAt: new Date(),
    };
    if (input.changePassword) {
      patch.passwordHash = input.password ? await bcrypt.hash(input.password, 10) : null;
      patch.passwordVersion = p.passwordVersion + 1; // 已解锁的会话需重新输入
    }
    await db.update(vdrFolders).set(patch).where(eq(vdrFolders.id, phaseId));
    await logVdr(projectId, a.user.id, "phase_update", { folderId: phaseId, detail: { name: patch.name, openMode: patch.openMode, passwordChanged: input.changePassword } });
    refresh(projectId);
  }, "Phase 设置已保存");
}

export async function unlockPhase(projectId: string, phaseId: string, password: string) {
  return run(async () => {
    const a = await guard(projectId, false);
    const [p] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, phaseId), eq(vdrFolders.projectId, projectId), isNull(vdrFolders.deletedAt)));
    if (!p || !p.isPhase) throw new Error("Phase 区不存在");
    if (!a.canManage && !phaseIsOpen(p, await faTaskStatuses(projectId))) throw new Error("该 Phase 区尚未开放");
    if (!p.passwordHash) return;
    if (!(await bcrypt.compare(password, p.passwordHash))) {
      await new Promise((r) => setTimeout(r, 500));
      await logVdr(projectId, a.user.id, "phase_unlock", { folderId: phaseId, detail: { ok: false } });
      throw new Error("密码不正确");
    }
    await setPhaseUnlocked(p, a.user.id);
    await logVdr(projectId, a.user.id, "phase_unlock", { folderId: phaseId, detail: { ok: true } });
    refresh(projectId);
  });
}

/* ------------------------------ 目录 ------------------------------ */

export async function createFolder(projectId: string, parentId: string, name: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [parent] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, parentId), eq(vdrFolders.projectId, projectId), isNull(vdrFolders.deletedAt)));
    if (!parent) throw new Error("上级目录不存在");
    const n = cleanName(name);
    const sib = await db.select({ name: vdrFolders.name, s: vdrFolders.sortOrder }).from(vdrFolders).where(and(eq(vdrFolders.parentId, parentId), isNull(vdrFolders.deletedAt)));
    if (sib.some((x) => x.name === n)) throw new Error("同级已存在同名目录");
    const [f] = await db.insert(vdrFolders).values({ projectId, parentId, name: n, sortOrder: Math.max(0, ...sib.map((x) => x.s)) + 10, createdBy: a.user.id }).returning();
    await logVdr(projectId, a.user.id, "folder_create", { folderId: f.id, detail: { name: n, parentId } });
    refresh(projectId);
    return { id: f.id };
  }, "目录已创建");
}

export async function renameFolder(projectId: string, folderId: string, name: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [f] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, folderId), eq(vdrFolders.projectId, projectId)));
    if (!f) throw new Error("目录不存在");
    const n = cleanName(name);
    await db.update(vdrFolders).set({ name: n, updatedAt: new Date() }).where(eq(vdrFolders.id, folderId));
    await logVdr(projectId, a.user.id, "folder_rename", { folderId, detail: { from: f.name, to: n } });
    refresh(projectId);
  }, "已重命名");
}

/** 删除目录：连同所有下级目录与文件一起移入回收站（同一批次，可整体恢复） */
export async function deleteFolder(projectId: string, folderId: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const { folders, files } = await loadVdr(projectId);
    const root = folders.find((f) => f.id === folderId);
    if (!root) throw new Error("目录不存在");
    const ids = new Set([folderId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const f of folders) if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) { ids.add(f.id); grew = true; }
    }
    const batch = randomUUID();
    const now = new Date();
    const fileIds = files.filter((x) => ids.has(x.folderId)).map((x) => x.id);
    await db.update(vdrFolders).set({ deletedAt: now, deletedBy: a.user.id, deleteBatch: batch }).where(inArray(vdrFolders.id, [...ids]));
    if (fileIds.length) await db.update(vdrFiles).set({ deletedAt: now, deletedBy: a.user.id, deleteBatch: batch }).where(inArray(vdrFiles.id, fileIds));
    await logVdr(projectId, a.user.id, "folder_delete", { folderId, detail: { name: root.name, folders: ids.size, files: fileIds.length, batch } });
    refresh(projectId);
  }, "目录已移入回收站（可在「项目管理 → VDR 回收站」恢复）");
}

/* ------------------------------ 文件 ------------------------------ */

async function validateCodes(projectId: string, taskCode?: string | null, ddCode?: string | null) {
  const check = async (mk: "fa" | "dd", code: string, label: string) => {
    const rows = await db.select({ id: trackerItems.id }).from(trackerItems)
      .where(and(eq(trackerItems.projectId, projectId), eq(trackerItems.moduleKey, mk), eq(trackerItems.externalKey, code), isNull(trackerItems.deletedAt))).limit(1);
    if (!rows.length) throw new Error(`${label}「${code}」不存在`);
  };
  if (taskCode) await check("fa", taskCode, "项目任务编码");
  if (ddCode) await check("dd", ddCode, "材料编码");
}

export type RegisterInput = {
  folderId: string; name: string; key: string; size: number; contentType: string | null; taskCode?: string | null; ddCode?: string | null; description?: string | null;
  /** 浏览器端加密上传：prepareUpload 签发的文件 ID 与封装后的数据密钥 */
  fileId: string; enc: VdrFileEnc;
};

/**
 * 上传前签发文件专属数据密钥：浏览器用它在本地加密文件后再上传，存储中只有密文。
 * 返回的封装密钥绑定了「项目 ID + 文件 ID」，登记时由服务器校验。
 */
export async function prepareUpload(projectId: string, folderId: string) {
  return run(async () => {
    await guardCap(projectId, "upload", { folderId });
    const fileId = randomUUID();
    const { dek, enc } = newFileKey(projectId, fileId);
    return { fileId, dek: dek.toString("base64"), enc };
  });
}

/** Vercel Blob 直传完成后登记文件（服务器再次核验存储中的对象） */
export async function registerFile(projectId: string, input: RegisterInput) {
  return run(async () => {
    const { c: a } = await guardCap(projectId, "upload", { folderId: input.folderId });
    if (storageMode() !== "blob") throw new Error("当前未启用 Vercel Blob");
    if (!input.key.includes(`vdr/${projectId}/`)) throw new Error("非法的存储路径");
    const [folder] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, input.folderId), eq(vdrFolders.projectId, projectId), isNull(vdrFolders.deletedAt)));
    if (!folder) throw new Error("目录不存在");
    await validateCodes(projectId, input.taskCode, input.ddCode);
    // 校验：封装密钥确为本服务器为该文件签发；存储中的对象大小与加密后的预期一致
    if (!/^[0-9a-f-]{36}$/i.test(input.fileId) || !input.key.includes(input.fileId)) throw new Error("文件标识不正确");
    try { unwrapDek(input.enc, projectId, input.fileId); } catch { throw new Error("加密密钥校验失败，请重新上传"); }
    const h = await headStored(input.key);
    if (h.size !== sveEncryptedSize(input.size, input.enc.chunk)) throw new Error("上传的加密文件不完整，请重新上传");
    const [f] = await db.insert(vdrFiles).values({
      id: input.fileId, enc: { v: 1, alg: "AES-256-GCM", fmt: "SVE1", chunk: input.enc.chunk, kid: input.enc.kid, wrapped: input.enc.wrapped },
      projectId, folderId: input.folderId, name: cleanName(input.name), size: input.size, contentType: input.contentType,
      storage: "blob", storageKey: blobAccess === "private" ? h.pathname : h.url, taskCode: input.taskCode || null, ddCode: input.ddCode || null,
      description: input.description || null, uploadedBy: a.user.id,
    }).returning();
    await logVdr(projectId, a.user.id, "upload", { fileId: f.id, folderId: f.folderId, detail: { name: f.name, size: f.size } });
    refresh(projectId);
    return { id: f.id };
  });
}

export async function updateFile(projectId: string, fileId: string, input: { name: string; taskCode?: string | null; ddCode?: string | null; description?: string | null }) {
  return run(async () => {
    const { c: a } = await guardCap(projectId, "edit", { fileId });
    const [f] = await db.select().from(vdrFiles).where(and(eq(vdrFiles.id, fileId), eq(vdrFiles.projectId, projectId)));
    if (!f) throw new Error("文件不存在");
    await validateCodes(projectId, input.taskCode, input.ddCode);
    const patch = { name: cleanName(input.name), taskCode: input.taskCode || null, ddCode: input.ddCode || null, description: input.description || null };
    await db.update(vdrFiles).set({ ...patch, updatedAt: new Date() }).where(eq(vdrFiles.id, fileId));
    await logVdr(projectId, a.user.id, "file_update", { fileId, folderId: f.folderId, detail: { from: { name: f.name, taskCode: f.taskCode, ddCode: f.ddCode }, to: patch } });
    refresh(projectId);
  }, "文件信息已保存");
}

export async function deleteFile(projectId: string, fileId: string) {
  return run(async () => {
    const { c: a } = await guardCap(projectId, "edit", { fileId });
    const [f] = await db.select().from(vdrFiles).where(and(eq(vdrFiles.id, fileId), eq(vdrFiles.projectId, projectId), isNull(vdrFiles.deletedAt)));
    if (!f) throw new Error("文件不存在");
    await db.update(vdrFiles).set({ deletedAt: new Date(), deletedBy: a.user.id, deleteBatch: randomUUID() }).where(eq(vdrFiles.id, fileId));
    await logVdr(projectId, a.user.id, "delete", { fileId, folderId: f.folderId, detail: { name: f.name } });
    refresh(projectId);
  }, "文件已移入回收站");
}

/** 记录打印（需「打印」权限） */
export async function logPrint(projectId: string, fileId: string, pages?: number) {
  return run(async () => {
    const { c, file } = await guardCap(projectId, "print", { fileId });
    await logVdr(projectId, c.user.id, "print", { fileId, folderId: file!.folderId, detail: { name: file!.name, pages } });
  });
}

/* ------------------------------ 批注 ------------------------------ */

export async function listAnnotations(projectId: string, fileId: string) {
  return run(async () => {
    const { c } = await guardCap(projectId, "preview", { fileId });
    const rows = await db.select({ a: vdrAnnotations, name: users.name }).from(vdrAnnotations).leftJoin(users, eq(users.id, vdrAnnotations.userId))
      .where(and(eq(vdrAnnotations.fileId, fileId), isNull(vdrAnnotations.deletedAt), c.isManager ? undefined : eq(vdrAnnotations.userId, c.user.id)))
      .orderBy(vdrAnnotations.page, vdrAnnotations.createdAt);
    return rows.map(({ a, name }) => ({ id: a.id, page: a.page, body: a.body, user: name ?? "", mine: a.userId === c.user.id, at: a.createdAt.toISOString() }));
  });
}

export async function addAnnotation(projectId: string, fileId: string, page: number | null, body: string) {
  return run(async () => {
    const { c, file } = await guardCap(projectId, "annotate", { fileId });
    const t = body.trim().slice(0, 2000);
    if (!t) throw new Error("批注内容不能为空");
    const [a] = await db.insert(vdrAnnotations).values({ projectId, fileId, userId: c.user.id, page, body: t }).returning();
    await logVdr(projectId, c.user.id, "annotate", { fileId, folderId: file!.folderId, detail: { page } });
    return { id: a.id };
  });
}

export async function deleteAnnotation(projectId: string, id: string) {
  return run(async () => {
    const c = await guard(projectId, false);
    const [a] = await db.select().from(vdrAnnotations).where(and(eq(vdrAnnotations.id, id), eq(vdrAnnotations.projectId, projectId)));
    if (!a) throw new Error("批注不存在");
    if (a.userId !== c.user.id && !c.isManager) throw new Error("只能删除自己的批注");
    await db.update(vdrAnnotations).set({ deletedAt: new Date() }).where(eq(vdrAnnotations.id, id));
  });
}

/* ------------------------------ 外部分享（邀请制） ------------------------------ */

/** 分享单个文件给项目外人员：对方须通过邀请链接注册 / 登录、签署 NDA 后，仅能在线预览该文件，到期自动失效 */
export async function shareFile(projectId: string, fileId: string, input: { email: string; name?: string; days: number; allowPrint?: boolean; requireNda?: boolean }) {
  return run(async () => {
    const { c, file } = await guardCap(projectId, "share", { fileId });
    const email = input.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("邮箱格式不正确");
    const days = Math.max(1, Math.min(90, Math.round(input.days || 7)));
    const until = new Date(Date.now() + days * 86400_000);
    const caps: VdrCap[] = input.allowPrint && has(c.isManager ? ALL_CAPS : capsResolver(c, await loadVdr(projectId)).fileCaps(file!), "print") ? ["view", "preview", "print"] : ["view", "preview"];
    const [u] = await db.select().from(users).where(eq(users.email, email));
    const [m] = u ? await db.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, u.id))) : [];
    if (u && m) {
      await db.delete(vdrPermissions).where(and(eq(vdrPermissions.targetType, "file"), eq(vdrPermissions.targetId, fileId), eq(vdrPermissions.subjectType, "user"), eq(vdrPermissions.subject, u.id)));
      await db.insert(vdrPermissions).values({ projectId, targetType: "file", targetId: fileId, subjectType: "user", subject: u.id, level: levelOf(caps), caps, expiresAt: until, updatedBy: c.user.id });
      await logVdr(projectId, c.user.id, "share", { fileId, folderId: file!.folderId, detail: { name: file!.name, to: email, until: until.toISOString(), existing: true } });
      refresh(projectId);
      return { link: null as string | null, mailed: false, existing: true };
    }
    const r = await createInvitation({
      projectId, email, name: input.name ?? null, groupCode: "SHARE", organization: null, accessExpiresAt: until, linkDays: Math.min(days, 14),
      shareFileId: fileId, shareCaps: caps, note: `${c.user.name} 分享文件「${file!.name}」`, actor: c.user,
      // 只有项目管理员可免除对方的在线 NDA（如对方已线下签署）
      requireNda: c.isManager ? input.requireNda !== false : true,
    });
    await logVdr(projectId, c.user.id, "share", { fileId, folderId: file!.folderId, detail: { name: file!.name, to: email, until: until.toISOString() } });
    return { link: r.link, mailed: r.mailed, existing: false };
  });
}

/* ------------------------------ 权限 ------------------------------ */

export type PermEntry = { subjectType: "group" | "user"; subject: string; caps: VdrCap[] | null; expiresAt?: string | null };

/** 覆盖设置某个目录 / 文件上的全部权限条目；caps = null 表示“继承上级” */
export async function setPermissions(projectId: string, targetType: "folder" | "file", targetId: string, entries: PermEntry[]) {
  return run(async () => {
    const a = await guard(projectId, true);
    const table = targetType === "folder" ? vdrFolders : vdrFiles;
    const [t] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, targetId), eq(table.projectId, projectId)));
    if (!t) throw new Error("对象不存在");
    const codes = new Set(a.groups.map((g) => g.code));
    const valid = entries.filter((e) => e.caps && (e.subjectType === "user" || (codes.has(e.subject) && e.subject !== "SHARE"))).map((e) => ({ ...e, caps: normCaps(e.caps!.filter((x) => (ALL_CAPS as string[]).includes(x))) }));
    await db.delete(vdrPermissions).where(and(eq(vdrPermissions.targetType, targetType), eq(vdrPermissions.targetId, targetId)));
    if (valid.length)
      await db.insert(vdrPermissions).values(valid.map((e) => ({
        projectId, targetType, targetId, subjectType: e.subjectType, subject: e.subject, level: levelOf(e.caps), caps: e.caps,
        expiresAt: e.expiresAt ? new Date(e.expiresAt) : null, updatedBy: a.user.id,
      })));
    await logVdr(projectId, a.user.id, "permission", {
      [targetType === "folder" ? "folderId" : "fileId"]: targetId,
      detail: { targetType, entries: valid.map((e) => `${e.subjectType === "group" ? e.subject : "用户"}:${levelOf(e.caps)}`) },
    });
    refresh(projectId);
  }, "权限已保存");
}

/** 文档安全策略（围栏视图、允许的下载方式、IRM 默认值）；null 字段表示继承 */
export async function setSecurity(projectId: string, targetType: "folder" | "file", targetId: string, sec: VdrSecurity | null) {
  return run(async () => {
    const a = await guard(projectId, true);
    const table = targetType === "folder" ? vdrFolders : vdrFiles;
    const modes: VdrDownloadMode[] = ["watermark", "irm", "encrypted", "original"];
    const clean: VdrSecurity | null = sec ? {
      fence: typeof sec.fence === "boolean" ? sec.fence : null,
      downloadModes: Array.isArray(sec.downloadModes) ? sec.downloadModes.filter((m) => modes.includes(m)) : null,
      irmExpiryDays: typeof sec.irmExpiryDays === "number" ? Math.max(1, Math.min(365, Math.round(sec.irmExpiryDays))) : null,
      irmPrintLimit: typeof sec.irmPrintLimit === "number" ? Math.max(0, Math.min(99, Math.round(sec.irmPrintLimit))) : null,
    } : null;
    const empty = !clean || Object.values(clean).every((v) => v === null);
    const r = await db.update(table).set({ security: empty ? null : clean }).where(and(eq(table.id, targetId), eq(table.projectId, projectId))).returning({ id: table.id });
    if (!r.length) throw new Error("对象不存在");
    await logVdr(projectId, a.user.id, "security", { [targetType === "folder" ? "folderId" : "fileId"]: targetId, detail: { security: clean } });
    refresh(projectId);
  }, "文档安全策略已保存");
}

/* ------------------------------ 操作记录 ------------------------------ */

export async function folderLog(projectId: string, folderId: string) {
  return run(async () => {
    await guard(projectId, true);
    const fileIds = (await db.select({ id: vdrFiles.id }).from(vdrFiles).where(eq(vdrFiles.folderId, folderId))).map((x) => x.id);
    const rows = await db
      .select({ e: vdrEvents, name: users.name, fileName: vdrFiles.name })
      .from(vdrEvents)
      .leftJoin(users, eq(users.id, vdrEvents.userId))
      .leftJoin(vdrFiles, eq(vdrFiles.id, vdrEvents.fileId))
      .where(and(eq(vdrEvents.projectId, projectId), fileIds.length ? or(eq(vdrEvents.folderId, folderId), inArray(vdrEvents.fileId, fileIds)) : eq(vdrEvents.folderId, folderId)))
      .orderBy(desc(vdrEvents.createdAt))
      .limit(300);
    return rows.map(({ e, name, fileName }) => ({ id: e.id, action: e.action, at: e.createdAt.toISOString(), user: name ?? "—", file: fileName ?? (e.detail?.name as string | undefined) ?? "", detail: e.detail }));
  });
}

/* ------------------------------ 回收站 ------------------------------ */

export async function restoreFile(projectId: string, fileId: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [f] = await db.select().from(vdrFiles).where(and(eq(vdrFiles.id, fileId), eq(vdrFiles.projectId, projectId), isNotNull(vdrFiles.deletedAt)));
    if (!f) throw new Error("文件不在回收站中");
    const [folder] = await db.select().from(vdrFolders).where(eq(vdrFolders.id, f.folderId));
    if (!folder || folder.deletedAt) throw new Error("所在目录已被删除，请先恢复目录");
    await db.update(vdrFiles).set({ deletedAt: null, deletedBy: null, deleteBatch: null, updatedAt: new Date() }).where(eq(vdrFiles.id, fileId));
    await logVdr(projectId, a.user.id, "restore", { fileId, folderId: f.folderId, detail: { name: f.name } });
    refresh(projectId);
  }, "文件已恢复");
}

export async function purgeFile(projectId: string, fileId: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [f] = await db.select().from(vdrFiles).where(and(eq(vdrFiles.id, fileId), eq(vdrFiles.projectId, projectId), isNotNull(vdrFiles.deletedAt)));
    if (!f) throw new Error("文件不在回收站中");
    await deleteStored(f.storage, f.storageKey).catch(() => null);
    await db.delete(vdrPermissions).where(and(eq(vdrPermissions.targetType, "file"), eq(vdrPermissions.targetId, fileId)));
    await db.delete(vdrFiles).where(eq(vdrFiles.id, fileId));
    await logVdr(projectId, a.user.id, "purge", { fileId, folderId: f.folderId, detail: { name: f.name, size: f.size } });
    refresh(projectId);
  }, "已彻底删除");
}

export async function restoreFolder(projectId: string, folderId: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [f] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, folderId), eq(vdrFolders.projectId, projectId), isNotNull(vdrFolders.deletedAt)));
    if (!f || !f.deleteBatch) throw new Error("目录不在回收站中");
    if (f.parentId) {
      const [p] = await db.select().from(vdrFolders).where(eq(vdrFolders.id, f.parentId));
      if (!p || p.deletedAt) throw new Error("上级目录已被删除，请先恢复上级目录");
    }
    const b = f.deleteBatch;
    await db.update(vdrFolders).set({ deletedAt: null, deletedBy: null, deleteBatch: null }).where(eq(vdrFolders.deleteBatch, b));
    await db.update(vdrFiles).set({ deletedAt: null, deletedBy: null, deleteBatch: null }).where(eq(vdrFiles.deleteBatch, b));
    await logVdr(projectId, a.user.id, "folder_restore", { folderId, detail: { name: f.name } });
    refresh(projectId);
  }, "目录已恢复（含其中的文件）");
}

export async function purgeFolder(projectId: string, folderId: string) {
  return run(async () => {
    const a = await guard(projectId, true);
    const [f] = await db.select().from(vdrFolders).where(and(eq(vdrFolders.id, folderId), eq(vdrFolders.projectId, projectId), isNotNull(vdrFolders.deletedAt)));
    if (!f || !f.deleteBatch) throw new Error("目录不在回收站中");
    const fs = await db.select().from(vdrFiles).where(eq(vdrFiles.deleteBatch, f.deleteBatch));
    const folders = await db.select({ id: vdrFolders.id }).from(vdrFolders).where(eq(vdrFolders.deleteBatch, f.deleteBatch));
    for (const x of fs) await deleteStored(x.storage, x.storageKey).catch(() => null);
    const targetIds = [...fs.map((x) => x.id), ...folders.map((x) => x.id)];
    if (targetIds.length) await db.delete(vdrPermissions).where(inArray(vdrPermissions.targetId, targetIds));
    if (fs.length) await db.delete(vdrFiles).where(inArray(vdrFiles.id, fs.map((x) => x.id)));
    await db.delete(vdrFolders).where(inArray(vdrFolders.id, folders.map((x) => x.id)));
    await logVdr(projectId, a.user.id, "folder_purge", { folderId, detail: { name: f.name, folders: folders.length, files: fs.length } });
    refresh(projectId);
  }, "已彻底删除目录及其中文件");
}

export async function isPhaseOpenFor(projectId: string, phaseId: string) {
  const [p] = await db.select().from(vdrFolders).where(eq(vdrFolders.id, phaseId));
  return p ? phaseIsOpen(p, await faTaskStatuses(projectId)) : false;
}
export type { VdrGroup };

/* ------------------------------ 移动（多选） ------------------------------ */

/**
 * 移动文件 / 目录到另一个目录。
 *  perm = "inherit"：清除被移动对象自身的单独权限规则，改为继承目标目录的权限
 *  perm = "keep"   ：保留对象自身的单独权限规则（未单独设置的部分仍随新位置继承）
 * 目录只能由项目管理员移动；有「修改」权限且对目标目录有「上传」权限的用户可移动文件。
 */
export async function moveItems(projectId: string, input: { fileIds: string[]; folderIds: string[]; targetId: string; perm: "inherit" | "keep" }) {
  return run(async () => {
    const c = await guard(projectId, false);
    const data = await loadVdr(projectId);
    const byId = new Map(data.folders.map((f) => [f.id, f]));
    const target = byId.get(input.targetId);
    if (!target) throw new Error("目标目录不存在");
    const fileIds = [...new Set(input.fileIds)];
    const folderIds = [...new Set(input.folderIds)];
    if (!fileIds.length && !folderIds.length) throw new Error("请先选择要移动的文件或目录");
    if (folderIds.length && !c.isManager) throw new Error("仅项目管理员可移动目录");
    const files = fileIds.map((id) => data.files.find((f) => f.id === id));
    if (files.some((f) => !f)) throw new Error("部分文件不存在或已删除");
    const folders = folderIds.map((id) => byId.get(id));
    if (folders.some((f) => !f)) throw new Error("部分目录不存在或已删除");
    for (const f of folders) {
      if (!f!.parentId) throw new Error(`「${f!.name}」是 Phase 区，不能移动`);
      // 不能移到自身或自身的下级目录
      let p: typeof target | undefined = target;
      let guardN = 0;
      while (p && guardN++ < 60) {
        if (p.id === f!.id) throw new Error(`不能把目录「${f!.name}」移动到它自身或其下级目录中`);
        p = p.parentId ? byId.get(p.parentId) : undefined;
      }
    }
    if (!c.isManager) {
      const R = capsResolver(c, data);
      if (!has(R.folderCaps(target.id), "upload")) throw new Error("您没有向目标目录上传文件的权限");
      for (const f of files) if (!has(R.fileCaps(f!), "edit")) throw new Error(`没有移动「${f!.name}」的权限`);
      const ph = R.phaseOf(target.id);
      if (!ph || !phaseIsOpen(ph, await faTaskStatuses(projectId))) throw new Error("目标 Phase 区尚未开放");
    }
    const now = new Date();
    const movedFiles = files.filter((f) => f!.folderId !== target.id) as NonNullable<(typeof files)[number]>[];
    const movedFolders = folders.filter((f) => f!.parentId !== target.id) as NonNullable<(typeof folders)[number]>[];
    if (movedFiles.length) await db.update(vdrFiles).set({ folderId: target.id, updatedAt: now }).where(inArray(vdrFiles.id, movedFiles.map((f) => f.id)));
    if (movedFolders.length) await db.update(vdrFolders).set({ parentId: target.id, updatedAt: now }).where(inArray(vdrFolders.id, movedFolders.map((f) => f.id)));
    let cleared = 0;
    if (input.perm === "inherit") {
      if (!c.isManager) throw new Error("仅项目管理员可清除单独权限；请选择「保留原有权限」");
      if (movedFiles.length) cleared += (await db.delete(vdrPermissions).where(and(eq(vdrPermissions.targetType, "file"), inArray(vdrPermissions.targetId, movedFiles.map((f) => f.id)))).returning({ id: vdrPermissions.id })).length;
      if (movedFolders.length) cleared += (await db.delete(vdrPermissions).where(and(eq(vdrPermissions.targetType, "folder"), inArray(vdrPermissions.targetId, movedFolders.map((f) => f.id)))).returning({ id: vdrPermissions.id })).length;
    }
    const pathOf = (id: string | null) => {
      const names: string[] = [];
      let f = id ? byId.get(id) : undefined;
      let n = 0;
      while (f && n++ < 60) { names.unshift(f.name); f = f.parentId ? byId.get(f.parentId) : undefined; }
      return names.join(" / ");
    };
    for (const f of movedFiles) await logVdr(projectId, c.access.user.id, "move", { fileId: f.id, folderId: target.id, detail: { name: f.name, from: pathOf(f.folderId), to: pathOf(target.id), perm: input.perm } });
    for (const f of movedFolders) await logVdr(projectId, c.access.user.id, "folder_move", { folderId: f.id, detail: { name: f.name, from: pathOf(f.parentId), to: pathOf(target.id), perm: input.perm } });
    refresh(projectId);
    return { files: movedFiles.length, folders: movedFolders.length, cleared };
  });
}

/** 批量删除（移入回收站） */
export async function deleteItems(projectId: string, input: { fileIds: string[]; folderIds: string[] }) {
  return run(async () => {
    let n = 0;
    for (const id of input.folderIds) { const r = await deleteFolder(projectId, id); if (!r.ok) throw new Error(r.error); n++; }
    const left = (await loadVdr(projectId)).files.map((f) => f.id);
    for (const id of input.fileIds) {
      if (!left.includes(id)) continue; // 已随目录一起删除
      const r = await deleteFile(projectId, id); if (!r.ok) throw new Error(r.error); n++;
    }
    return n;
  }, "已移入回收站（可在「项目管理 → VDR 回收站」恢复）");
}
