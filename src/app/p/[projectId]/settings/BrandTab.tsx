"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, ExternalLink, Copy, Check, Trash2, Info } from "lucide-react";
import { Alert, useAction } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { VdrLoginView, vdrInput } from "@/components/vdr-site/VdrLoginView";
import { saveVdrBrand } from "./actions";

const W = 1440;
const H = 860;

/** 「项目管理 → 登录页品牌」：上传 16:9 品牌图片、设置标题，实时预览 VDR 登录页 */
export function BrandTab({
  projectId,
  brand,
  defaultTitle,
  loginUrl,
}: {
  projectId: string;
  brand: { imageUrl: string | null; title: string; subtitle: string };
  defaultTitle: string;
  loginUrl: string;
}) {
  const router = useRouter();
  const a = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [local, setLocal] = useState<string | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [remove, setRemove] = useState(false);
  const [title, setTitle] = useState(brand.title);
  const [subtitle, setSubtitle] = useState(brand.subtitle);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => { if (local) URL.revokeObjectURL(local); }, [local]);

  const pick = (f: File | null) => {
    if (!f) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(f.type)) return a.setError("仅支持 PNG、JPG、WebP 图片");
    if (f.size > 8 * 1024 * 1024) return a.setError("图片不能超过 8MB");
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => setRatio(img.naturalWidth / img.naturalHeight);
    img.src = url;
    setFile(f);
    setLocal(url);
    setRemove(false);
  };

  const imageUrl = remove ? null : local ?? brand.imageUrl;
  const dirty = !!file || remove || title !== brand.title || subtitle !== brand.subtitle;
  const save = () => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    if (remove) fd.set("remove", "1");
    fd.set("title", title);
    fd.set("subtitle", subtitle);
    a.exec(() => saveVdrBrand(projectId, fd), () => {
      setFile(null);
      setRemove(false);
      router.refresh();
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
      <div className="space-y-4">
        <div className="card space-y-4 p-5">
          <div>
            <div className="text-sm text-brand-paper">品牌图片（16:9）</div>
            <p className="mt-1 text-2xs leading-relaxed text-brand-sage">显示在 VDR 登录页、邀请页与二次验证页左侧的品牌区。建议 1920×1080 像素，PNG / JPG / WebP，不超过 8MB；非 16:9 的图片会居中裁切。</p>
          </div>
          <div
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0] ?? null); }}
            className="relative flex aspect-video cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-line-strong bg-ink-950 transition hover:border-brand-sage"
          >
            {imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
            ) : (
              <div className="text-center text-brand-sage">
                <ImagePlus size={26} strokeWidth={1.3} className="mx-auto mb-2" />
                <div className="text-xs">点击或拖入图片</div>
                <div className="mt-0.5 text-2xs">未上传时显示默认图案</div>
              </div>
            )}
          </div>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          {ratio && Math.abs(ratio - 16 / 9) > 0.03 && (
            <div className="flex items-start gap-1.5 text-2xs leading-4 text-warn"><Info size={12} className="mt-0.5 shrink-0" />所选图片比例约为 {ratio.toFixed(2)}:1，不是 16:9，登录页会居中裁切。</div>
          )}
          <div className="flex gap-2">
            <button className="btn-secondary btn-sm" onClick={() => input.current?.click()}><ImagePlus size={13} />{imageUrl ? "更换图片" : "选择图片"}</button>
            {(brand.imageUrl || file) && !remove && (
              <button className="btn-ghost btn-sm text-danger hover:text-danger" onClick={() => { setFile(null); setLocal(null); setRatio(null); setRemove(!!brand.imageUrl); }}>
                <Trash2 size={13} />移除图片
              </button>
            )}
          </div>
          <div>
            <label className="label">标题</label>
            <input className="input" value={title} maxLength={60} placeholder={defaultTitle} onChange={(e) => setTitle(e.target.value)} />
            <p className="mt-1 text-2xs text-brand-sage">留空时显示项目的对外显示名称「{defaultTitle}」，不会显示真实项目名称。</p>
          </div>
          <div>
            <label className="label">副标题（可选）</label>
            <input className="input" value={subtitle} maxLength={140} placeholder="如：仅供受邀方在保密协议下审阅" onChange={(e) => setSubtitle(e.target.value)} />
          </div>
          <Alert>{a.error}</Alert>
          <Alert kind="success">{a.message}</Alert>
          <button className="btn-primary w-full" disabled={a.pending || !dirty} onClick={save}>{a.pending ? "保存中…" : "保存"}</button>
        </div>

        <div className="card space-y-3 p-5">
          <div className="text-sm text-brand-paper">本项目的登录地址</div>
          <p className="text-2xs leading-relaxed text-brand-sage">邀请邮件、分享链接会自动带上本项目的品牌区；也可以把下面的地址直接发给已有账号的用户。</p>
          <div className="flex gap-2">
            <input className="input font-mono text-2xs" readOnly value={loginUrl} onFocus={(e) => e.target.select()} />
            <button
              className="btn-secondary btn-sm shrink-0"
              onClick={() => { navigator.clipboard.writeText(loginUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </div>
          <a href={`${loginUrl}&preview=1`} target="_blank" rel="noopener" className="btn-secondary btn-sm w-full">
            <ExternalLink size={13} />在新窗口预览登录页{dirty ? "（显示已保存的版本）" : ""}
          </a>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="eyebrow">登录页预览{dirty && <span className="ml-2 normal-case tracking-normal text-warn">· 未保存的修改</span>}</div>
          <div className="text-2xs text-brand-sage">按 1440 宽桌面浏览器缩放显示</div>
        </div>
        <div ref={box} className="relative w-full overflow-hidden rounded-lg border border-line-strong shadow-panel" style={{ height: H * scale }}>
          <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ width: W, height: H, transform: `scale(${scale})` }}>
            <VdrLoginView brand={{ imageUrl, title: title.trim() || defaultTitle, subtitle }} logo={<Logo variant="white" height={34} />} compact>
              <div className="space-y-4">
                <div><div className="mb-1.5 text-xs font-medium text-[#2E5D57]">邮箱</div><div className={`${vdrInput} text-[#A8998A]`}>name@company.com</div></div>
                <div><div className="mb-1.5 text-xs font-medium text-[#2E5D57]">密码</div><div className={`${vdrInput} h-[42px]`} /></div>
                <div className="rounded-lg bg-[#2E5D57] py-3 text-center text-sm font-medium text-[#F7EFE5]">进入数据室 →</div>
              </div>
            </VdrLoginView>
          </div>
        </div>
      </div>
    </div>
  );
}
