import { redirect } from "next/navigation";
import { VdrAuthShell } from "../VdrAuthShell";
import { VdrLoginForm } from "./VdrLoginForm";
import { hasAnyUser } from "../actions";
import { getCurrentUser } from "@/lib/auth";
import { roomFrom } from "@/lib/vdr/brand";

export const metadata = { title: "登录数据室" };
export const dynamic = "force-dynamic";

/**
 * VDR 独立登录页：VDR 域名（VDR_SITE_URL）上的默认登录页，也可在主站以 /vdr-login 访问。
 * ?room=<项目ID> 或 ?next=/p/<项目ID>/... 时显示该项目的品牌图片；?preview=1 为项目管理员预览。
 */
export default async function VdrLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; room?: string; preview?: string }> }) {
  const { next, room: r, preview } = await searchParams;
  const isPreview = preview === "1";
  if (!isPreview) {
    if (!(await hasAnyUser())) redirect("/setup");
    if (await getCurrentUser()) {
      const room = roomFrom(r, next);
      redirect(next?.startsWith("/") && !next.startsWith("//") ? next : room ? `/p/${room}/vdr` : "/");
    }
  }
  const room = roomFrom(r, next);
  return (
    <VdrAuthShell projectId={room} preview={isPreview}>
      <VdrLoginForm next={next ?? "/"} room={room} disabled={isPreview} />
    </VdrAuthShell>
  );
}
