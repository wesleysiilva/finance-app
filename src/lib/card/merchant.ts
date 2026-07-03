// Merchant-matching helpers shared by the import wizard (client) and the
// category-learning server actions. Brand-agnostic: no store names are
// hard-coded, so unseen merchants group automatically.

export function normDesc(d: string): string {
  return d
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// Generic Portuguese words / company forms that don't identify a merchant.
// Short tokens (<4 chars: gateway prefixes MP/PG/DL/IFD, "br", "sao"…) are
// dropped by length, so they don't need listing here.
const STOP_TOKENS = new Set([
  "loja", "lojas", "comercio", "comercial", "ltda", "eireli", "servicos",
  "servico", "pagamento", "mercado", "super", "casa",
]);
const MIN_TOKEN_LEN = 4;

export function brandTokens(desc: string): string[] {
  return desc
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((t) => t.replace(/[0-9]+/g, ""))
    .filter((t) => t.length >= MIN_TOKEN_LEN && !STOP_TOKENS.has(t));
}

// Same merchant if any significant token of one equals or is a prefix of a
// token of the other. Catches RENNER ↔ LOJAS RENNER, AMAZON ↔ AMAZONMKTPLC,
// MERCADOLIVRE*MERCADOL ↔ MERCADOLIVRE*5PRODUTOS, UBER ↔ DL*UBERRIDES.
export function sameMerchant(a: string, b: string): boolean {
  const ta = brandTokens(a);
  const tb = brandTokens(b);
  for (const x of ta) {
    for (const y of tb) {
      const short = x.length <= y.length ? x : y;
      const long = x.length <= y.length ? y : x;
      if (long.startsWith(short)) return true;
    }
  }
  return false;
}
