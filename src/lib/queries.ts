import "server-only";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { projects, projectMembers, users, fieldDefinitions, trackerItems, projectModules, vdrGroups } from "@/db/schema";
import { externalProject, EXTERNAL_GROUP_KINDS } from "./project-mask";
import type { User } from "@/db/schema";

/** 启用了 VDR 模块的项目（VDR 项目恒为 true） */
async function vdrEnabledSet(ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db.select({ pid: projectModules.projectId }).from(projectModules)
    .where(and(inArray(projectModules.projectId, ids), eq(projectModules.moduleKey, "vdr"), eq(projectModules.enabled, true)));
  return new Set(rows.map((r) => r.pid));
}

export async function listAccessibleProjects(user: User) {
  const list = await listAccessibleProjectsRaw(user);
  const vdr = await vdrEnabledSet(list.map((p) => p.id));
  return list.map((p) => ({ ...p, hasVdr: p.kind === "vdr" || vdr.has(p.id) }));
}

async function listAccessibleProjectsRaw(user: User) {
  if (user.globalRole === "super_admin") {
    const rows = await db.select().from(projects).orderBy(desc(projects.updatedAt));
    return rows.map((p) => ({ ...p, myRole: "super_admin" as const }));
  }
  const rows = await db
    .select({ p: projects, role: projectMembers.role, kind: vdrGroups.kind, group: projectMembers.vdrGroup })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .leftJoin(vdrGroups, and(eq(vdrGroups.projectId, projectMembers.projectId), eq(vdrGroups.code, projectMembers.vdrGroup)))
    .where(eq(projectMembers.userId, user.id))
    .orderBy(desc(projects.updatedAt));
  // 外部成员只看到对外显示名称 / 代号
  return rows.map((r) => {
    const ext = r.role === "member" && (r.group === "SHARE" || (!!r.kind && EXTERNAL_GROUP_KINDS.includes(r.kind)));
    return { ...(ext ? externalProject(r.p) : r.p), myRole: r.role };
  });
}

export async function listProjectMembers(projectId: string) {
  return db
    .select({
      userId: users.id, name: users.name, email: users.email, title: users.title,
      isActive: users.isActive, globalRole: users.globalRole, accountType: users.accountType, role: projectMembers.role, joinedAt: projectMembers.createdAt,
      vdrGroup: projectMembers.vdrGroup, organization: projectMembers.organization,
    })
    .from(projectMembers)
    .innerJoin(users, eq(users.id, projectMembers.userId))
    .where(eq(projectMembers.projectId, projectId))
    .orderBy(asc(users.name));
}

export async function listFields(projectId: string, moduleKey: string) {
  return db
    .select()
    .from(fieldDefinitions)
    .where(and(eq(fieldDefinitions.projectId, projectId), eq(fieldDefinitions.moduleKey, moduleKey)))
    .orderBy(asc(fieldDefinitions.sortOrder), asc(fieldDefinitions.createdAt));
}

export async function countItems(projectId: string, moduleKey: string) {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(trackerItems)
    .where(and(eq(trackerItems.projectId, projectId), eq(trackerItems.moduleKey, moduleKey), isNull(trackerItems.deletedAt)));
  return r?.n ?? 0;
}

export async function projectStats(projectIds: string[]) {
  if (!projectIds.length) return new Map<string, { members: number; fa: number; dd: number; modules: string[] }>();
  const mem = await db
    .select({ pid: projectMembers.projectId, n: sql<number>`count(*)::int` })
    .from(projectMembers)
    .where(inArray(projectMembers.projectId, projectIds))
    .groupBy(projectMembers.projectId);
  const items = await db
    .select({ pid: trackerItems.projectId, m: trackerItems.moduleKey, n: sql<number>`count(*)::int` })
    .from(trackerItems)
    .where(and(inArray(trackerItems.projectId, projectIds), isNull(trackerItems.deletedAt)))
    .groupBy(trackerItems.projectId, trackerItems.moduleKey);
  const mods = await db
    .select()
    .from(projectModules)
    .where(and(inArray(projectModules.projectId, projectIds), eq(projectModules.enabled, true)));
  const map = new Map<string, { members: number; fa: number; dd: number; modules: string[] }>();
  for (const id of projectIds) map.set(id, { members: 0, fa: 0, dd: 0, modules: [] });
  mem.forEach((r) => (map.get(r.pid)!.members = r.n));
  items.forEach((r) => {
    const s = map.get(r.pid)!;
    if (r.m === "fa") s.fa = r.n;
    if (r.m === "dd") s.dd = r.n;
  });
  mods.forEach((r) => map.get(r.projectId)!.modules.push(r.moduleKey));
  return map;
}
