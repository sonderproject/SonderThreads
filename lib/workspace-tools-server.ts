import { queryOne } from "@/lib/db/client";
import { parseToolPrefs, type ToolPrefs, type ToolUse } from "@/lib/workspace-tools";

/** Which Workspace tools this organization already uses, plus this person's own menu choices; one query. */
export async function workspaceTools(userId: string, orgId: string): Promise<{ prefs: ToolPrefs; use: ToolUse }> {
  const row = await queryOne<{ prefs: unknown; forms: boolean; automations: boolean; messages: boolean; referrals: boolean }>(
    `select (select workspace_tools from user_settings where user_id = $1) as prefs,
            exists (select 1 from forms where org_id = $2) as forms,
            exists (select 1 from workflows where org_id = $2) as automations,
            (select count(*) from memberships where org_id = $2 and active) > 1 as messages,
            (exists (select 1 from customer_referrals where org_id = $2)
             or exists (select 1 from referral_advocates where org_id = $2)
             or exists (select 1 from referrals where org_id = $2)) as referrals`,
    [userId, orgId],
  );
  return {
    prefs: parseToolPrefs(row?.prefs),
    use: { forms: Boolean(row?.forms), automations: Boolean(row?.automations), messages: Boolean(row?.messages), referrals: Boolean(row?.referrals) },
  };
}
