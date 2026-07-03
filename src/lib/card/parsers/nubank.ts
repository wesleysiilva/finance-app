// Nubank credit-card bill adapter.
//
// Layout notes (single column; transactions live on the last page(s)):
//  - A "TRANSAÇÕES" marker begins the statement's transaction list.
//  - Each transaction line: "DD MMM" date (e.g. "23 ABR"), an optional
//    "•••• 5206" card token, the description, then "R$ 1.234,56". Estornos /
//    credits are negative and printed with "−" (U+2212) or "-".
//  - A cardholder header is a name line with a trailing subtotal and NO date;
//    several cardholders/sub-cards may appear, all summed into one card total.
//  - A "Pagamentos e Financiamentos" sub-section holds payments (excluded from
//    spend). "Total a pagar" (on the summary page, one money value on the line)
//    is the statement total.
//  - Installments come as "… Parcela X/Y" in the description; we split X/Y off
//    so the merchant text stays stable across months (dedup/roll-forward rely
//    on a stable description).

import type {
  BillParser,
  NormalizedTransaction,
  ParsedBill,
  PdfPage,
  PdfToken,
  TxType,
} from "./types";

type Section = "expenses" | "payments";

const SUBSCRIPTION_HINTS = [
  "netflix", "spotify", "youtube", "google one", "google storage",
  "googleyoutube", "youtubepremium", "amazon prime", "prime br", "hbo",
  "helphbomax", "max", "melimais", "meli mais", "disney", "paramount",
  "globoplay", "deezer", "icloud", "apple.com", "google *google",
];

// Portuguese 3-letter month abbreviations → month number.
const MONTHS: Record<string, number> = {
  JAN: 1, FEV: 2, MAR: 3, ABR: 4, MAI: 5, JUN: 6,
  JUL: 7, AGO: 8, SET: 9, OUT: 10, NOV: 11, DEZ: 12,
};

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// "R$ 1.234,56" / "−R$ 74,99" / "-R$ 4.102,50" → number (negative preserved).
function parseAmount(s: string): number | null {
  const m = s.match(/(\d{1,3}(?:\.\d{3})*,\d{2})/);
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, "").replace(",", "."));
  const neg = /[-−]\s*R?\$?/.test(s.trim()) && /^[-−]/.test(s.trim());
  return neg ? -n : n;
}

// "23 ABR" → "23/04" (DD/MM, matching the app's stored date format).
function parseDate(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})$/);
  if (!m) return null;
  const mon = MONTHS[normalize(m[2]).toUpperCase()];
  if (!mon) return null;
  return `${m[1].padStart(2, "0")}/${String(mon).padStart(2, "0")}`;
}

// "… Parcela 2/5" (or a trailing "2/5") → split installment off the description.
function extractParcela(desc: string): { current: number; total: number; clean: string } | null {
  let m = desc.match(/(?:-\s*)?parcela\s+(\d{1,2})\s*\/\s*(\d{1,2})\s*$/i);
  if (!m) m = desc.match(/\s(\d{1,2})\s*\/\s*(\d{1,2})\s*$/);
  if (!m) return null;
  const idx = desc.lastIndexOf(m[0]);
  const clean = desc.slice(0, idx).replace(/[-\s]+$/, "").trim();
  return { current: Number(m[1]), total: Number(m[2]), clean: clean || desc };
}

// Group tokens into visual lines (by y), each sorted left→right; top→bottom.
function toLines(tokens: PdfToken[]): PdfToken[][] {
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfToken[][] = [];
  let current: PdfToken[] = [];
  let lineY: number | null = null;
  for (const t of sorted) {
    if (lineY === null || Math.abs(t.y - lineY) <= 3) {
      current.push(t);
      if (lineY === null) lineY = t.y;
    } else {
      lines.push(current.sort((a, b) => a.x - b.x));
      current = [t];
      lineY = t.y;
    }
  }
  if (current.length) lines.push(current.sort((a, b) => a.x - b.x));
  return lines;
}

function classify(
  section: Section,
  description: string,
  amount: number,
  hasParcela: boolean,
): TxType {
  if (section === "payments") return "payment";
  if (amount < 0) return "credit"; // estorno / ajuste a crédito
  if (hasParcela) return "installment";
  const n = normalize(description);
  if (SUBSCRIPTION_HINTS.some((h) => n.includes(h))) return "subscription";
  return "one_off";
}

function parseTxLine(
  tokens: PdfToken[],
  section: Section,
): Omit<NormalizedTransaction, "cardholder"> | null {
  const sorted = [...tokens].sort((a, b) => a.x - b.x);
  const date = parseDate(sorted[0]?.str.trim() ?? "");
  if (!date) return null; // not a transaction (lines here always start with a date)

  let last4: string | null = null;
  let amount: number | null = null;
  const descParts: string[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const s = sorted[i].str.trim();
    if (!s) continue;
    if (/R\$/.test(s)) {
      const a = parseAmount(s);
      if (a !== null && amount === null) amount = a;
      continue;
    }
    const c = s.match(/(?:[•·*∙]\s*){2,}\s*(\d{4})/) || s.match(/^(\d{4})$/);
    if (c) {
      last4 = c[1];
      continue;
    }
    descParts.push(s);
  }
  if (amount === null) return null;
  let description = descParts.join(" ").replace(/\s+/g, " ").trim();
  if (!description) return null;

  const par = extractParcela(description);
  if (par) description = par.clean;

  return {
    cardholderLast4: last4,
    date,
    description,
    installmentCurrent: par ? par.current : null,
    installmentTotal: par ? par.total : null,
    amount,
    type: classify(section, description, amount, !!par),
  };
}

// Due date is "DD MMM YYYY" (e.g. "18 MAI 2026"); the value that repeats most
// across the bill (header + boleto) is the vencimento. Its month = statement.
function detectDueDate(pages: PdfPage[]): { month: number; year: number } | null {
  const seen = new Map<string, { count: number; month: number; year: number }>();
  for (const page of pages) {
    for (const line of toLines(page.tokens)) {
      const text = line.map((t) => t.str).join(" ");
      const re = /(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const mon = MONTHS[normalize(m[2]).toUpperCase()];
        if (!mon) continue;
        const key = `${m[1]}-${mon}-${m[3]}`;
        const e = seen.get(key);
        if (e) e.count++;
        else seen.set(key, { count: 1, month: mon, year: Number(m[3]) });
      }
    }
  }
  let best: { count: number; month: number; year: number } | null = null;
  for (const v of seen.values()) if (!best || v.count > best.count) best = v;
  return best ? { month: best.month, year: best.year } : null;
}

function parse(pages: PdfPage[]): ParsedBill {
  const transactions: NormalizedTransaction[] = [];
  let statementTotal: number | null = null;
  const due = detectDueDate(pages);
  const statementMonth = due?.month ?? null;
  const statementYear = due?.year ?? null;

  let cardholder: string | null = null;
  let cardholderLast4: string | null = null;
  let section: Section = "expenses";
  let started = false; // seen the "TRANSAÇÕES" marker
  let wantHeadline = false; // page-1 "no valor de" → next money is the total

  for (const page of pages) {
    for (const line of toLines(page.tokens)) {
      const text = line.map((t) => t.str).join(" ").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const n = normalize(text);

      // Statement total: the summary "Total a pagar" line carries exactly one
      // money value (the parcelamento boxes carry several, so we skip those).
      if (statementTotal === null && n.startsWith("total a pagar")) {
        const monies = text.match(/\d{1,3}(?:\.\d{3})*,\d{2}/g) ?? [];
        if (monies.length === 1) statementTotal = parseAmount(text);
      }
      // Fallback: page-1 headline "…no valor de\nR$ X".
      if (statementTotal === null && wantHeadline) {
        const a = parseAmount(text);
        if (a !== null && /r\$/.test(n)) {
          statementTotal = a;
          wantHeadline = false;
        }
      }
      if (statementTotal === null && n.includes("no valor de")) wantHeadline = true;

      // Beginning of the transaction list.
      if (n.includes("transacoes")) {
        started = true;
        section = "expenses";
        continue;
      }
      if (!started) continue;

      // Sub-section switch: payments/financing.
      if (n.startsWith("pagamentos e financiamentos")) {
        section = "payments";
        continue;
      }

      const tx = parseTxLine(line, section);
      if (tx) {
        transactions.push({
          ...tx,
          cardholder,
          cardholderLast4: tx.cardholderLast4 ?? cardholderLast4,
        });
        continue;
      }

      // Otherwise: a cardholder header (name + trailing subtotal, no date).
      if (/r\$/.test(n) && !/^\d{1,2}\s+[a-z]{3}\b/.test(n)) {
        cardholder = text.replace(/\s*[-−]?\s*r\$.*$/i, "").trim() || cardholder;
        cardholderLast4 = null;
      }
    }
  }

  return { transactions, statementTotal, statementMonth, statementYear };
}

// Content sniff: Nubank branding, or the distinctive section pair.
function detect(pages: PdfPage[]): boolean {
  const n = normalize(pages.map((p) => p.tokens.map((t) => t.str).join(" ")).join(" "));
  return (
    n.includes("nubank") ||
    n.includes("nu pagamentos") ||
    (n.includes("transacoes") && n.includes("pagamentos e financiamentos"))
  );
}

export const nubankParser: BillParser = {
  bank: "nubank",
  label: "Nubank",
  parse,
  detect,
};
