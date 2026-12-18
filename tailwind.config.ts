import type { Config } from "tailwindcss";

/**
 * 色板严格取自《Solyn Advisory 品牌手册 v1.0》第 03 章。
 * 深色界面所需的更深底色（ink 系列）由 Deep Pine #16362A 按同一色相加深得到，不引入新色相。
 */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // 颜色取自 CSS 变量（globals.css）：FA 主站与 VDR 站（data-theme="vdr"，Canopy 配色）共用同一套组件
      colors: {
        brand: {
          green: v("brand-green"), // FA：Solyn Green 主色 / VDR：赤陶强调色
          pine: v("brand-pine"), // FA：Deep Pine / VDR：深翡翠 #2E5D57
          mid: v("brand-mid"),
          sage: v("brand-sage"), // 副标题、注释
          mist: v("brand-mist"), // 正文
          paper: v("brand-paper"), // 标题、高亮文字
        },
        ink: {
          950: v("ink-950"), // 应用底色
          900: v("ink-900"), // 侧栏 / 卡片
          850: v("ink-850"),
          800: v("ink-800"),
          700: v("ink-700"), // 悬停 / 抬升
          600: v("ink-600"),
        },
        line: {
          DEFAULT: "rgb(var(--line) / 0.10)",
          strong: "rgb(var(--line) / 0.18)",
        },
        danger: v("danger"),
        warn: v("warn"),
        // VDR 站点品牌色（登录页等固定使用）
        canopy: { emerald: "#2E5D57", terracotta: "#C96C55", sand: "#E5D3BE" },
      },
      fontFamily: {
        sans: ["Jost", "'Noto Sans SC'", "'Source Han Sans SC'", "'PingFang SC'", "'Microsoft YaHei'", "sans-serif"],
        num: ["Jost", "ui-sans-serif", "sans-serif"],
        display: ["'Cormorant Garamond'", "Georgia", "serif"],
      },
      fontSize: {
        "2xs": ["11px", "16px"],
      },
      boxShadow: {
        panel: "0 1px 0 rgba(215,224,218,0.04) inset, 0 12px 32px -12px rgba(0,0,0,0.5)",
      },
    },
  },
  plugins: [],
};
export default config;
