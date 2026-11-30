"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { query } from "@/lib/db/client";
import { requireUserId } from "@/lib/current-user";
import { TOOL_KEYS, type ToolKey } from "@/lib/workspace-tools";

/** /tools: show or hide one tool in this person's Workspace menu. Only the menu link changes. */
export async function setToolShown(formData: FormData): Promise<void> {
  const userId = await requireUserId();
  const key = String(formData.get("tool") ?? "") as ToolKey;
  if (!TOOL_KEYS.includes(key)) redirect("/tools");
  const shown = formData.get("shown") === "1";
  await query(
    `insert into user_settings (user_id, workspace_tools) values ($1, jsonb_build_object($2::text, $3::boolean))
     on conflict (user_id) do update
       set workspace_tools = coalesce(user_settings.workspace_tools, '{}'::jsonb) || jsonb_build_object($2::text, $3::boolean),
           updated_at = now()`,
    [userId, key, shown],
  );
  revalidatePath("/", "layout");
  redirect(`/tools?saved=${key}#${key}`);
}
