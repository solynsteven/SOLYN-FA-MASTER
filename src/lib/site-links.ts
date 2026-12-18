/** 客户端 / 服务端通用：根据项目类型决定链接去向（跨站点时新开窗口） */
export type Sites = { onVdr: boolean; fa: string; vdr: string };
export type ProjectKindT = "fa" | "vdr";

export function projectLink(p: { id: string; kind?: ProjectKindT | string | null }, sites: Sites, sub?: string): { href: string; newTab: boolean } {
  const isVdr = p.kind === "vdr";
  const path = sub ? `/p/${p.id}/${sub}` : isVdr ? `/p/${p.id}/vdr` : `/p/${p.id}`;
  // VDR 项目在 FA 主站中打开、或 FA 项目在 VDR 站中打开：新开窗口跳到对应站点
  if (isVdr === sites.onVdr) return { href: path, newTab: false };
  const base = isVdr ? sites.vdr : sites.fa;
  return { href: `${base}${path}`, newTab: true };
}

export const newTabProps = (newTab: boolean) => (newTab ? { target: "_blank", rel: "noopener" } : {});
