import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { AppShell } from "@/components/AppShell";
import { requireProject, ROLE_LABEL } from "@/lib/auth";
import { listAccessibleProjects } from "@/lib/queries";
import { MODULES } from "@/lib/modules";
import { siteBases } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function ProjectLayout({ children, params }: { children: React.ReactNode; params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { user, project, role, canManage, enabledModules } = await requireProject(projectId);
  const sites = await siteBases();
  // VDR 项目只在 VDR 站点打开、FA 项目只在主站打开（两个站点都已配置时）
  const path = (await headers()).get("x-pathname") || `/p/${projectId}`;
  if (project.kind === "vdr" && !sites.onVdr && sites.vdr) redirect(sites.vdr + path);
  if (project.kind !== "vdr" && sites.onVdr && sites.fa) redirect(sites.fa + path);
  const projects = await listAccessibleProjects(user);
  return (
    <AppShell
      sidebar={{
        user: { name: user.name, email: user.email, globalRole: user.globalRole },
        roleLabel: ROLE_LABEL[role],
        projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code, kind: p.kind })),
        current: {
          id: project.id, name: project.name, code: project.code, canManage, kind: project.kind,
          modules: MODULES.filter((m) => enabledModules.has(m.key)).map((m) => m.key),
        },
        mode: "project",
        sites,
      }}
    >
      {children}
    </AppShell>
  );
}
