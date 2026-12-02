import { readSheet } from "read-excel-file/browser";
import { normalizeKey } from "@/lib/template";
import type { CsvRow } from "@/lib/csv";

/**
 * Reads the first sheet of an .xlsx file. The first row is the header row;
 * headers are normalised the same way as CSV headers ("Email body" -> "email_body").
 * Every cell is returned as text, so it works with the same contact import as CSV.
 */
export async function parseExcelFile(
  file: File,
): Promise<{ headers: string[]; rows: CsvRow[] }> {
  const data = await readSheet(file, 1);
  const nonEmpty = data.filter((r) =>
    r.some((c) => c !== null && String(c).trim() !== ""),
  );
  if (nonEmpty.length === 0) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map(
    (h, i) => normalizeKey(h == null ? "" : String(h)) || `column_${i + 1}`,
  );
  const rows = nonEmpty.slice(1).map((cells) => {
    const row: CsvRow = {};
    headers.forEach((h, idx) => {
      const v = cells[idx];
      row[h] = v == null ? "" : String(v).trim();
    });
    return row;
  });
  return { headers, rows };
}
