import { normalizeKey } from "@/lib/template";

export interface CsvRow {
  [key: string]: string;
}

/** CSV parser that handles quoted fields, commas/newlines inside quotes, and ; or tab separators. */
export function parseCsv(text: string): { headers: string[]; rows: CsvRow[] } {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const firstLine = src.split("\n", 1)[0] ?? "";
  const sep = [",", ";", "\t"].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length,
  )[0];

  const records: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === sep) {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      records.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur.length || row.length) {
    row.push(cur);
    records.push(row);
  }
  const nonEmpty = records.filter((r) => r.some((c) => c.trim().length));
  if (!nonEmpty.length) return { headers: [], rows: [] };
  const headers = nonEmpty[0].map((h) => normalizeKey(h) || "column");
  const rows = nonEmpty.slice(1).map((cells) => {
    const r: CsvRow = {};
    headers.forEach((h, idx) => (r[h] = (cells[idx] ?? "").trim()));
    return r;
  });
  return { headers, rows };
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;
const EMAIL_KEYS = [
  "email",
  "email_address",
  "e_mail",
  "mail",
  "work_email",
  "contact_email",
];
const NAME_KEYS = [
  "name",
  "full_name",
  "contact_name",
  "recruiter_name",
  "first_name",
];
const COMPANY_KEYS = [
  "company",
  "company_name",
  "organization",
  "organisation",
  "account",
  "business",
];
const TITLE_KEYS = ["title", "job_title", "position", "role", "designation"];
const ROLE_PREFIXES = [
  "info",
  "admin",
  "support",
  "sales",
  "contact",
  "hello",
  "noreply",
  "no-reply",
  "office",
  "billing",
  "help",
  "team",
];

export interface Contact {
  email: string;
  name: string;
  company: string;
  title: string;
  fields: Record<string, string>;
}

export interface ImportResult {
  valid: Contact[];
  invalid: { row: number; value: string; reason: string }[];
  duplicates: number;
  roleBased: number;
  columns: string[];
}

function pick(row: CsvRow, keys: string[]) {
  for (const k of keys) if (row[k]) return row[k];
  return "";
}

export function contactsFromRows(
  headers: string[],
  rows: CsvRow[],
): ImportResult {
  const emailKey =
    EMAIL_KEYS.find((k) => headers.includes(k)) ??
    headers.find((h) => h.includes("email"));
  const seen = new Set<string>();
  const valid: Contact[] = [];
  const invalid: ImportResult["invalid"] = [];
  let duplicates = 0;
  let roleBased = 0;
  rows.forEach((r, i) => {
    const raw =
      (emailKey
        ? r[emailKey]
        : Object.values(r).find((v) => v.includes("@"))) ?? "";
    const email = raw
      .trim()
      .toLowerCase()
      .replace(/^mailto:/, "");
    if (!email)
      return invalid.push({ row: i + 2, value: "", reason: "Missing email" });
    if (!EMAIL_RE.test(email))
      return invalid.push({
        row: i + 2,
        value: raw,
        reason: "Not a valid email",
      });
    if (seen.has(email)) return void duplicates++;
    seen.add(email);
    if (ROLE_PREFIXES.includes(email.split("@")[0])) roleBased++;
    const first = r.first_name ?? "";
    const last = r.last_name ?? "";
    const name =
      pick(
        r,
        NAME_KEYS.filter((k) => k !== "first_name"),
      ) || [first, last].filter(Boolean).join(" ");
    valid.push({
      email,
      name,
      company: pick(r, COMPANY_KEYS),
      title: pick(r, TITLE_KEYS),
      fields: r,
    });
  });
  return { valid, invalid, duplicates, roleBased, columns: headers };
}

/** Pasted list: one email per line, or "Name <email>", or comma separated. */
export function contactsFromText(text: string): ImportResult {
  const parts = text
    .split(/[\n,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const rows: CsvRow[] = parts.map((p) => {
    const m = p.match(/^(.*?)\s*<([^>]+)>$/);
    return m
      ? { name: m[1].replace(/"/g, "").trim(), email: m[2] }
      : { name: "", email: p };
  });
  return contactsFromRows(["email", "name"], rows);
}

export function isRoleBased(email: string) {
  return ROLE_PREFIXES.includes(email.split("@")[0]);
}

export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => esc(r[h])).join(",")),
  ].join("\n");
}

export function downloadFile(
  filename: string,
  content: string,
  type = "text/csv",
) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
