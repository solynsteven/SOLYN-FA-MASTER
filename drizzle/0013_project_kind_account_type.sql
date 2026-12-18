ALTER TABLE "projects" ADD COLUMN "kind" text DEFAULT 'fa' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "account_type" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
-- 已有用户：非全局管理员、在任何项目都不是项目管理员，且至少有一个外部权限组（买方 / 顾问 / 自定义 / 外部分享）成员身份 → 外部普通用户
UPDATE "users" u SET "account_type" = 'external'
WHERE u."global_role" <> 'super_admin'
  AND NOT EXISTS (SELECT 1 FROM "project_members" pm WHERE pm."user_id" = u."id" AND pm."role" = 'project_admin')
  AND EXISTS (
    SELECT 1 FROM "project_members" pm
    LEFT JOIN "vdr_groups" g ON g."project_id" = pm."project_id" AND g."code" = pm."vdr_group"
    WHERE pm."user_id" = u."id" AND (pm."vdr_group" = 'SHARE' OR g."kind" IN ('buyer','advisor','custom'))
  );
