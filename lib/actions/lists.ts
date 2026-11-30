"use server";

import { assertCanWrite } from "@/lib/billing";
import { revalidatePath } from "next/cache";
import { query, queryOne } from "@/lib/db/client";
import { mineOrOrg } from "@/lib/db/scope";
import { requireUserId } from "@/lib/current-user";
import { logActivity } from "./activity";
import { createPersonRecord, findPersonByName, findOrCreatePersonByName, touchPersonActivity } from "./people";
import {
  addListItemSchema,
  createListSchema,
  updateListItemSchema,
  validate,
  toActionResult,
  type ActionResult,
} from "@/lib/validation";
import type { List, ListItem } from "@/lib/types";
import { fuzzyFilter } from "@/lib/fuzzy";

export async function listLists(): Promise<List[]> {
  const userId = await requireUserId();
  return query<List>(
    `select * from lists where user_id = $1 and deleted_at is null order by updated_at desc`,
    [userId],
  );
}

export async function getListByName(name: string): Promise<List | null> {
  const userId = await requireUserId();
  const trimmed = name.trim();
  if (!trimmed) return null;
  return queryOne<List>(
    `select * from lists where user_id = $1 and deleted_at is null and lower(name) = lower($2)`,
    [userId, trimmed],
  );
}

export async function getListWithItems(id: string): Promise<{ list: List; items: ListItem[] } | null> {
  const userId = await requireUserId();
  const list = await queryOne<List>(
    `select * from lists where user_id = $1 and id = $2 and deleted_at is null`,
    [userId, id],
  );
  if (!list) return null;

  const items = await query<ListItem>(
    // Keep the label when a linked contact is deleted or no longer shared.
    `select li.*, p.id as person_id
       from list_items li
       left join people p on p.id = li.person_id and p.deleted_at is null and ${mineOrOrg("$1", "p.")}
      where li.user_id = $1 and li.list_id = $2
      order by li.position asc`,
    [userId, id],
  );

  return { list, items };
}

export async function createList(params: {
  name: string;
  description?: string | null;
  isGroup?: boolean;
}): Promise<List> {
  const userId = await requireUserId();
  await assertCanWrite();
  params = validate(createListSchema, params);
  const list = await queryOne<List>(
    `insert into lists (user_id, name, description, is_group) values ($1, $2, $3, $4) returning *`,
    [userId, params.name.trim(), params.description ?? null, params.isGroup ?? false],
  );

  if (!list) throw new Error("Failed to create list");

  await logActivity({
    type: "list_created",
    description: `List "${list.name}" created`,
    listId: list.id,
  });

  revalidatePath("/lists");
  revalidatePath("/");
  return list;
}

/** Client-form-safe wrapper: returns a result instead of throwing, since Next.js redacts thrown Server Action errors before they reach the client in production. */
export async function createListSafe(params: Parameters<typeof createList>[0]): Promise<ActionResult<List>> {
  return toActionResult(() => createList(params));
}

export async function findOrCreateListByName(
  name: string,
  isGroup: boolean,
): Promise<{ list: List; created: boolean }> {
  const existing = await getListByName(name);
  if (existing) return { list: existing, created: false };
  const created = await createList({ name, isGroup });
  return { list: created, created: true };
}

export async function renameList(id: string, name: string): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await query(`update lists set name = $1 where user_id = $2 and id = $3 and deleted_at is null`, [
    name.trim(),
    userId,
    id,
  ]);
  revalidatePath(`/lists/${id}`);
  revalidatePath("/lists");
}

export async function updateListDescription(id: string, description: string): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await query(
    `update lists set description = $1 where user_id = $2 and id = $3 and deleted_at is null`,
    [description, userId, id],
  );
  revalidatePath(`/lists/${id}`);
}

/** Soft-deletes a list — the row (and its items) stay in the database (recoverable) but disappear from every view. */
export async function deleteList(id: string): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await query(
    `update lists set deleted_at = now() where user_id = $1 and id = $2 and deleted_at is null`,
    [userId, id],
  );
  revalidatePath("/lists");
  revalidatePath("/");
}

/** Undoes deleteList(). Fails quietly if another list has since taken the same name. */
export async function restoreList(id: string): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await query(
    `update lists set deleted_at = null
     where user_id = $1 and id = $2 and deleted_at is not null
       and not exists (
         select 1 from lists other
         where other.user_id = $1 and other.deleted_at is null
           and lower(other.name) = lower(lists.name)
       )`,
    [userId, id],
  );
  revalidatePath("/lists");
  revalidatePath(`/lists/${id}`);
  revalidatePath("/");
}

export async function duplicateList(id: string): Promise<List> {
  const userId = await requireUserId();
  await assertCanWrite();
  const existing = await getListWithItems(id);
  if (!existing) throw new Error("List not found");

  const copy = await createList({
    name: `${existing.list.name} (copy)`,
    description: existing.list.description,
    isGroup: existing.list.is_group,
  });

  for (const [index, item] of existing.items.entries()) {
    await query(
      `insert into list_items (user_id, list_id, person_id, label, checked, position)
       values ($1, $2, $3, $4, false, $5)`,
      [userId, copy.id, item.person_id, item.label, index],
    );
  }

  revalidatePath("/lists");
  return copy;
}

export async function addListItem(params: {
  listId: string;
  label: string;
  personId?: string | null;
}): Promise<ListItem> {
  const userId = await requireUserId();
  await assertCanWrite();
  params = validate(addListItemSchema, params);
  const item = await queryOne<ListItem>(
    `insert into list_items (user_id, list_id, person_id, label, position)
     select $1, l.id, $3, $4,
            coalesce((select max(position) from list_items where user_id = $1 and list_id = l.id), -1) + 1
       from lists l
      where l.id = $2 and l.user_id = $1 and l.deleted_at is null
        and ($3::uuid is null or exists (
          select 1 from people p where p.id = $3 and p.deleted_at is null and ${mineOrOrg("$1", "p.")}
        ))
     returning *`,
    [userId, params.listId, params.personId ?? null, params.label.trim()],
  );

  if (!item) throw new Error("Failed to add list item");

  revalidatePath(`/lists/${params.listId}`);
  return item;
}

/** Adds a single free-text item, auto-linking it if the label matches an existing person. */
export async function addListItemSmart(listId: string, label: string): Promise<ListItem> {
  const match = await findPersonByName(label);
  return addListItem({ listId, label: match?.display_name ?? label, personId: match?.id ?? null });
}

/** Client-form-safe wrapper: returns a result instead of throwing, since Next.js redacts thrown Server Action errors before they reach the client in production. */
export async function addListItemSmartSafe(listId: string, label: string): Promise<ActionResult<ListItem>> {
  return toActionResult(() => addListItemSmart(listId, label));
}

/**
 * Puts an existing person on a list (linked item labeled with their name).
 * Refuses a person who's already on it, so a roster never has duplicates.
 */
export async function addPersonToList(listId: string, personId: string): Promise<ListItem> {
  const userId = await requireUserId();
  await assertCanWrite();
  const [list, person] = await Promise.all([
    queryOne<List>(`select * from lists where user_id = $1 and id = $2 and deleted_at is null`, [userId, listId]),
    queryOne<{ id: string; display_name: string }>(
      `select id, display_name from people where user_id = $1 and id = $2 and deleted_at is null`,
      [userId, personId],
    ),
  ]);
  if (!list) throw new Error("List not found");
  if (!person) throw new Error("Person not found");
  const existing = await queryOne(
    `select 1 from list_items where user_id = $1 and list_id = $2 and person_id = $3`,
    [userId, listId, personId],
  );
  if (existing) throw new Error(`${person.display_name} is already on ${list.name}`);

  const item = await addListItem({ listId, label: person.display_name, personId: person.id });
  await touchPersonActivity(person.id);
  await logActivity({ type: "added_to_list", description: `Added to ${list.name}`, personId: person.id, listId });
  revalidatePath(`/people/${person.id}`);
  revalidatePath("/lists");
  return item;
}

export async function addPersonToListSafe(listId: string, personId: string): Promise<ActionResult<ListItem>> {
  return toActionResult(() => addPersonToList(listId, personId));
}

/** Creates a new person from a typed name and puts them on the list (the picker only offers this for new names). */
export async function addNewPersonToListSafe(listId: string, fullName: string): Promise<ActionResult<ListItem>> {
  return toActionResult(async () => {
    const person = await createPersonRecord({ fullName });
    return addPersonToList(listId, person.id);
  });
}

/** From a profile: create a new group list with this name and put the person on it. */
export async function createGroupWithPersonSafe(name: string, personId: string): Promise<ActionResult<List>> {
  return toActionResult(async () => {
    const list = await createList({ name, isGroup: true });
    await addPersonToList(list.id, personId);
    return list;
  });
}

/**
 * Adds a set of names to a list. For group lists, unmatched names become new
 * person records (a group is a roster of people); for plain lists, items
 * link to an existing person when the name matches but otherwise stay
 * free-text.
 */
export async function addNamesToList(
  listId: string,
  isGroup: boolean,
  names: string[],
): Promise<{ createdPeople: string[]; linkedPeople: string[] }> {
  const userId = await requireUserId();
  await assertCanWrite();
  const createdPeople: string[] = [];
  const linkedPeople: string[] = [];
  const list = await queryOne<List>(
    `select * from lists where user_id = $1 and id = $2 and deleted_at is null`,
    [userId, listId],
  );

  for (const name of names) {
    if (!name.trim()) continue;

    if (isGroup) {
      const { person, created } = await findOrCreatePersonByName(name);
      await addListItem({ listId, label: person.display_name, personId: person.id });
      await touchPersonActivity(person.id);
      await logActivity({
        type: "added_to_list",
        description: `Added to ${list?.name ?? "list"}`,
        personId: person.id,
        listId,
      });
      if (created) createdPeople.push(person.display_name);
      else linkedPeople.push(person.display_name);
    } else {
      const match = await findPersonByName(name);
      await addListItem({ listId, label: match?.display_name ?? name.trim(), personId: match?.id ?? null });

      if (match) {
        linkedPeople.push(match.display_name);
        await logActivity({
          type: "added_to_list",
          description: `Added to ${list?.name ?? "list"}`,
          personId: match.id,
          listId,
        });
      }
    }
  }

  revalidatePath(`/lists/${listId}`);
  revalidatePath("/people");
  return { createdPeople, linkedPeople };
}

export async function updateListItem(id: string, label: string): Promise<ListItem> {
  const userId = await requireUserId();
  await assertCanWrite();
  const params = validate(updateListItemSchema, { label });
  const item = await queryOne<ListItem>(
    `update list_items set label = $1 where user_id = $2 and id = $3 returning *`,
    [params.label, userId, id],
  );

  if (!item) throw new Error("Item not found");

  revalidatePath(`/lists/${item.list_id}`);
  return item;
}

/** Client-form-safe wrapper: returns a result instead of throwing, since Next.js redacts thrown Server Action errors before they reach the client in production. */
export async function updateListItemSafe(id: string, label: string): Promise<ActionResult<ListItem>> {
  return toActionResult(() => updateListItem(id, label));
}

/** Sets (or clears, with an empty string) the short note on one list entry. */
export async function updateListItemNoteSafe(id: string, note: string): Promise<ActionResult<ListItem>> {
  return toActionResult(async () => {
    const userId = await requireUserId();
  await assertCanWrite();
    const text = note.trim().slice(0, 500) || null;
    const item = await queryOne<ListItem>(
      `update list_items set note = $1, updated_at = now() where user_id = $2 and id = $3 returning *`,
      [text, userId, id],
    );
    if (!item) throw new Error("Item not found");
    revalidatePath(`/lists/${item.list_id}`);
    return item;
  });
}

export async function toggleListItem(id: string, checked: boolean): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  const item = await queryOne<{ list_id: string }>(
    `update list_items set checked = $1 where user_id = $2 and id = $3 returning list_id`,
    [checked, userId, id],
  );
  if (item) revalidatePath(`/lists/${item.list_id}`);
}

export async function removeListItem(id: string): Promise<ListItem | null> {
  const userId = await requireUserId();
  await assertCanWrite();
  const item = await queryOne<ListItem>(
    `delete from list_items where user_id = $1 and id = $2 returning *`,
    [userId, id],
  );
  if (item) revalidatePath(`/lists/${item.list_id}`);
  return item;
}

/** Undoes removeListItem() by putting the same row (same id and position) back. */
export async function restoreListItem(item: ListItem): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await query(
    `insert into list_items (id, user_id, list_id, person_id, label, checked, position, created_at, note)
     select $1, $2, l.id, p.id, $5, $6, $7, $8, $9
       from lists l
       left join people p on p.id = $4 and p.deleted_at is null and ${mineOrOrg("$2", "p.")}
      where l.id = $3 and l.user_id = $2 and l.deleted_at is null
     on conflict (id) do nothing`,
    [item.id, userId, item.list_id, item.person_id, item.label, item.checked, item.position, item.created_at, item.note ?? null],
  );
  revalidatePath(`/lists/${item.list_id}`);
}

export async function reorderListItems(listId: string, orderedIds: string[]): Promise<void> {
  const userId = await requireUserId();
  await assertCanWrite();
  await Promise.all(
    orderedIds.map((id, index) =>
      query(`update list_items set position = $1 where user_id = $2 and id = $3`, [
        index,
        userId,
        id,
      ]),
    ),
  );
  revalidatePath(`/lists/${listId}`);
}

export async function getListItemCounts(): Promise<Record<string, number>> {
  const userId = await requireUserId();
  const rows = await query<{ list_id: string; count: string }>(
    `select li.list_id, count(*)::text as count
     from list_items li
     join lists l on l.id = li.list_id
     where li.user_id = $1 and l.deleted_at is null
     group by li.list_id`,
    [userId],
  );

  const counts: Record<string, number> = {};
  for (const row of rows) counts[row.list_id] = parseInt(row.count, 10);
  return counts;
}

export async function listListsForPerson(personId: string): Promise<List[]> {
  const userId = await requireUserId();
  return query<List>(
    `select distinct l.* from lists l
     join list_items li on li.list_id = l.id
     where l.user_id = $1 and l.deleted_at is null and li.person_id = $2`,
    [userId, personId],
  );
}

export async function searchLists(searchQuery: string): Promise<List[]> {
  const lists = await listLists();
  return fuzzyFilter(lists, searchQuery, (l) => [{ text: l.name, weight: 1 }, { text: l.description, weight: 0.8 }], 20);
}
