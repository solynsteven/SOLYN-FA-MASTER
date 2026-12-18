import type { Metadata } from "next";
import "./globals.css";
import { isVdrSite, resolveTheme } from "@/lib/site";

export async function generateMetadata(): Promise<Metadata> {
  const vdr = await isVdrSite();
  const name = vdr ? "SOLYN VDR" : "SOLYN FA MASTER";
  return {
    title: { default: name, template: `%s · ${name}` },
    description: vdr ? "Solyn Advisory 虚拟数据室" : "Solyn Advisory 投融资并购 FA 工作平台",
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = await resolveTheme();
  return (
    <html lang="zh-CN" data-theme={theme === "vdr" ? "vdr" : undefined}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* 品牌字体：英文 Jost，中文思源黑体（Noto Sans SC） */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@1,500;1,600&family=Jost:wght@400;500;600&family=Noto+Sans+SC:wght@400;500;700&display=swap"
        />
      </head>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
