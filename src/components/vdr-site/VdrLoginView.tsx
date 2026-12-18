import type { CSSProperties, ReactNode } from "react";
import { ShieldCheck, Fingerprint, ScanEye } from "lucide-react";

/**
 * VDR 独立登录页版式（Canopy 秘境配色：深翡翠 #2E5D57 / 赤陶 #C96C55 / 沙丘米 #E5D3BE）。
 * 左侧：Logo + 16:9 品牌区（项目管理员上传的图片，未上传时为默认图案）+ 项目对外名称；右侧：沙丘米表单面板。
 * 纯展示组件，登录页、邀请页、二次验证页与「项目管理 → 登录页品牌」中的缩略预览共用。
 */
export type VdrLoginBrand = { imageUrl?: string | null; title?: string | null; subtitle?: string | null };

/** 表单面板内覆盖的颜色变量：浅色底上让副文字、输入框边框有足够对比度 */
export const VDR_PANEL_VARS = {
  "--brand-sage": "122 110 96",
  "--brand-pine": "46 93 87",
  "--brand-green": "201 108 85",
  "--brand-mid": "176 88 67",
  "--brand-mist": "229 211 190",
  "--auth-line": "214 196 174",
} as CSSProperties;

export function VdrLoginView({
  brand,
  children,
  preview,
  compact,
  logo,
}: {
  brand: VdrLoginBrand;
  children: ReactNode;
  /** 预览模式：顶部显示提示条 */
  preview?: boolean;
  /** 设置页内的缩略预览：不占满屏幕高度 */
  compact?: boolean;
  logo: ReactNode;
}) {
  const title = brand.title?.trim() || "Solyn Virtual Data Room";
  return (
    <div className={`relative overflow-hidden bg-[#2E5D57] text-[#F3E9DC] ${compact ? "h-full" : "min-h-screen"}`}>
      {preview && (
        <div className="absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full bg-[#C96C55] px-4 py-1 text-xs font-medium text-[#FBF4EC] shadow-lg">
          预览模式 · 登录表单不可用
        </div>
      )}
      {/* 背景：右下角柔和光晕 */}
      <div aria-hidden className="pointer-events-none absolute -bottom-1/3 left-1/4 h-[70%] w-[50%] rounded-full bg-[#3A6D66] opacity-30 blur-3xl" />
      <div className={`relative grid ${compact ? "h-full grid-cols-[1.35fr_1fr]" : "min-h-screen lg:grid-cols-[1.35fr_1fr]"}`}>
        {/* 左：品牌区 */}
        <section className={`flex flex-col justify-between gap-8 ${compact ? "p-8" : "px-6 pb-8 pt-8 sm:px-10 lg:p-14"}`}>
          <div className="flex items-center gap-4">
            {logo}
            <span className="h-6 w-px bg-[#E5D3BE]/30" />
            <span className="text-[11px] font-medium uppercase tracking-[0.32em] text-[#E5D3BE]/75">Virtual Data Room</span>
          </div>

          <div className="w-full max-w-[780px]">
            <div className="mb-3 flex items-center gap-2 text-[11px] uppercase tracking-[0.28em] text-[#E5D3BE]/60">
              <span className="h-px w-8 bg-[#C96C55]" />
              Confidential
            </div>
            <div className="relative aspect-video w-full overflow-hidden rounded-[22px] bg-[#244B45] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.55)] ring-1 ring-[#E5D3BE]/20">
              {brand.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brand.imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
              ) : (
                <DefaultArt />
              )}
            </div>
            <h1 className={`mt-6 font-medium leading-tight tracking-[0.02em] text-[#F7EFE5] ${compact ? "text-xl" : "text-2xl lg:text-[30px]"}`}>{title}</h1>
            {brand.subtitle?.trim() && <p className="mt-2 max-w-xl text-sm leading-6 text-[#E5D3BE]/75">{brand.subtitle}</p>}
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] tracking-[0.08em] text-[#E5D3BE]/65">
            <span className="flex items-center gap-1.5"><ShieldCheck size={13} className="text-[#C96C55]" />AES-256 加密存储</span>
            <span className="flex items-center gap-1.5"><Fingerprint size={13} className="text-[#C96C55]" />身份水印</span>
            <span className="flex items-center gap-1.5"><ScanEye size={13} className="text-[#C96C55]" />全程访问留痕</span>
          </div>
        </section>

        {/* 右：表单面板（赤陶 + 沙丘米两块圆角板叠放） */}
        <section className={`relative ${compact ? "" : "min-h-[560px]"}`}>
          <div aria-hidden className={`absolute bg-[#C96C55] ${compact ? "inset-y-10 left-0 right-0 rounded-l-[28px]" : "inset-x-0 top-0 h-full rounded-t-[36px] lg:inset-y-16 lg:left-0 lg:h-auto lg:rounded-l-[44px] lg:rounded-tr-none"}`} />
          <div aria-hidden className={`absolute bg-[#16302C] ${compact ? "inset-y-6 left-[14px] right-0 rounded-l-[28px]" : "inset-x-0 bottom-0 top-3 rounded-t-[36px] lg:inset-y-8 lg:left-6 lg:top-8 lg:rounded-l-[44px] lg:rounded-tr-none"}`} />
          <div
            style={VDR_PANEL_VARS}
            className={`absolute flex items-center justify-center bg-[#F4EBDF] text-[#2E5D57] ${
              compact ? "inset-y-0 left-[20px] right-0 rounded-l-[28px] px-6" : "inset-x-0 bottom-0 top-5 rounded-t-[36px] px-6 py-10 lg:inset-y-0 lg:left-8 lg:top-0 lg:rounded-l-[44px] lg:rounded-tr-none lg:px-10"
            }`}
          >
            <div className={`w-full ${compact ? "max-w-[260px]" : "max-w-[360px]"}`}>
              <div className={`font-display italic leading-none text-[#C96C55] ${compact ? "text-[34px]" : "text-[48px]"}`}>Data Room</div>
              <div className="mb-8 mt-2 text-[11px] uppercase tracking-[0.3em] text-[#2E5D57]/70">Secure · Structured · Shared</div>
              {children}
              <p className="mt-8 border-t border-[#2E5D57]/15 pt-4 text-center text-[11px] leading-5 text-[#7A6E60]">
                仅限受邀人员使用 · 所有访问、预览与下载均会记录
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

/** 未上传品牌图片时的默认图案：三块圆角色板叠放（呼应配色方案） */
function DefaultArt() {
  return (
    <div className="absolute inset-0 bg-[#1F423D]">
      <div className="absolute -right-[6%] top-[14%] h-[86%] w-[62%] rounded-tl-[48px] bg-[#C96C55]" />
      <div className="absolute -right-[6%] top-[38%] h-[70%] w-[54%] rounded-tl-[44px] bg-[#14201E]" />
      <div className="absolute -right-[6%] top-[40%] h-[70%] w-[54%] rounded-tl-[44px] bg-[#E5D3BE]" />
      <div className="absolute left-[7%] top-[16%] max-w-[44%]">
        <div className="font-display text-[clamp(28px,5.2vw,64px)] italic leading-[0.95] text-[#E5D3BE]">Secure</div>
        <div className="font-display text-[clamp(28px,5.2vw,64px)] italic leading-[0.95] text-[#C96C55]">by design</div>
        <div className="mt-4 text-[clamp(9px,0.9vw,12px)] uppercase tracking-[0.3em] text-[#E5D3BE]/70">Solyn · Data Room</div>
      </div>
    </div>
  );
}

/** 浅色面板内的输入框样式 */
export const vdrInput =
  "w-full rounded-lg border border-[#D6C4AE] bg-[#FBF6EF] px-3.5 py-2.5 text-sm text-[#1E3F3A] outline-none transition placeholder:text-[#A8998A] focus:border-[#C96C55] focus:ring-2 focus:ring-[#C96C55]/20";
