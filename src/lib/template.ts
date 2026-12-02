// Template rendering shared by the browser (previews) and the server (sending).
//
// Supported syntax:
//   {{first_name}}            -> value from the contact's CSV column
//   {{first_name|there}}      -> fallback when the value is empty
//   {Hi|Hello|Hey}            -> spintax: one option picked per contact, so
//                                every email is slightly different (helps deliverability)

export type ContactLike = {
  email: string;
  recruiter_name?: string | null; // legacy column, holds the contact's name
  company_name?: string | null;
  job_title?: string | null;
  custom_fields?: unknown;
};

export function normalizeKey(key: string) {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function hashString(input: string) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededRandom(seed: number) {
  let t = seed || 1;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildVars(contact: ContactLike): Record<string, string> {
  const vars: Record<string, string> = {};
  const custom =
    contact.custom_fields && typeof contact.custom_fields === "object"
      ? (contact.custom_fields as Record<string, unknown>)
      : {};
  for (const [k, v] of Object.entries(custom)) {
    if (v !== null && v !== undefined) vars[normalizeKey(k)] = String(v).trim();
  }

  const name = (
    contact.recruiter_name ||
    vars.name ||
    vars.full_name ||
    ""
  ).trim();
  const [first, ...rest] = name.split(/\s+/).filter(Boolean);
  const company = (
    contact.company_name ||
    vars.company ||
    vars.company_name ||
    ""
  ).trim();
  const title = (
    contact.job_title ||
    vars.title ||
    vars.job_title ||
    ""
  ).trim();

  vars.email = contact.email;
  if (name && !vars.name) vars.name = name;
  if (first && !vars.first_name) vars.first_name = first;
  if (rest.length && !vars.last_name) vars.last_name = rest.join(" ");
  if (company) {
    vars.company ||= company;
    vars.company_name ||= company;
  }
  if (title) {
    vars.title ||= title;
    vars.job_title ||= title;
  }
  // Legacy variable name from the original template set
  if (name && !vars.recruiter_name) vars.recruiter_name = name;
  return vars;
}

export function renderTemplate(
  template: string,
  vars: Record<string, string>,
  seedKey?: string,
) {
  const withVars = template.replace(
    /\{\{\s*([^}|]+?)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g,
    (_, key: string, fallback?: string) => {
      const v = vars[normalizeKey(key)];
      return v && v.length ? v : (fallback ?? "");
    },
  );
  return applySpintax(withVars, seedKey ?? vars.email ?? "");
}

export function applySpintax(text: string, seedKey: string) {
  const rand = seededRandom(hashString(seedKey));
  let out = text;
  // Resolve innermost groups first; a group needs at least one "|" so plain {braces} survive.
  const re = /\{([^{}]*\|[^{}]*)\}/;
  let guard = 0;
  while (re.test(out) && guard++ < 200) {
    out = out.replace(re, (_, inner: string) => {
      const options = inner.split("|");
      return options[Math.floor(rand() * options.length)];
    });
  }
  return out;
}

/** Variables used in a template, e.g. ["first_name", "company"]. */
export function extractVariables(...templates: string[]) {
  const set = new Set<string>();
  for (const t of templates) {
    for (const m of t.matchAll(/\{\{\s*([^}|]+?)\s*(?:\|[^}]*)?\}\}/g))
      set.add(normalizeKey(m[1]));
  }
  return [...set];
}

/** Variables used without a fallback, which would render as empty text when the CSV value is missing. */
export function variablesWithoutFallback(...templates: string[]) {
  const set = new Set<string>();
  for (const t of templates) {
    for (const m of t.matchAll(/\{\{\s*([^}|]+?)\s*\}\}/g))
      set.add(normalizeKey(m[1]));
  }
  return [...set];
}

export const BUILT_IN_VARIABLES = [
  "first_name",
  "last_name",
  "name",
  "company",
  "title",
  "email",
];
