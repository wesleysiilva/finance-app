// Pure parser for the Santander Unique Mastercard PDF bill.
// Input: normalized text tokens per page (from pdf.js). No DOM / framework deps
// so it can be unit-tested in Node against the real PDF.
//
// Layout notes (see scripts/extract_items.mjs):
//  - Two columns per page (split at width/2). Reading order that keeps
//    cardholder/section context correct: all LEFT-column lines top→bottom,
//    then all RIGHT-column lines top→bottom, per page, carrying state and
//    resetting only when a cardholder/section header is seen.
//  - The purchase date is glued to the description token ("13/05 AMAZON BR").
//    A standalone "NN/NN" token is the installment parcela (never the date).
//  - Amounts are Brazilian ("1.234,56", may be negative in the payments block).

export interface PdfToken {
  str: string;
  x: number;
  y: number;
}
export interface FaturaPage {
  width: number;
  tokens: PdfToken[];
}

export type ParsedType =
  | "one_off"
  | "installment"
  | "subscription"
  | "payment"
  | "credit";

export interface ParsedTransaction {
  cardholder: string; // label as printed (may include name)
  cardholderLast4: string | null;
  section: "payments" | "installments" | "expenses";
  date: string | null; // "DD/MM" as printed
  description: string;
  installmentCurrent: number | null;
  installmentTotal: number | null;
  amount: number; // BRL, negative for payments/credits
  type: ParsedType;
}

export interface ParsedBill {
  transactions: ParsedTransaction[];
  statementTotal: number | null; // "Saldo Desta Fatura"
  // Detected statement period start ("Esta Fatura DD/MM/YY a ..."), used to
  // default the import target month so it doesn't fall on the current month.
  statementMonth: number | null;
  statementYear: number | null;
}

const MONEY = /^-?\d{1,3}(\.\d{3})*,\d{2}$/;
const PARCELA = /^(\d{1,2})\/(\d{1,2})$/;
const DATE_PREFIX = /^(\d{2}\/\d{2})\b\s*(.*)$/;

const SUBSCRIPTION_HINTS = [
  "netflix", "spotify", "youtube", "google one", "google storage",
  "googleyoutube", "youtubepremium", "amazon prime", "prime br", "hbo",
  "helphbomax", "max", "melimais", "meli mais", "disney", "paramount",
  "globoplay", "deezer", "icloud", "apple.com", "google *google",
];

function parseAmount(s: string): number {
  const neg = s.trim().startsWith("-");
  const n = Number(s.replace(/[.\-\s]/g, "").replace(",", "."));
  return neg ? -Math.abs(n) : n;
}

function normalize(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Group a column's tokens into visual lines (by y), each sorted left→right;
// lines returned top→bottom.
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

function detectCardholder(text: string): { label: string; last4: string } | null {
  // "NAME - 5228 XXXX XXXX 0714" (optional leading @)
  const m = text.match(/^@?\s*(.+?)\s*-\s*(\d{4})\s+[X\dx]{4}\s+[X\dx]{4}\s+(\d{4})\s*$/);
  if (!m) return null;
  return { label: m[1].trim(), last4: m[3] };
}

function detectSection(text: string): ParsedTransaction["section"] | null {
  const n = normalize(text);
  if (n.startsWith("pagamento e demais")) return "payments";
  if (n.startsWith("parcelamentos")) return "installments";
  if (n.startsWith("despesas")) return "expenses";
  return null;
}

function isColumnHeader(text: string): boolean {
  const n = normalize(text);
  return n.includes("compra") && n.includes("descric") && n.includes("parcela");
}

function classify(
  section: ParsedTransaction["section"],
  hasParcela: boolean,
  description: string,
  amount: number,
): ParsedType {
  if (section === "payments" || amount < 0) {
    return /pagamento/i.test(description) ? "payment" : "credit";
  }
  if (hasParcela) return "installment";
  const n = normalize(description);
  if (SUBSCRIPTION_HINTS.some((h) => n.includes(h))) return "subscription";
  return "one_off";
}

function parseTxLine(
  tokens: PdfToken[],
  section: ParsedTransaction["section"],
): Omit<ParsedTransaction, "cardholder" | "cardholderLast4"> | null {
  let date: string | null = null;
  const descParts: string[] = [];
  let current: number | null = null;
  let total: number | null = null;
  let amount: number | null = null;
  let started = false;

  for (const t of tokens) {
    const s = t.str.trim();
    if (!s) continue;

    if (!started) {
      const d = s.match(DATE_PREFIX);
      if (d) {
        date = d[1];
        if (d[2]) descParts.push(d[2]);
        started = true;
        continue;
      }
      // token before any date on this line → not a transaction start
      continue;
    }

    if (MONEY.test(s)) {
      if (amount === null) amount = parseAmount(s); // first money = R$ (US$ ignored)
      continue;
    }
    const p = s.match(PARCELA);
    if (p) {
      current = Number(p[1]);
      total = Number(p[2]);
      continue;
    }
    if (/^\d{1,2}$/.test(s)) continue; // "Compra" code flag (2/3)
    descParts.push(s);
  }

  if (!started || amount === null) return null;
  const description = descParts.join(" ").replace(/\s+/g, " ").trim();
  if (!description) return null;

  const hasParcela = current !== null && total !== null;
  return {
    section,
    date,
    description,
    installmentCurrent: hasParcela ? current : null,
    installmentTotal: hasParcela ? total : null,
    amount,
    type: classify(section, hasParcela, description, amount),
  };
}

// The statement month is the DUE DATE month. The due date (DD/MM/YYYY) is the
// full date that repeats most on page 1 (header + boleto), unlike one-off dates
// like "best day for purchases". Ties break to the topmost.
function detectDueDate(pages: FaturaPage[]): { month: number; year: number } | null {
  if (pages.length === 0) return null;
  const seen = new Map<string, { count: number; y: number; month: number; year: number }>();
  for (const t of pages[0].tokens) {
    const m = t.str.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) continue;
    const key = t.str.trim();
    const e = seen.get(key);
    if (e) e.count++;
    else seen.set(key, { count: 1, y: t.y, month: Number(m[2]), year: Number(m[3]) });
  }
  let best: { count: number; y: number; month: number; year: number } | null = null;
  for (const v of seen.values()) {
    if (!best || v.count > best.count || (v.count === best.count && v.y > best.y)) best = v;
  }
  return best ? { month: best.month, year: best.year } : null;
}

// The two columns sit at slightly different x across bills (right column can
// start anywhere ~x290–327). A fixed width/2 split misclassifies right-column
// section headers near the middle. Instead, find the widest horizontal gap in
// the central band and split there (fall back to width/2 if no clear gap).
function columnSplit(tokens: PdfToken[], width: number): number {
  const lo = width * 0.3;
  const hi = width * 0.68;
  const xs = tokens
    .map((t) => t.x)
    .filter((x) => x >= lo && x <= hi)
    .sort((a, b) => a - b);
  let bestGap = 0;
  let split = width / 2;
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i] - xs[i - 1];
    if (gap > bestGap) {
      bestGap = gap;
      split = (xs[i] + xs[i - 1]) / 2;
    }
  }
  return bestGap >= width * 0.04 ? split : width / 2;
}

export function parseFatura(pages: FaturaPage[]): ParsedBill {
  const transactions: ParsedTransaction[] = [];
  let statementTotal: number | null = null;
  const due = detectDueDate(pages);
  let statementMonth: number | null = due?.month ?? null;
  let statementYear: number | null = due?.year ?? null;

  let cardholder: string | null = null;
  let last4: string | null = null;
  let section: ParsedTransaction["section"] | null = null;
  let inSummary = false; // reached "Resumo da Fatura": stop adding transactions

  for (const page of pages) {
    const mid = columnSplit(page.tokens, page.width);
    const left = page.tokens.filter((t) => t.x < mid);
    const right = page.tokens.filter((t) => t.x >= mid);
    const orderedLines = [...toLines(left), ...toLines(right)];

    for (const line of orderedLines) {
      const text = line.map((t) => t.str).join(" ").replace(/\s+/g, " ").trim();
      if (!text) continue;

      // "Esta Fatura 12/05/26 a 09/06/26" → statement period start (May 2026).
      if (statementMonth === null) {
        const em = normalize(text).match(/esta fatura.*?(\d{2})\/(\d{2})\/(\d{2})/);
        if (em) {
          statementMonth = Number(em[2]);
          statementYear = 2000 + Number(em[3]);
          continue;
        }
      }

      if (normalize(text).includes("resumo da fatura")) {
        inSummary = true;
        continue;
      }

      // "(=) Saldo Desta Fatura  19.025,30" — capture statement total.
      if (normalize(text).includes("saldo desta fatura")) {
        const m = text.match(/(-?\d{1,3}(?:\.\d{3})*,\d{2})/);
        if (m) statementTotal = parseAmount(m[1]);
        continue;
      }

      if (inSummary) continue;

      const ch = detectCardholder(text);
      if (ch) {
        cardholder = ch.label;
        last4 = ch.last4;
        section = null;
        continue;
      }

      const sec = detectSection(text);
      if (sec) {
        section = sec;
        continue;
      }

      if (isColumnHeader(text)) continue;
      if (/^valor total/i.test(text)) continue;
      if (!cardholder || !section) continue;

      const tx = parseTxLine(line, section);
      if (tx) {
        transactions.push({
          ...tx,
          cardholder,
          cardholderLast4: last4,
        });
      }
    }
  }

  return { transactions, statementTotal, statementMonth, statementYear };
}
