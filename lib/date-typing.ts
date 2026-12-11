/** Typed dates (MM/DD/YYYY): auto-slashes while typing, parse to/from ISO "YYYY-MM-DD". */

/** Keep digits only and add slashes as the person types: "0412" → "04/12", "04121990" → "04/12/1990". */
export function formatTypedDate(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "YYYY-MM-DD" → "MM/DD/YYYY" ("" when not a date). */
export function isoToTyped(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
}

/**
 * Typed text → ISO date. "" for empty text, null when it isn't a real date
 * (incomplete, impossible like 02/31, year before 1900, or in the future when `allowFuture` is false).
 */
export function typedToIso(text: string, allowFuture = false): string | null {
  const t = text.trim();
  if (!t) return "";
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(t);
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  if (!allowFuture && iso > new Date().toISOString().slice(0, 10)) return null;
  return iso;
}
