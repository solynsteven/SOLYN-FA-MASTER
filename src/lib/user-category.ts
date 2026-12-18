/** 用户分类：全局管理员 / 项目管理员（Solyn 内部账号，可被设为项目管理员）/ 外部普通用户（只能是项目用户） */
export type UserCategory = "super_admin" | "staff" | "external";

export function userCategory(u: { globalRole: string; accountType?: string | null }): UserCategory {
  if (u.globalRole === "super_admin") return "super_admin";
  return u.accountType === "external" ? "external" : "staff";
}

export const CATEGORY_LABEL: Record<UserCategory, string> = { super_admin: "全局管理员", staff: "项目管理员", external: "外部普通用户" };
