import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { requireSuperAdmin, ROLE_LABEL } from "@/lib/auth";
import { listAccessibleProjects } from "@/lib/queries";
import { siteBases } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSuperAdmin();
  const projects = await listAccessibleProjects(user);
  const sites = await siteBases();
  // 全局管理后台只在 FA 主站使用
  if (sites.onVdr && sites.fa) redirect(`${sites.fa}/admin`);
  return (
    <AppShell
      sidebar={{
        user: { name: user.name, email: user.email, globalRole: user.globalRole },
        roleLabel: ROLE_LABEL[user.globalRole],
        projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code, kind: p.kind, hasVdr: p.hasVdr })),
        mode: "admin",
        sites,
      }}
    >
      {children}
    </AppShell>
  );
}
