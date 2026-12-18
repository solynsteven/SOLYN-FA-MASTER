"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Settings2, ChevronRight, ExternalLink, FolderLock, Briefcase } from "lucide-react";
import { Alert, Badge, Modal, useAction } from "@/components/ui";
import { createProject, deleteProject, setProjectStatus, setProjectKind } from "../actions";
import { projectLink, newTabProps, type Sites } from "@/lib/site-links";
import { cn } from "@/lib/cn";
import { MODULES } from "@/lib/modules";
import { fmtDate } from "@/lib/format";

type Kind = "fa" | "vdr";
const KIND_LABEL: Record<Kind, string> = { fa: "FA 管理项目", vdr: "VDR 项目" };
type P = {
  id: string; code: string; name: string; kind: Kind; clientName: string; dealType: string; status: "active" | "on_hold" | "closed";
  createdAt: string; members: number; fa: number; dd: number; modules: string[];
};
type U = { id: string; name: string; email: string };

export function ProjectsClient({ projects: all, users, sites }: { projects: P[]; users: U[]; sites: Sites }) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<P | null>(null);
  const [kindChange, setKindChange] = useState<{ p: P; to: Kind } | null>(null);
  const [filter, setFilter] = useState<"all" | Kind>("all");
  const st = useAction();
  const projects = filter === "all" ? all : all.filter((p) => p.kind === filter);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex gap-1 rounded-md border border-line bg-ink-900 p-1">
          {([["all", "全部"], ["fa", "FA 管理项目"], ["vdr", "VDR 项目"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={cn("rounded px-3 py-1.5 text-xs transition", filter === k ? "bg-ink-700 text-brand-paper" : "text-brand-sage hover:text-brand-mist")}>
              {l}<span className="ml-1.5 font-num text-brand-sage">{k === "all" ? all.length : all.filter((p) => p.kind === k).length}</span>
            </button>
          ))}
        </div>
        <button className="btn-primary" onClick={() => setCreating(true)}><Plus size={15} />新建项目</button>
      </div>
      <Alert>{st.error}</Alert>
      <div className="card overflow-hidden">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th w-28">代号</th><th className="th w-36">类型</th><th className="th min-w-[180px]">项目名称</th><th className="th min-w-[100px]">委托方</th><th className="th">启用模块</th>
              <th className="th w-20 text-right">成员</th><th className="th w-24 text-right">FA / DD</th><th className="th w-28">状态</th>
              <th className="th w-28">创建日期</th><th className="th w-40" />
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id} className="hover:bg-ink-850/60">
                <td className="td font-num tracking-wider text-brand-paper">{p.code}</td>
                <td className="td">
                  <select className="input py-1 text-xs" value={p.kind} onChange={(e) => setKindChange({ p, to: e.target.value as Kind })}>
                    <option value="fa">FA 管理项目</option>
                    <option value="vdr">VDR 项目</option>
                  </select>
                </td>
                <td className="td text-brand-paper">{p.name}{p.dealType && <div className="text-2xs text-brand-sage">{p.dealType}</div>}</td>
                <td className="td text-brand-sage">{p.clientName || "—"}</td>
                <td className="td">
                  <div className="flex flex-wrap gap-1">
                    {MODULES.filter((m) => p.modules.includes(m.key)).map((m) => <Badge key={m.key} tone="outline">{m.label}</Badge>)}
                  </div>
                </td>
                <td className="td text-right font-num">{p.members}</td>
                <td className="td text-right font-num">{p.fa} / {p.dd}</td>
                <td className="td">
                  <select
                    className="input py-1 text-xs"
                    value={p.status}
                    onChange={(e) => st.exec(() => setProjectStatus(p.id, e.target.value as P["status"]), () => router.refresh())}
                  >
                    <option value="active">进行中</option>
                    <option value="on_hold">暂停</option>
                    <option value="closed">已关闭</option>
                  </select>
                </td>
                <td className="td font-num text-xs text-brand-sage">{fmtDate(p.createdAt)}</td>
                <td className="td">
                  <div className="flex justify-end gap-1">
                    {(() => {
                      const set = projectLink(p, sites, "settings");
                      const go = projectLink(p, sites);
                      return (
                        <>
                          <a href={set.href} {...newTabProps(set.newTab)} className="btn-ghost btn-sm" title={p.kind === "vdr" ? "项目管理（新窗口打开 VDR 站点）" : "项目管理"}><Settings2 size={14} /></a>
                          <button className="btn-ghost btn-sm text-danger hover:text-danger" title="删除" onClick={() => setDeleting(p)}><Trash2 size={14} /></button>
                          <a href={go.href} {...newTabProps(go.newTab)} className="btn-ghost btn-sm" title={go.newTab ? "在新窗口中打开 VDR 管理页面" : undefined}>
                            {p.kind === "vdr" ? "管理 VDR" : "进入"}{go.newTab ? <ExternalLink size={12} /> : <ChevronRight size={13} />}
                          </a>
                        </>
                      );
                    })()}
                  </div>
                </td>
              </tr>
            ))}
            {projects.length === 0 && <tr><td colSpan={10} className="td py-12 text-center text-brand-sage">还没有项目，点击右上角「新建项目」开始</td></tr>}
          </tbody>
        </table>
      </div>
      <CreateProjectModal open={creating} onClose={() => setCreating(false)} users={users} sites={sites} />
      {deleting && <DeleteProjectModal p={deleting} onClose={() => setDeleting(null)} />}
      {kindChange && <KindModal {...kindChange} onClose={() => setKindChange(null)} />}
    </>
  );
}

function CreateProjectModal({ open, onClose, users, sites }: { open: boolean; onClose: () => void; users: U[]; sites: Sites }) {
  const router = useRouter();
  const a = useAction();
  const init = { kind: "fa" as Kind, code: "", name: "", clientName: "", dealType: "", description: "", adminUserId: "", modules: MODULES.map((m) => m.key) as string[] };
  const [f, setF] = useState(init);
  return (
    <Modal
      open={open}
      onClose={onClose}
      width="max-w-2xl"
      title="新建项目"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button
            className="btn-primary"
            disabled={a.pending}
            onClick={() =>
              a.exec(() => createProject({ ...f, adminUserId: f.adminUserId || undefined }), (r) => {
                onClose();
                setF(init);
                const id = (r.data as { id: string } | undefined)?.id;
                if (!id) return router.refresh();
                // VDR 项目在新窗口中打开 VDR 站点的项目管理页
                const l = projectLink({ id, kind: f.kind }, sites, "settings");
                if (l.newTab) {
                  window.open(l.href, "_blank", "noopener");
                  router.refresh();
                } else router.push(l.href);
              })
            }
          >
            创建项目
          </button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-3">
        {([
          ["fa", Briefcase, "FA 管理项目", "交易全流程管理：FA 计划、DD、Q&A、数据室等模块可按需启用"],
          ["vdr", FolderLock, "VDR 项目", "独立虚拟数据室：只有 VDR 模块，使用 VDR 独立登录页与配色"],
        ] as const).map(([k, Icon, l, d]) => (
          <button
            key={k}
            type="button"
            onClick={() => setF({ ...f, kind: k })}
            className={cn("flex items-start gap-3 rounded-md border px-3.5 py-3 text-left transition", f.kind === k ? "border-brand-mid bg-brand-green/15" : "border-line hover:border-line-strong")}
          >
            <Icon size={18} className={f.kind === k ? "mt-0.5 text-brand-mist" : "mt-0.5 text-brand-sage"} />
            <span>
              <span className="block text-sm text-brand-paper">{l}</span>
              <span className="mt-0.5 block text-2xs leading-4 text-brand-sage">{d}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">项目代号 *</label><input className="input font-num uppercase tracking-wider" placeholder="如 QSGJ-2026" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></div>
        <div><label className="label">项目名称 *</label><input className="input" placeholder="如 青山国际并购项目" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
        <div><label className="label">委托方 / 客户</label><input className="input" value={f.clientName} onChange={(e) => setF({ ...f, clientName: e.target.value })} /></div>
        <div>
          <label className="label">交易类型</label>
          <input className="input" list="deal-types" value={f.dealType} onChange={(e) => setF({ ...f, dealType: e.target.value })} />
          <datalist id="deal-types">
            {["买方并购", "卖方并购", "股权融资", "债权融资", "Pre-IPO", "重组"].map((x) => <option key={x} value={x} />)}
          </datalist>
        </div>
        <div className="col-span-2"><label className="label">项目简介</label><textarea className="input min-h-[64px]" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        {f.kind === "fa" && <div className="col-span-2">
          <label className="label">启用的业务模块</label>
          <div className="grid grid-cols-3 gap-2">
            {MODULES.map((m) => {
              const on = f.modules.includes(m.key);
              return (
                <label key={m.key} className={`flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 transition ${on ? "border-brand-mid bg-brand-green/15" : "border-line"}`}>
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-[#3F6E58]"
                    checked={on}
                    onChange={() => setF({ ...f, modules: on ? f.modules.filter((x) => x !== m.key) : [...f.modules, m.key] })}
                  />
                  <span>
                    <span className="block text-sm text-brand-paper">{m.label}</span>
                    <span className="block text-2xs text-brand-sage">{m.ready ? m.en : "规划中"}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>}
        <div className="col-span-2">
          <label className="label">指定项目管理员（可选，之后也可在项目管理中添加）</label>
          <select className="input" value={f.adminUserId} onChange={(e) => setF({ ...f, adminUserId: e.target.value })}>
            <option value="">暂不指定</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
          </select>
        </div>
      </div>
      <p className="mt-3 text-2xs leading-5 text-brand-sage">
        {f.kind === "vdr" ? "VDR 项目创建后可在「项目管理 → 登录页品牌」上传 16:9 品牌图片，外部用户通过 VDR 独立登录页进入。项目类型之后可在本页修改。" : "创建后会为 FA 项目管理与 DD 管理生成一套默认字段，可在「项目管理 → 字段配置」中增删改。"}
      </p>
      <div className="mt-3"><Alert>{a.error}</Alert></div>
    </Modal>
  );
}

function DeleteProjectModal({ p, onClose }: { p: P; onClose: () => void }) {
  const router = useRouter();
  const a = useAction();
  const [code, setCode] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title="删除项目"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button
            className="btn border border-danger/50 bg-danger/15 text-danger hover:bg-danger/25"
            disabled={a.pending || code.trim().toUpperCase() !== p.code}
            onClick={() => a.exec(() => deleteProject(p.id, code), () => { onClose(); router.refresh(); })}
          >
            永久删除
          </button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-brand-mist">
        将永久删除项目 <b className="text-brand-paper">{p.name}</b> 及其全部任务记录（FA {p.fa} 条、DD {p.dd} 条）、字段配置、成员关系与变更历史，无法恢复。
      </p>
      <label className="label mt-4">请输入项目代号 <span className="font-num text-brand-paper">{p.code}</span> 以确认</label>
      <input className="input font-num uppercase" value={code} onChange={(e) => setCode(e.target.value)} />
      <div className="mt-3"><Alert>{a.error}</Alert></div>
    </Modal>
  );
}

function KindModal({ p, to, onClose }: { p: P; to: Kind; onClose: () => void }) {
  const router = useRouter();
  const a = useAction();
  return (
    <Modal
      open
      onClose={onClose}
      title="修改项目类型"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" disabled={a.pending} onClick={() => a.exec(() => setProjectKind(p.id, to), () => { onClose(); router.refresh(); })}>确认修改</button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-brand-mist">
        将 <b className="text-brand-paper">{p.name}</b> 从「{KIND_LABEL[p.kind]}」改为「{KIND_LABEL[to]}」。
      </p>
      <p className="mt-3 text-xs leading-relaxed text-brand-sage">
        {to === "vdr"
          ? "改为 VDR 项目后只保留数据室模块，FA 计划、DD、Q&A 等模块会被隐藏（数据不会删除，改回 FA 管理项目即可恢复）。项目将改在 VDR 站点中打开，邀请与分享链接使用 VDR 域名。"
          : "改为 FA 管理项目后会启用全部可用模块（可在项目管理 → 业务模块中调整），项目改在 FA 主站中打开。"}
      </p>
      <div className="mt-3"><Alert>{a.error}</Alert></div>
    </Modal>
  );
}
