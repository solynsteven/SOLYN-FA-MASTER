import { asc, desc } from "drizzle-orm";
import { db } from "@/db";
import { projects, users } from "@/db/schema";
import { PageHeader } from "@/components/PageHeader";
import { projectStats } from "@/lib/queries";
import { ProjectsClient } from "./ProjectsClient";
import { siteBases } from "@/lib/site";

export const metadata = { title: "项目管理" };

export default async function AdminProjectsPage() {
  const [list, ulist] = await Promise.all([
    db.select().from(projects).orderBy(desc(projects.createdAt)),
    db.select({ id: users.id, name: users.name, email: users.email, globalRole: users.globalRole, accountType: users.accountType }).from(users).orderBy(asc(users.name)),
  ]);
  const stats = await projectStats(list.map((p) => p.id));
  return (
    <>
      <PageHeader eyebrow="Projects" title="项目管理" desc="项目分为 FA 管理项目（可启用各业务模块）与 VDR 项目（独立数据室，只有 VDR 模块，在 VDR 站点中打开）。" />
      <ProjectsClient
        projects={list.map((p) => ({
          id: p.id, code: p.code, name: p.name, kind: p.kind, clientName: p.clientName ?? "", dealType: p.dealType ?? "", status: p.status,
          createdAt: p.createdAt.toISOString(), ...stats.get(p.id)!,
        }))}
        users={ulist.filter((u) => u.globalRole !== "super_admin" && u.accountType !== "external")}
        sites={await siteBases()}
      />
    </>
  );
}
