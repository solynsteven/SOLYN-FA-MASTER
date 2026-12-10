ALTER TABLE "project_members" ADD COLUMN "nda_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vdr_invitations" ADD COLUMN "require_nda" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- 按原规则（项目开启 NDA 或权限组强制 NDA）换算每位成员与待接受邀请的 NDA 要求
UPDATE "project_members" pm SET "nda_required" = true
WHERE EXISTS (SELECT 1 FROM "vdr_settings" s WHERE s."project_id" = pm."project_id" AND s."nda_required" = true)
   OR EXISTS (SELECT 1 FROM "vdr_groups" g WHERE g."project_id" = pm."project_id" AND g."code" = pm."vdr_group" AND (g."policy"->>'requireNda') = 'true');
--> statement-breakpoint
UPDATE "vdr_invitations" i SET "require_nda" = (
  EXISTS (SELECT 1 FROM "vdr_settings" s WHERE s."project_id" = i."project_id" AND s."nda_required" = true)
  OR EXISTS (SELECT 1 FROM "vdr_groups" g WHERE g."project_id" = i."project_id" AND g."code" = i."group_code" AND (g."policy"->>'requireNda') = 'true')
);
