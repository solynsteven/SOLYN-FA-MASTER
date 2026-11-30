"use client";

import { useMemo, useState } from "react";
import { Folder, Layers, AlertTriangle, ChevronRight } from "lucide-react";
import { Alert, Modal, cn, useAction } from "@/components/ui";
import { levelMeta, has } from "@/lib/vdr/constants";
import type { VdrLevel } from "@/db/schema";
import { moveItems } from "@/app/p/[projectId]/vdr/actions";
import type { VFile, VFolder } from "./types";

const coll = new Intl.Collator(["ja", "zh-CN", "en"], { numeric: true, sensitivity: "base" });
type PermChoice = "inherit" | "keep" | "reset";

/**
 * 移动文件 / 目录：选择目标目录，并决定移动后的权限——
 *  继承目标目录的权限（清除单独设置） / 保留原有单独权限 / 移动后重新设置（仅单个对象）
 */
export function MoveDialog({ projectId, folders, files: selFiles, dirs: selFolders, currentId, isManager, matrixOf, hasOwn, onClose, onMoved }: {
  projectId: string; folders: VFolder[]; files: VFile[]; dirs: VFolder[]; currentId: string | null; isManager: boolean;
  matrixOf?: (folderId: string) => { g: string; l: VdrLevel }[];
  hasOwn: (type: "folder" | "file", id: string) => boolean;
  onClose: () => void;
  onMoved: (r: { targetId: string; reset: { type: "folder" | "file"; id: string; name: string } | null }) => void;
}) {
  const a = useAction();
  const [target, setTarget] = useState<string | null>(null);
  const byId = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const phaseOf = (id: string | null) => { let f = id ? byId.get(id) : undefined; let n = 0; while (f?.parentId && n++ < 60) f = byId.get(f.parentId); return f; };

  // 不可选：被移动的目录本身及其下级、当前所在目录；非管理员还需对目标目录有「上传」权限
  const blocked = useMemo(() => {
    const s = new Set<string>(selFolders.map((f) => f.id));
    let grew = true;
    while (grew) { grew = false; for (const f of folders) if (f.parentId && s.has(f.parentId) && !s.has(f.id)) { s.add(f.id); grew = true; } }
    return s;
  }, [folders, selFolders]);
  const sameParent = (id: string) => selFiles.every((f) => f.folderId === id) && selFolders.every((f) => f.parentId === id);
  const selectable = (f: VFolder) => !blocked.has(f.id) && !sameParent(f.id) && (isManager || has(f.caps, "upload"));

  const kids = (pid: string | null) => folders.filter((f) => f.parentId === pid).sort((x, y) => coll.compare(x.name, y.name));
  const Tree = ({ pid, depth }: { pid: string | null; depth: number }) => (
    <>
      {kids(pid).map((f) => {
        const ok = selectable(f);
        return (
          <div key={f.id}>
            <button type="button" disabled={!ok} onClick={() => setTarget(f.id)}
              className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm", target === f.id ? "bg-brand-green/40 text-brand-paper ring-1 ring-brand-mid" : ok ? "text-brand-mist hover:bg-ink-700" : "cursor-not-allowed text-brand-sage/50")}
              style={{ paddingLeft: 8 + depth * 16 }}>
              {f.isPhase ? <Layers size={14} className="shrink-0" /> : <Folder size={14} className="shrink-0" />}
              <span className="truncate">{f.name}</span>
              {f.id === currentId && <span className="text-2xs text-brand-sage">（当前目录）</span>}
              {blocked.has(f.id) && <span className="text-2xs text-brand-sage">（被移动的目录）</span>}
            </button>
            {!blocked.has(f.id) && <Tree pid={f.id} depth={depth + 1} />}
          </div>
        );
      })}
    </>
  );

  const total = selFiles.length + selFolders.length;
  const ownItems = [...selFiles.filter((f) => hasOwn("file", f.id)).map((f) => f.name), ...selFolders.filter((f) => hasOwn("folder", f.id)).map((f) => f.name)];
  const single = total === 1 ? (selFiles[0] ? { type: "file" as const, id: selFiles[0].id, name: selFiles[0].name } : { type: "folder" as const, id: selFolders[0].id, name: selFolders[0].name }) : null;
  const [choice, setChoice] = useState<PermChoice | null>(isManager ? (ownItems.length ? null : "inherit") : "keep");

  const srcPhases = new Set([...selFiles.map((f) => phaseOf(f.folderId)?.id), ...selFolders.map((f) => phaseOf(f.id)?.id)]);
  const tgtPhase = target ? phaseOf(target) : undefined;
  const crossPhase = !!tgtPhase && [...srcPhases].some((p) => p && p !== tgtPhase.id);
  const tgtPath = (() => { const names: string[] = []; let f = target ? byId.get(target) : undefined; let n = 0; while (f && n++ < 60) { names.unshift(f.name); f = f.parentId ? byId.get(f.parentId) : undefined; } return names; })();

  const go = () => {
    if (!target || !choice) return;
    a.exec(() => moveItems(projectId, { fileIds: selFiles.map((f) => f.id), folderIds: selFolders.map((f) => f.id), targetId: target, perm: choice === "inherit" ? "inherit" : "keep" }),
      () => onMoved({ targetId: target, reset: choice === "reset" ? single : null }));
  };

  const Opt = ({ v, title, desc, disabled }: { v: PermChoice; title: string; desc: string; disabled?: boolean }) => (
    <label className={cn("flex cursor-pointer gap-2.5 rounded border px-3 py-2.5", choice === v ? "border-brand-mid bg-brand-green/20" : "border-line hover:border-line-strong", disabled && "cursor-not-allowed opacity-40")}>
      <input type="radio" name="perm" className="mt-1 accent-[#3F6E58]" disabled={disabled} checked={choice === v} onChange={() => setChoice(v)} />
      <span><span className="text-sm text-brand-paper">{title}</span><span className="mt-0.5 block text-2xs leading-relaxed text-brand-sage">{desc}</span></span>
    </label>
  );

  return (
    <Modal open onClose={onClose} width="max-w-2xl" title={`移动 ${total} 项${selFolders.length ? `（${selFiles.length} 个文件、${selFolders.length} 个目录）` : ""}`}
      footer={<><button className="btn-secondary" onClick={onClose}>取消</button><button className="btn-primary" disabled={!target || !choice || a.pending} onClick={go}>{a.pending ? "移动中…" : choice === "reset" ? "移动并设置权限" : "移动"}</button></>}>
      <Alert>{a.error}</Alert>
      <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
        <div className="min-w-0">
          <div className="mb-1.5 text-xs text-brand-sage">1. 选择目标目录</div>
          <div className="max-h-[340px] overflow-y-auto rounded border border-line p-1">
            <Tree pid={null} depth={0} />
          </div>
        </div>
        <div className="min-w-0 space-y-2">
          <div className="text-xs text-brand-sage">2. 移动后的权限</div>
          {target && (
            <div className="rounded bg-ink-850 px-3 py-2 text-2xs text-brand-sage">
              <div className="flex flex-wrap items-center gap-1 text-brand-mist">{tgtPath.map((n, i) => <span key={i} className="inline-flex items-center gap-1">{i > 0 && <ChevronRight size={10} />}{n}</span>)}</div>
              {matrixOf && (
                <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1">
                  目标目录各权限组：
                  {matrixOf(target).map((x) => <span key={x.g} className="font-num"><span className="text-brand-mist">{x.g}</span> <span style={{ color: levelMeta(x.l).color }}>{levelMeta(x.l).label}</span></span>)}
                </div>
              )}
            </div>
          )}
          {isManager ? (
            <>
              <Opt v="inherit" title="继承目标目录的权限" desc={ownItems.length ? `清除所选对象上的单独权限设置（${ownItems.length} 项有单独设置），移动后与目标目录一致。` : "所选对象没有单独权限设置，移动后自动与目标目录一致。"} />
              <Opt v="keep" title="保留原有的单独权限" desc={ownItems.length ? "保留所选对象上已有的单独权限规则；未单独设置的部分随新位置继承。" : "所选对象没有单独权限设置，效果与「继承」相同。"} />
              <Opt v="reset" title="移动后重新设置权限" disabled={!single} desc={single ? "移动完成后立即打开权限设置，可为该对象重新指定各权限组与用户的权限。" : "仅在移动单个文件或目录时可用。多项移动后可逐个点「权限」设置。"} />
              {ownItems.length > 0 && <p className="text-2xs text-brand-sage">有单独权限设置：{ownItems.slice(0, 5).join("、")}{ownItems.length > 5 ? ` 等 ${ownItems.length} 项` : ""}</p>}
            </>
          ) : (
            <p className="rounded border border-line px-3 py-2 text-2xs leading-relaxed text-brand-sage">文件将保留原有的单独权限设置，其余权限随目标目录继承。如需调整，请联系项目管理员。</p>
          )}
          {crossPhase && (
            <div className="flex gap-2 rounded border border-warn/40 bg-warn/10 px-3 py-2 text-2xs leading-relaxed text-warn">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>将移动到另一个 Phase 区「{tgtPhase!.name}」：文件的可见性也将受该 Phase 区的开放方式与访问密码控制。</span>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
