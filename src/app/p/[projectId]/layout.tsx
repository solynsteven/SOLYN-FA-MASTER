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
  const { user, project, role, canManage, enabledModules, external } = await requireProject(projectId);
  const sites = await siteBases();
  // VDR 项目只在 VDR 站点打开、FA 项目只在主站打开（两个站点都已配置时）
  const path = (await headers()).get("x-pathname") || `/p/${projectId}`;
  if (project.kind === "vdr" && !sites.onVdr && sites.vdr) redirect(sites.vdr + path);
  // FA 项目在 VDR 站点上：数据室页面直接使用（与主站共用同一份数据与权限），其他模块回到主站
  const faOnVdr = project.kind !== "vdr" && sites.onVdr;
  if (faOnVdr && !new RegExp(`^/p/${projectId}/vdr(/|$)`).test(path)) {
    // 项目首页、或外部成员访问其他模块：留在 VDR 站点的数据室
    if (enabledModules.has("vdr") && (external || path === `/p/${projectId}` || path === `/p/${projectId}/`)) redirect(`/p/${projectId}/vdr`);
    if (sites.fa) redirect(sites.fa + path);
  }
  const projects = await listAccessibleProjects(user);
  return (
    <AppShell
      sidebar={{
        user: { name: user.name, email: user.email, globalRole: user.globalRole },
        roleLabel: ROLE_LABEL[role],
        projects: projects.map((p) => ({ id: p.id, name: p.name, code: p.code, kind: p.kind, hasVdr: p.hasVdr })),
        current: {
          id: project.id, name: project.name, code: project.code, canManage: canManage && !faOnVdr, kind: project.kind,
          modules: MODULES.filter((m) => enabledModules.has(m.key) && (!faOnVdr || m.key === "vdr")).map((m) => m.key),
          // VDR 站点上的 FA 项目：内部成员可新开窗口回到 FA Master 使用其他模块
          faHref: faOnVdr && !external && sites.fa ? `${sites.fa}/p/${projectId}` : undefined,
        },
        mode: "project",
        sites,
      }}
    >
      {children}
    </AppShell>
  );
}
