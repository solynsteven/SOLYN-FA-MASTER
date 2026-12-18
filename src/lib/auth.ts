import "server-only";
import { externalProject, EXTERNAL_GROUP_KINDS } from "./project-mask";
import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { users, projects, projectMembers, projectModules, auditLogs, userSessions, vdrGroups } from "@/db/schema";
import { readSessions } from "./session";
import type { ModuleKey } from "./modules";

export type ProjectRole = "super_admin" | "project_admin" | "member";

/** 当前会话：JWT 有效且 user_sessions 中未被撤销（强制下线 / 退出登录后立即失效） */
export const getCurrentSession = cache(async () => {
  let row: typeof userSessions.$inferSelect | undefined;
  for (const s of await readSessions()) {
    if (!s.sid) continue; // 旧版令牌（无会话记录）需重新登录
    const [r] = await db.select().from(userSessions).where(eq(userSessions.id, s.sid)).limit(1);
    if (r && !r.revokedAt && r.userId === s.sub) { row = r; break; }
  }
  if (!row) return null;
  if (Date.now() - row.lastSeenAt.getTime() > 2 * 60 * 1000) {
    await db.update(userSessions).set({ lastSeenAt: new Date() }).where(eq(userSessions.id, row.id)).catch(() => null);
  }
  return row;
});

export const getCurrentUser = cache(async () => {
  const sess = await getCurrentSession();
  if (!sess) return null;
  const [u] = await db.select().from(users).where(eq(users.id, sess.userId)).limit(1);
  if (!u || !u.isActive) return null;
  return u;
});

export async function requireUser() {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireSuperAdmin() {
  const u = await requireUser();
  if (u.globalRole !== "super_admin") redirect("/");
  return u;
}

/** 解析当前用户在某项目中的角色；无权限返回 null */
export const getProjectAccess = cache(async (projectId: string) => {
  const user = await getCurrentUser();
  if (!user) return null;
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return null;
  const [project] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!project) return null;
  let role: ProjectRole | null = null;
  let vdrGroup: string | null = null;
  if (user.globalRole === "super_admin") role = "super_admin";
  else {
    const [m] = await db
      .select()
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, user.id)))
      .limit(1);
    role = m?.role ?? null;
    vdrGroup = m?.vdrGroup ?? null;
  }
  if (!role) return null;
  const mods = await db.select().from(projectModules).where(eq(projectModules.projectId, projectId));
  const enabled = new Set(mods.filter((m) => m.enabled).map((m) => m.moduleKey as ModuleKey));
  // 独立 VDR 项目只有数据室一个模块
  if (project.kind === "vdr") {
    enabled.clear();
    enabled.add("vdr");
  }
  // 外部成员（买方 / 顾问 / 自定义组 / 外部分享）只能使用数据室与问答
  let external = false;
  if (role === "member" && vdrGroup) {
    const [g] = await db.select({ kind: vdrGroups.kind }).from(vdrGroups).where(and(eq(vdrGroups.projectId, projectId), eq(vdrGroups.code, vdrGroup))).limit(1);
    external = vdrGroup === "SHARE" || (!!g && EXTERNAL_GROUP_KINDS.includes(g.kind));
    if (external) for (const k of [...enabled]) if (k !== "vdr" && k !== "qa") enabled.delete(k);
  }
  return { user, project: external ? externalProject(project) : project, role, canManage: role !== "member", enabledModules: enabled, external };
});

export async function requireProject(projectId: string, opts?: { manage?: boolean; module?: ModuleKey }) {
  const user = await requireUser();
  const access = await getProjectAccess(projectId);
  if (!access) notFound();
  if (opts?.manage && !access.canManage) redirect(`/p/${projectId}`);
  if (opts?.module && !access.enabledModules.has(opts.module)) notFound();
  return { ...access, user };
}

/** 供 Server Action 使用：不重定向，直接抛错 */
export async function assertProject(projectId: string, manage = false) {
  const access = await getProjectAccess(projectId);
  if (!access) throw new Error("无权访问该项目");
  if (manage && !access.canManage) throw new Error("仅项目管理员或全局管理员可执行此操作");
  return access;
}

export async function assertSuperAdmin() {
  const u = await getCurrentUser();
  if (!u || u.globalRole !== "super_admin") throw new Error("仅全局管理员可执行此操作");
  return u;
}

export async function audit(actorId: string | null, action: string, detail: Record<string, unknown> = {}, projectId?: string | null) {
  await db.insert(auditLogs).values({ actorId, action, detail, projectId: projectId ?? null });
}

export { userCategory, CATEGORY_LABEL } from "./user-category";

export const ROLE_LABEL: Record<string, string> = {
  super_admin: "全局管理员",
  project_admin: "项目管理员",
  member: "项目用户",
  user: "普通用户",
};
