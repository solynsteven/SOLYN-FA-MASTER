/** 客户端 / 服务端通用：根据项目类型决定链接去向（跨站点时新开窗口） */
export type Sites = { onVdr: boolean; fa: string; vdr: string };
export type ProjectKindT = "fa" | "vdr";

/**
 * - VDR 项目：在 VDR 站点打开（FA 主站中新开窗口）
 * - FA 项目：在 FA 主站打开；但在 VDR 站点上，FA 项目的数据室（/vdr）可直接在 VDR 站点使用（两边打通），
 *   其他模块新开窗口回到 FA 主站
 */
export function projectLink(
  p: { id: string; kind?: ProjectKindT | string | null; hasVdr?: boolean },
  sites: Sites,
  sub?: string,
): { href: string; newTab: boolean } {
  const isVdr = p.kind === "vdr";
  if (!isVdr && sites.onVdr && p.hasVdr && (!sub || sub === "vdr" || sub.startsWith("vdr/"))) {
    return { href: `/p/${p.id}/${sub ?? "vdr"}`, newTab: false };
  }
  const path = sub ? `/p/${p.id}/${sub}` : isVdr ? `/p/${p.id}/vdr` : `/p/${p.id}`;
  if (isVdr === sites.onVdr) return { href: path, newTab: false };
  const base = isVdr ? sites.vdr : sites.fa;
  return { href: `${base}${path}`, newTab: true };
}

/** VDR 站点上可见的项目：VDR 项目 + 启用了数据室模块的 FA 项目 */
export const visibleOnVdrSite = (p: { kind?: string | null; hasVdr?: boolean }) => p.kind === "vdr" || !!p.hasVdr;

export const newTabProps = (newTab: boolean) => (newTab ? { target: "_blank", rel: "noopener" } : {});
