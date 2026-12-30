import Link from "next/link";
import { inArray, isNull, and, sql } from "drizzle-orm";
import { FolderKanban, Users, ListChecks, FileSearch, ChevronRight, ExternalLink, FolderLock, Files, Briefcase } from "lucide-react";
import { db } from "@/db";
import { vdrFiles } from "@/db/schema";
import { requireUser, ROLE_LABEL } from "@/lib/auth";
import { listAccessibleProjects, projectStats } from "@/lib/queries";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/ui";
import { MODULES } from "@/lib/modules";
import { fmtDate } from "@/lib/format";
import { siteBases } from "@/lib/site";
import { projectLink, newTabProps, visibleOnVdrSite, type Sites } from "@/lib/site-links";

export const metadata = { title: "我的项目" };

const STATUS: Record<string, string> = { active: "进行中", on_hold: "暂停", closed: "已关闭" };

type Proj = Awaited<ReturnType<typeof listAccessibleProjects>>[number];
type Stat = { members: number; fa: number; dd: number; modules: string[] };

export default async function HomePage() {
  const user = await requireUser();
  const sites = await siteBases();
  const all = await listAccessibleProjects(user);
  // VDR 站点：VDR 项目 + 启用了数据室的 FA 项目，都作为「数据室」显示（与主站打通，同一份数据与权限）
  const projects = sites.onVdr ? all.filter(visibleOnVdrSite) : all;
  const fa = sites.onVdr ? [] : projects.filter((p) => p.kind !== "vdr");
  const vdr = sites.onVdr ? projects : projects.filter((p) => p.kind === "vdr");
  const stats = await projectStats(projects.map((p) => p.id));
  const fileRows = vdr.length
    ? await db
        .select({ pid: vdrFiles.projectId, n: sql<number>`count(*)::int` })
        .from(vdrFiles)
        .where(and(inArray(vdrFiles.projectId, vdr.map((p) => p.id)), isNull(vdrFiles.deletedAt)))
        .groupBy(vdrFiles.projectId)
    : [];
  const files = new Map(fileRows.map((r) => [r.pid, r.n]));
  const isSuper = user.globalRole === "super_admin";

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title={`${user.name}，您好`}
        desc={projects.length ? (sites.onVdr ? `您可访问 ${vdr.length} 个数据室` : `您可访问 ${fa.length} 个 FA 管理项目、${vdr.length} 个 VDR 项目`) : undefined}
        actions={isSuper && (sites.onVdr && sites.fa ? <a href={`${sites.fa}/admin/projects`} {...newTabProps(true)} className="btn-primary">新建 / 管理项目</a> : <Link href="/admin/projects" className="btn-primary">新建 / 管理项目</Link>)}
      />
      {projects.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<FolderKanban size={28} strokeWidth={1.3} />}
            title="暂无可访问的项目"
            desc={isSuper ? "您是全局管理员，可在全局管理后台创建第一个项目。" : "请联系项目管理员将您加入项目。"}
            action={isSuper && <Link href="/admin/projects" className="btn-primary">前往创建项目</Link>}
          />
        </div>
      ) : (
        <div className="space-y-10">
          {fa.length > 0 && (
            <section>
              <SectionTitle icon={<Briefcase size={15} />} title="FA 管理项目" en="Advisory Projects" count={fa.length} />
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {fa.map((p) => <FaCard key={p.id} p={p} s={stats.get(p.id)!} sites={sites} />)}
              </div>
            </section>
          )}
          {vdr.length > 0 && (
            <section>
              <SectionTitle icon={<FolderLock size={15} />} title={sites.onVdr ? "数据室" : "VDR 项目"} en="Virtual Data Rooms" count={vdr.length} vdr hint={sites.onVdr ? undefined : "在 VDR 站点新窗口中打开"} />
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {vdr.map((p) => <VdrCard key={p.id} p={p} members={stats.get(p.id)?.members ?? 0} files={files.get(p.id) ?? 0} sites={sites} />)}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function SectionTitle({ icon, title, en, count, vdr, hint }: { icon: React.ReactNode; title: string; en: string; count: number; vdr?: boolean; hint?: string }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3 border-b border-line pb-2.5">
      <div className="flex items-center gap-2.5">
        <span className={`flex h-7 w-7 items-center justify-center rounded-md ${vdr ? "bg-[#C96C55]/20 text-[#E2957F]" : "bg-[#D6C89E]/15 text-[#D6C89E]"}`}>{icon}</span>
        <span className="text-[15px] font-medium text-brand-paper">{title}</span>
        <span className="font-num text-sm text-brand-sage">{count}</span>
        <span className={`text-2xs uppercase tracking-[0.22em] ${vdr ? "text-[#C9A58F]/70" : "text-[#D6C89E]/60"}`}>{en}</span>
      </div>
      {hint && <span className="flex items-center gap-1 text-2xs text-brand-sage"><ExternalLink size={11} />{hint}</span>}
    </div>
  );
}

/** FA 项目卡片：与 VDR 卡片同一风格，主站深绿渐变底 + 莫兰迪淡黄侧条与强调色 */
function FaCard({ p, s, sites }: { p: Proj; s: Stat; sites: Sites }) {
  const l = projectLink(p, sites);
  return (
    <a
      href={l.href}
      {...newTabProps(l.newTab)}
      className="group relative flex flex-col overflow-hidden rounded-lg border border-[#3F6E58]/60 bg-gradient-to-br from-[#1D3B30] to-[#12271F] p-5 shadow-panel transition hover:border-[#D6C89E]/70 hover:from-[#224537]"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-[#D6C89E]" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-2xs tracking-[0.18em] text-[#D6C89E]">{p.code}</div>
          <div className="mt-1 truncate text-[16px] font-medium text-brand-paper">{p.name}</div>
          {p.clientName && <div className="mt-0.5 truncate text-xs text-brand-sage">{p.clientName}</div>}
        </div>
        <span className="shrink-0 rounded border border-[#D6C89E]/25 px-1.5 py-0.5 text-2xs text-brand-mist">{STATUS[p.status]}</span>
      </div>
      <div className="relative mt-5 grid grid-cols-3 gap-3 border-t border-[#D7E0DA]/15 pt-4 text-xs text-brand-sage">
        <div className="flex items-center gap-1.5"><Users size={13} /><span className="font-num text-brand-mist">{s.members}</span> 成员</div>
        <div className="flex items-center gap-1.5"><ListChecks size={13} /><span className="font-num text-brand-mist">{s.fa}</span> 任务</div>
        <div className="flex items-center gap-1.5"><FileSearch size={13} /><span className="font-num text-brand-mist">{s.dd}</span> DD</div>
      </div>
      <div className="relative mt-4 flex items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {MODULES.filter((m) => s.modules.includes(m.key)).map((m) => (
            <span key={m.key} className="rounded bg-[#D6C89E]/15 px-1.5 py-0.5 text-[10px] text-[#E8DFC4]">{m.label}</span>
          ))}
        </div>
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-2xs text-brand-sage">
          {ROLE_LABEL[p.myRole]} {l.newTab ? <ExternalLink size={12} /> : <ChevronRight size={13} className="transition group-hover:translate-x-0.5" />}
        </span>
      </div>
    </a>
  );
}

/** VDR 项目卡片：使用 VDR 站点的 Canopy 配色（深翡翠底、赤陶强调、沙丘米文字），与 FA 项目一眼区分 */
function VdrCard({ p, members, files, sites }: { p: Proj; members: number; files: number; sites: Sites }) {
  const l = projectLink(p, sites);
  return (
    <a
      href={l.href}
      {...newTabProps(l.newTab)}
      className="group relative flex flex-col overflow-hidden rounded-lg border border-[#3A6D66]/60 bg-gradient-to-br from-[#1E3F3B] to-[#142B28] p-5 shadow-panel transition hover:border-[#C96C55]/70 hover:from-[#234843]"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-[#C96C55]" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-2xs tracking-[0.18em] text-[#D98A74]">{p.code}</div>
          <div className="mt-1 truncate text-[16px] font-medium text-[#F7EFE5]">{p.name}</div>
          {p.clientName && <div className="mt-0.5 truncate text-xs text-[#C8B8A4]">{p.clientName}</div>}
        </div>
        <span className="shrink-0 rounded border border-[#E5D3BE]/25 px-1.5 py-0.5 text-2xs text-[#E5D3BE]">{STATUS[p.status]}</span>
      </div>
      <div className="relative mt-5 grid grid-cols-3 gap-3 border-t border-[#E5D3BE]/15 pt-4 text-xs text-[#B9A994]">
        <div className="flex items-center gap-1.5"><Users size={13} /><span className="font-num text-[#E5D3BE]">{members}</span> 成员</div>
        <div className="flex items-center gap-1.5"><Files size={13} /><span className="font-num text-[#E5D3BE]">{files}</span> 文件</div>
        <div className="truncate font-num text-[11px]">更新 {fmtDate(p.updatedAt)}</div>
      </div>
      <div className="relative mt-4 flex items-center justify-between">
        <span className="flex items-center gap-1 rounded bg-[#C96C55]/20 px-1.5 py-0.5 text-[10px] text-[#F0C3B5]"><FolderLock size={11} />{p.kind === "vdr" ? "Virtual Data Room" : "FA 项目数据室"}</span>
        <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-2xs text-[#C8B8A4]">
          {ROLE_LABEL[p.myRole]} {l.newTab ? <ExternalLink size={12} /> : <ChevronRight size={13} className="transition group-hover:translate-x-0.5" />}
        </span>
      </div>
    </a>
  );
}
