"use server";

import { and, eq, isNull, inArray, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { vdrFiles, vdrGroups, vdrSettings, vdrInvitations, vdrIrmIssues, projectMembers, userSessions, vdrPermissions, type VdrCap, type VdrGroupPolicy, type VdrSettingsData, type VdrDownloadMode, type WatermarkField } from "@/db/schema";
import { run } from "@/lib/action";
import { requireVdr } from "@/lib/vdr/access";
import { listGroups, getVdrSettings } from "@/lib/vdr/groups";
import { createInvitation } from "@/lib/vdr/invites";
import { normCaps, levelOf, ALL_CAPS } from "@/lib/vdr/caps";
import { logVdr } from "@/lib/vdr/events";
import { isValidIpRule } from "@/lib/net";
import { decrypt } from "@/lib/crypto";
import { keyring, newFileKey, sveDecrypt, sveEncrypt, unwrapDek, wrapDek } from "@/lib/vdr/file-crypto";
import { readStored, saveLocal, putStored, deleteStored } from "@/lib/vdr/storage";

async function mgr(projectId: string) {
  const c = await requireVdr(projectId, { manage: true });
  return c.access.user;
}
const refresh = (projectId: string) => {
  revalidatePath(`/p/${projectId}/vdr`, "layout");
  revalidatePath(`/p/${projectId}/settings`);
};
const toDate = (s: string | null | undefined) => {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error("日期格式不正确");
  return d;
};

/* ------------------------------ 权限组 ------------------------------ */

export type GroupInput = {
  id?: string; code: string; name: string; description?: string; kind: "internal" | "seller" | "buyer" | "advisor" | "custom";
  caps: VdrCap[]; policy: VdrGroupPolicy;
};

export async function saveGroup(projectId: string, g: GroupInput) {
  return run(async () => {
    const actor = await mgr(projectId);
    const code = g.code.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,11}$/.test(code)) throw new Error("组代码须为 2–12 位大写字母 / 数字，以字母开头");
    const name = g.name.trim();
    if (!name) throw new Error("请填写组名称");
    // 外部分享组的默认权限固定为「不可见」：分享对象只能看到单独分享给本人的文件
    const caps = code === "SHARE" ? [] : normCaps(g.caps.filter((c) => ALL_CAPS.includes(c)));
    const p = g.policy ?? {};
    const ipAllowlist = (p.ipAllowlist ?? []).map((s) => s.trim()).filter(Boolean);
    const bad = ipAllowlist.find((r) => !isValidIpRule(r));
    if (bad) throw new Error(`IP 规则无效：${bad}`);
    const emailDomains = (p.emailDomains ?? []).map((s) => s.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
    const badD = emailDomains.find((d) => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
    if (badD) throw new Error(`邮箱域名无效：${badD}`);
    const w = p.window && (p.window.days?.length || p.window.start || p.window.end) ? {
      days: (p.window.days ?? []).filter((d) => d >= 1 && d <= 7), start: p.window.start || "00:00", end: p.window.end || "24:00", tz: p.window.tz || "Asia/Tokyo",
    } : null;
    if (w && (!/^\d\d:\d\d$/.test(w.start) || !/^\d\d:\d\d$/.test(w.end))) throw new Error("访问时段格式应为 HH:MM");
    const from = toDate(p.accessFrom), until = toDate(p.accessUntil);
    if (from && until && from >= until) throw new Error("访问开始时间须早于到期时间");
    const policy: VdrGroupPolicy = {
      requireMfa: !!p.requireMfa, ipAllowlist, emailDomains, window: w,
      accessFrom: from?.toISOString() ?? null, accessUntil: until?.toISOString() ?? null,
      maxSessions: p.maxSessions && p.maxSessions > 0 ? Math.min(20, Math.floor(p.maxSessions)) : null,
    };
    const values = { code, name, description: g.description?.trim() || null, kind: g.kind, defaultCaps: caps, defaultLevel: levelOf(caps), policy, updatedAt: new Date() };
    if (g.id) {
      const [old] = await db.select().from(vdrGroups).where(and(eq(vdrGroups.id, g.id), eq(vdrGroups.projectId, projectId)));
      if (!old) throw new Error("权限组不存在");
      if (old.code !== code) {
        // 代码变更：同步成员与权限规则
        await db.update(projectMembers).set({ vdrGroup: code }).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.vdrGroup, old.code)));
        await db.update(vdrPermissions).set({ subject: code }).where(and(eq(vdrPermissions.projectId, projectId), eq(vdrPermissions.subjectType, "group"), eq(vdrPermissions.subject, old.code)));
      }
      await db.update(vdrGroups).set(values).where(eq(vdrGroups.id, g.id));
    } else {
      const n = (await listGroups(projectId)).length;
      await db.insert(vdrGroups).values({ projectId, ...values, sortOrder: (n + 1) * 10 });
    }
    await logVdr(projectId, actor.id, "group_update", { detail: { code, caps, policy } });
    refresh(projectId);
  }, "权限组已保存");
}

export async function deleteGroup(projectId: string, id: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    const [g] = await db.select().from(vdrGroups).where(and(eq(vdrGroups.id, id), eq(vdrGroups.projectId, projectId)));
    if (!g) throw new Error("权限组不存在");
    if (g.code === "ADM") throw new Error("内部管理层组不能删除");
    const used = await db.select({ u: projectMembers.userId }).from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.vdrGroup, g.code))).limit(1);
    if (used.length) throw new Error("该组仍有成员，请先调整成员的权限组");
    await db.delete(vdrPermissions).where(and(eq(vdrPermissions.projectId, projectId), eq(vdrPermissions.subjectType, "group"), eq(vdrPermissions.subject, g.code)));
    await db.delete(vdrGroups).where(eq(vdrGroups.id, id));
    await logVdr(projectId, actor.id, "group_update", { detail: { code: g.code, deleted: true } });
    refresh(projectId);
  }, "已删除");
}

/* ------------------------------ 成员 / 会话 / 邀请 ------------------------------ */

export async function updateMemberAccess(projectId: string, userId: string, input: { group: string | null; organization: string | null; accessExpiresAt: string | null }) {
  return run(async () => {
    const actor = await mgr(projectId);
    const codes = (await listGroups(projectId)).map((g) => g.code);
    if (input.group && !codes.includes(input.group)) throw new Error("未知权限组");
    await db.update(projectMembers).set({ vdrGroup: input.group || null, organization: input.organization?.trim() || null, accessExpiresAt: toDate(input.accessExpiresAt) })
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    await logVdr(projectId, actor.id, "member_update", { detail: { userId, ...input } });
    refresh(projectId);
  }, "已保存");
}

/** 按成员设置是否需要在线签署 NDA（线下已签署的可关闭） */
export async function setMemberNda(projectId: string, userId: string, required: boolean) {
  return run(async () => {
    const actor = await mgr(projectId);
    const r = await db.update(projectMembers).set({ ndaRequired: required })
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))).returning({ u: projectMembers.userId });
    if (!r.length) throw new Error("该用户不是本项目成员");
    await logVdr(projectId, actor.id, "member_update", { detail: { userId, ndaRequired: required } });
    refresh(projectId);
  }, required ? "已设为需要在线签署 NDA" : "已设为免于在线签署（线下已签署）");
}

export async function revokeSessions(projectId: string, userId: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    if (userId === actor.id) throw new Error("不能强制下线自己");
    const [m] = await db.select().from(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    if (!m) throw new Error("该用户不是本项目成员");
    const r = await db.update(userSessions).set({ revokedAt: new Date(), revokeReason: "admin" }).where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt))).returning({ id: userSessions.id });
    await logVdr(projectId, actor.id, "session_revoke", { detail: { userId, count: r.length, reason: "admin" } });
    refresh(projectId);
    return r.length;
  }, "已强制下线该用户的全部会话");
}

export async function inviteMember(projectId: string, input: { email: string; name: string; group: string; organization: string; accessExpiresAt: string | null; linkDays: number; note: string; requireNda: boolean }) {
  return run(async () => {
    const actor = await mgr(projectId);
    if (!input.group) throw new Error("请选择权限组");
    const r = await createInvitation({
      projectId, email: input.email, name: input.name.trim() || null, groupCode: input.group, organization: input.organization.trim() || null,
      accessExpiresAt: toDate(input.accessExpiresAt), linkDays: Math.min(30, Math.max(1, input.linkDays || 7)), note: input.note.trim() || null, actor, requireNda: !!input.requireNda,
    });
    refresh(projectId);
    return { link: r.link, mailed: r.mailed, mailError: r.mailError ?? null };
  });
}

/** 重新发送：作废旧链接并以相同条件生成新链接 */
export async function resendInvitation(projectId: string, id: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    const [inv] = await db.select().from(vdrInvitations).where(and(eq(vdrInvitations.id, id), eq(vdrInvitations.projectId, projectId)));
    if (!inv || inv.status === "accepted") throw new Error("该邀请不可重发");
    const r = await createInvitation({
      projectId, email: inv.email, name: inv.name, groupCode: inv.groupCode, organization: inv.organization, accessExpiresAt: inv.accessExpiresAt,
      linkDays: 7, shareFileId: inv.shareFileId, shareCaps: inv.shareCaps, note: inv.note, actor, requireNda: inv.requireNda,
    });
    refresh(projectId);
    return { link: r.link, mailed: r.mailed, mailError: r.mailError ?? null };
  });
}

export async function revokeInvitation(projectId: string, id: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    await db.update(vdrInvitations).set({ status: "revoked" }).where(and(eq(vdrInvitations.id, id), eq(vdrInvitations.projectId, projectId), eq(vdrInvitations.status, "pending")));
    await logVdr(projectId, actor.id, "invite_revoke", { detail: { id } });
    refresh(projectId);
  }, "邀请已作废");
}

/** 修改尚未接受的邀请：权限组、姓名、机构、访问到期，可顺带延长邀请链接有效期（链接本身不变） */
export async function updateInvitation(projectId: string, id: string, input: { group: string; name: string; organization: string; accessExpiresAt: string | null; extendDays: number | null; requireNda: boolean }) {
  return run(async () => {
    const actor = await mgr(projectId);
    const [inv] = await db.select().from(vdrInvitations).where(and(eq(vdrInvitations.id, id), eq(vdrInvitations.projectId, projectId)));
    if (!inv) throw new Error("邀请不存在");
    if (inv.status !== "pending") throw new Error(inv.status === "accepted" ? "对方已接受邀请，请在上方成员列表中修改其权限组" : "该邀请已作废，请重新邀请");
    let group = inv.groupCode;
    if (!inv.shareFileId) {
      const groups = await listGroups(projectId);
      const g = groups.find((x) => x.code === input.group);
      if (!g || g.code === "SHARE") throw new Error("请选择有效的权限组");
      const doms = g.policy.emailDomains ?? [];
      if (doms.length && !doms.some((d) => inv.email.endsWith("@" + d.toLowerCase().replace(/^@/, "")))) throw new Error(`「${g.name}」只允许以下邮箱域名：${doms.join("、")}`);
      group = g.code;
    } else if (input.group && input.group !== inv.groupCode) {
      throw new Error("外部分享的邀请不能更改权限组");
    }
    const accessExpiresAt = toDate(input.accessExpiresAt);
    const days = input.extendDays && input.extendDays > 0 ? Math.min(30, Math.round(input.extendDays)) : null;
    await db.update(vdrInvitations).set({
      groupCode: group, name: input.name.trim() || null, organization: input.organization.trim() || null, accessExpiresAt, requireNda: !!input.requireNda,
      ...(days ? { expiresAt: new Date(Date.now() + days * 86400_000) } : {}),
    }).where(eq(vdrInvitations.id, id));
    await logVdr(projectId, actor.id, "invite_update", { detail: { id, email: inv.email, from: inv.groupCode, group, extendDays: days, requireNda: !!input.requireNda } });
    refresh(projectId);
  }, "邀请已更新");
}

/* ------------------------------ NDA ------------------------------ */

export async function saveNda(projectId: string, input: { required: boolean; title: string; template: string; bump: boolean }) {
  return run(async () => {
    const actor = await mgr(projectId);
    const cur = await getVdrSettings(projectId);
    const title = input.title.trim() || cur.ndaTitle;
    const template = input.template.trim();
    if (input.required && template.length < 20) throw new Error("NDA 正文过短");
    const changed = title !== cur.ndaTitle || template !== cur.ndaTemplate.trim();
    const version = input.bump || changed ? cur.ndaVersion + 1 : cur.ndaVersion;
    await db.insert(vdrSettings).values({ projectId, ndaRequired: input.required, ndaTitle: title, ndaTemplate: template, ndaVersion: version, updatedBy: actor.id })
      .onConflictDoUpdate({ target: vdrSettings.projectId, set: { ndaRequired: input.required, ndaTitle: title, ndaTemplate: template, ndaVersion: version, updatedBy: actor.id, updatedAt: new Date() } });
    await logVdr(projectId, actor.id, "settings_update", { detail: { nda: { required: input.required, version } } });
    refresh(projectId);
    return version;
  }, "NDA 设置已保存");
}

/* ------------------------------ 水印与文档安全 ------------------------------ */

export async function saveSecuritySettings(projectId: string, input: {
  watermark: { fields: WatermarkField[]; opacity: number; size: number; density: number; customText: string };
  download: { modes: VdrDownloadMode[]; irmExpiryDays: number; irmPrintLimit: number };
  requireMfa: boolean;
}) {
  return run(async () => {
    const actor = await mgr(projectId);
    const w = input.watermark;
    const data: VdrSettingsData = {
      watermark: {
        fields: w.fields, opacity: Math.min(0.5, Math.max(0.05, w.opacity)), size: Math.min(40, Math.max(10, Math.round(w.size))),
        density: Math.min(3, Math.max(0.5, w.density)), customText: w.customText.slice(0, 60),
      },
      download: {
        modes: input.download.modes.filter((m) => ["watermark", "irm", "encrypted", "original"].includes(m)),
        irmExpiryDays: Math.min(365, Math.max(1, Math.round(input.download.irmExpiryDays))), irmPrintLimit: Math.min(99, Math.max(0, Math.round(input.download.irmPrintLimit))),
      },
      requireMfa: input.requireMfa,
    };
    if (!data.watermark!.fields!.length && !data.watermark!.customText) throw new Error("请至少选择一个水印字段");
    await db.insert(vdrSettings).values({ projectId, data, updatedBy: actor.id })
      .onConflictDoUpdate({ target: vdrSettings.projectId, set: { data, updatedBy: actor.id, updatedAt: new Date() } });
    await logVdr(projectId, actor.id, "settings_update", { detail: { watermark: data.watermark, download: data.download, requireMfa: data.requireMfa } });
    refresh(projectId);
  }, "安全设置已保存");
}

/* ------------------------------ 受控副本（IRM） ------------------------------ */

export async function revokeIrm(projectId: string, ids: string[], reason: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    if (!ids.length) throw new Error("未选择副本");
    const r = await db.update(vdrIrmIssues).set({ revokedAt: new Date(), revokedBy: actor.id, revokeReason: reason.trim() || "管理员撤销" })
      .where(and(eq(vdrIrmIssues.projectId, projectId), inArray(vdrIrmIssues.id, ids), isNull(vdrIrmIssues.revokedAt))).returning({ id: vdrIrmIssues.id, fileId: vdrIrmIssues.fileId });
    for (const x of r) await logVdr(projectId, actor.id, "irm_revoke", { fileId: x.fileId, detail: { issueId: x.id, reason } });
    refresh(projectId);
    return r.length;
  }, "已远程撤销");
}

export async function revokeIrmOfUser(projectId: string, userId: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    const r = await db.update(vdrIrmIssues).set({ revokedAt: new Date(), revokedBy: actor.id, revokeReason: "撤销该用户全部受控副本" })
      .where(and(eq(vdrIrmIssues.projectId, projectId), eq(vdrIrmIssues.userId, userId), eq(vdrIrmIssues.kind, "package"), isNull(vdrIrmIssues.revokedAt))).returning({ id: vdrIrmIssues.id });
    await logVdr(projectId, actor.id, "irm_revoke", { detail: { userId, count: r.length } });
    refresh(projectId);
    return r.length;
  }, "已撤销该用户的全部受控副本");
}

export async function updateIrmPolicy(projectId: string, id: string, input: { expiresAt: string | null; printLimit: number }) {
  return run(async () => {
    const actor = await mgr(projectId);
    const [iss] = await db.select().from(vdrIrmIssues).where(and(eq(vdrIrmIssues.id, id), eq(vdrIrmIssues.projectId, projectId)));
    if (!iss || iss.kind !== "package") throw new Error("只能调整受控文件包的策略");
    const exp = toDate(input.expiresAt);
    await db.update(vdrIrmIssues).set({ policy: { ...iss.policy, expiresAt: exp?.toISOString() ?? null, printLimit: Math.max(0, Math.floor(input.printLimit)) } }).where(eq(vdrIrmIssues.id, id));
    await logVdr(projectId, actor.id, "irm_update", { fileId: iss.fileId, detail: { issueId: id, ...input } });
    refresh(projectId);
  }, "策略已更新，下次联网验权时生效");
}

export async function restoreIrm(projectId: string, id: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    await db.update(vdrIrmIssues).set({ revokedAt: null, revokedBy: null, revokeReason: null }).where(and(eq(vdrIrmIssues.id, id), eq(vdrIrmIssues.projectId, projectId)));
    await logVdr(projectId, actor.id, "irm_update", { detail: { issueId: id, restored: true } });
    refresh(projectId);
  }, "已恢复");
}

export async function irmPassword(projectId: string, id: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    const [iss] = await db.select().from(vdrIrmIssues).where(and(eq(vdrIrmIssues.id, id), eq(vdrIrmIssues.projectId, projectId)));
    if (!iss?.passwordEnc) throw new Error("该副本没有打开密码");
    await logVdr(projectId, actor.id, "irm_password_view", { fileId: iss.fileId, detail: { issueId: id } });
    return decrypt(iss.passwordEnc);
  });
}

/* ------------------------------ 存储加密 ------------------------------ */

/**
 * 存量文件加密 / 主密钥轮换：每次处理一批（约 40 秒内），页面循环调用直到 remaining = 0。
 *  - 未加密的旧文件：读出 → 生成数据密钥 → SVE1 加密 → 写入新对象 → 更新记录 → 删除旧明文对象
 *  - 仍由旧主密钥封装的文件：只重新封装数据密钥，文件内容不动
 */
export async function encryptStoredFiles(projectId: string) {
  return run(async () => {
    const actor = await mgr(projectId);
    const kid = keyring().current.kid;
    const started = Date.now();
    let encrypted = 0, rewrapped = 0, failed = 0;
    const errors: string[] = [];
    const todo = await db.select().from(vdrFiles)
      .where(and(eq(vdrFiles.projectId, projectId), or(isNull(vdrFiles.enc), sql`${vdrFiles.enc}->>'kid' <> ${kid}`)))
      .limit(30);
    for (const f of todo) {
      if (Date.now() - started > 40_000) break;
      try {
        if (f.enc) {
          const dek = unwrapDek(f.enc, projectId, f.id);
          const w = wrapDek(dek, projectId, f.id);
          await db.update(vdrFiles).set({ enc: { ...f.enc, kid: w.kid, wrapped: w.wrapped } }).where(eq(vdrFiles.id, f.id));
          rewrapped++;
        } else {
          const plain = await readStored(f.storage, f.storageKey);
          const { dek, enc } = newFileKey(projectId, f.id);
          const sealed = sveEncrypt(plain, dek, f.id);
          // 写入前先自检能解密，确认无误再替换
          if (!sveDecrypt(sealed, dek, f.id).equals(plain)) throw new Error("加密自检失败");
          const path = `vdr/${projectId}/${f.id}.sve`;
          let key = path;
          if (f.storage === "local") await saveLocal(path, sealed);
          else key = await putStored(path, sealed);
          await db.update(vdrFiles).set({ storageKey: key, enc }).where(eq(vdrFiles.id, f.id));
          if (key !== f.storageKey) await deleteStored(f.storage, f.storageKey).catch(() => null);
          encrypted++;
        }
      } catch (e) {
        failed++;
        errors.push(`${f.name}：${e instanceof Error ? e.message : e}`);
      }
    }
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(vdrFiles)
      .where(and(eq(vdrFiles.projectId, projectId), or(isNull(vdrFiles.enc), sql`${vdrFiles.enc}->>'kid' <> ${kid}`)));
    if (encrypted || rewrapped || failed) await logVdr(projectId, actor.id, "storage_encrypt", { detail: { encrypted, rewrapped, failed, remaining: r.n } });
    refresh(projectId);
    // 失败的文件留在待处理列表中；全部失败时停止循环，避免页面无限重试
    return { encrypted, rewrapped, failed, remaining: failed && !encrypted && !rewrapped ? 0 : r.n, stuck: failed > 0 && !encrypted && !rewrapped, errors: errors.slice(0, 5) };
  });
}
