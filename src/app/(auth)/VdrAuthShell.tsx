import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { VdrLoginView } from "@/components/vdr-site/VdrLoginView";
import { loadLoginBrand } from "@/lib/vdr/brand";

/** VDR 站点的认证页外壳（登录 / 二次验证 / 接受邀请）：带项目品牌区 */
export async function VdrAuthShell({ projectId, preview, children }: { projectId: string | null; preview?: boolean; children: ReactNode }) {
  const brand = await loadLoginBrand(projectId);
  return (
    <VdrLoginView brand={brand} preview={preview} logo={<Logo variant="white" height={34} />}>
      {children}
    </VdrLoginView>
  );
}
