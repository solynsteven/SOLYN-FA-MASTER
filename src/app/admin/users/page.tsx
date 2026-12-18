import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { users, projects, projectMembers } from "@/db/schema";
import { PageHeader } from "@/components/PageHeader";
import { requireSuperAdmin } from "@/lib/auth";
import { UsersClient } from "./UsersClient";

export const metadata = { title: "用户管理" };

export default async function UsersPage() {
  const me = await requireSuperAdmin();
  const [list, plist, mem] = await Promise.all([
    db.select().from(users).orderBy(asc(users.createdAt)),
    db.select({ id: projects.id, name: projects.name, code: projects.code, kind: projects.kind }).from(projects).orderBy(asc(projects.code)),
    db.select({ userId: projectMembers.userId, projectId: projectMembers.projectId, role: projectMembers.role }).from(projectMembers),
  ]);
  return (
    <>
      <PageHeader eyebrow="Users" title="用户管理" desc="用户分为全局管理员、项目管理员（Solyn 内部账号）与外部普通用户三类，分别管理" />
      <UsersClient
        meId={me.id}
        users={list.map((u) => ({
          id: u.id, name: u.name, email: u.email, title: u.title ?? "", globalRole: u.globalRole, accountType: u.accountType, isActive: u.isActive, mfaEnabled: u.mfaEnabled,
          lastLoginAt: u.lastLoginAt?.toISOString() ?? null, createdAt: u.createdAt.toISOString(),
          projects: mem.filter((m) => m.userId === u.id).map((m) => ({ projectId: m.projectId, role: m.role })),
        }))}
        projects={plist}
      />
    </>
  );
}
