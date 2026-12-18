import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const PUBLIC = ["/login", "/setup", "/invite", "/vdr-login", "/vdr-brand"];

/** VDR 独立域名（VDR_SITE_URL 的 host），未配置返回空 */
function vdrHost() {
  const v = process.env.VDR_SITE_URL?.trim();
  if (!v) return "";
  try {
    return new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).host.toLowerCase();
  } catch {
    return "";
  }
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").toLowerCase();
  const onVdr = !!vdrHost() && host === vdrHost();
  const loginPath = onVdr ? "/vdr-login" : "/login";

  // 把路径传给根布局，用于决定页面配色
  const reqHeaders = new Headers(req.headers);
  reqHeaders.set("x-pathname", pathname);
  const pass = () => NextResponse.next({ request: { headers: reqHeaders } });

  // VDR 域名上的 /login 统一转到 VDR 登录页
  if (onVdr && pathname === "/login") {
    const url = req.nextUrl.clone();
    url.pathname = "/vdr-login";
    url.search = search;
    return NextResponse.redirect(url);
  }
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return pass();

  // 可能同时存在「仅本域名」与「共享域名」两个会话 cookie，任一有效即可（会话是否已撤销由页面再校验）
  const tokens = req.cookies.getAll("solyn_session").map((c) => c.value);
  let ok = false;
  if (process.env.AUTH_SECRET) {
    for (const t of tokens) {
      try {
        await jwtVerify(t, new TextEncoder().encode(process.env.AUTH_SECRET));
        ok = true;
        break;
      } catch {}
    }
  }
  if (!ok) {
    const url = req.nextUrl.clone();
    url.pathname = loginPath;
    url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return pass();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|brand/|icon.png|apple-icon.png|favicon.ico).*)"],
};
