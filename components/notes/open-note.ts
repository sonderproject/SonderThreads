/** sessionStorage key for text carried from a quick-note box to /notes/new. */
export const NOTE_DRAFT_KEY = "st_note_draft";

/** Opens a new note on its own page, carrying over anything already typed. */
export function openFullScreenNote(router: { push: (href: string) => void }, text: string, personId?: string | null) {
  try {
    if (text.trim()) sessionStorage.setItem(NOTE_DRAFT_KEY, text);
  } catch {}
  router.push(personId ? `/notes/new?person=${personId}` : "/notes/new");
}
