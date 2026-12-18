"use client";

import { useActionState } from "react";
import { ArrowRight } from "lucide-react";
import { loginAction } from "../actions";
import { vdrInput } from "@/components/vdr-site/VdrLoginView";

export function VdrLoginForm({ next, room, disabled }: { next: string; room: string | null; disabled?: boolean }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="shell" value="vdr" />
      <input type="hidden" name="room" value={room ?? ""} />
      <div>
        <label className="mb-1.5 block text-xs font-medium tracking-wide text-[#2E5D57]">邮箱</label>
        <input name="email" type="email" autoComplete="email" required className={vdrInput} placeholder="name@company.com" disabled={disabled} />
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-medium tracking-wide text-[#2E5D57]">密码</label>
        <input name="password" type="password" autoComplete="current-password" required className={vdrInput} disabled={disabled} />
      </div>
      {state?.error && <div className="rounded-lg bg-[#C96C55]/12 px-3 py-2 text-xs text-[#9A4733]">{state.error}</div>}
      <button
        disabled={pending || disabled}
        className="group flex w-full items-center justify-center gap-2 rounded-lg bg-[#2E5D57] py-3 text-sm font-medium tracking-wide text-[#F7EFE5] transition hover:bg-[#244B45] disabled:opacity-60"
      >
        {pending ? "登录中…" : "进入数据室"}
        {!pending && <ArrowRight size={15} className="transition group-hover:translate-x-0.5" />}
      </button>
      <p className="pt-1 text-center text-[11px] text-[#7A6E60]">首次访问请使用邀请邮件中的链接设置账号 · 忘记密码请联系项目管理员</p>
    </form>
  );
}
