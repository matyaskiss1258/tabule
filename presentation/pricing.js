/* =========================================================
   Ceník Tabule – jediný zdroj pravdy pro web i server.
   Jednorázová licence: 3 tabule za 49 Kč, každá další 19 Kč.
   Slevy: 10+ −10 %, 25+ −15 %, 50+ −20 %.
   ========================================================= */

export const PRICING = {
  baseBoards: 3,
  basePrice: 49,
  extraBoard: 19,
  maxBoards: 100,
  maxSchoolBoards: 500,
  quoteFrom: 25,
  tiers: [
    { min: 50, rate: 0.20, label: '50+ tabulí' },
    { min: 25, rate: 0.15, label: '25+ tabulí' },
    { min: 10, rate: 0.10, label: '10+ tabulí' }
  ]
};

const clampBoards = (boards) => Math.max(
  PRICING.baseBoards,
  Math.min(PRICING.maxSchoolBoards, Math.floor(Number(boards) || PRICING.baseBoards))
);

/** Vypočítá jednorázovou licenci pro daný počet tabulí. */
export function calcLicense(boards) {
  const count = clampBoards(boards);
  const list = PRICING.basePrice + Math.max(0, count - PRICING.baseBoards) * PRICING.extraBoard;
  const tier = PRICING.tiers.find(t => count >= t.min) || null;
  const rate = tier ? tier.rate : 0;
  const discount = Math.round(list * rate);
  const total = list - discount;
  const perBoard = Math.round((total / count) * 10) / 10;
  const nextTier = [...PRICING.tiers]
    .sort((a, b) => a.min - b.min)
    .find(t => count < t.min) || null;

  return {
    boards: count,
    list,
    discount,
    rate,
    total,
    perBoard,
    tier,
    nextTier,
    quote: count >= PRICING.quoteFrom
  };
}

/** Cena za navýšení licence. Vrací i kredit za už zaplacenou licenci. */
export function calcUpgrade(currentBoards, paidPrice, targetBoards) {
  const current = clampBoards(currentBoards);
  const target = clampBoards(targetBoards);
  if (target <= current) {
    return { current, target, price: calcLicense(current).total, credit: 0, amount: 0 };
  }
  const price = calcLicense(target).total;
  const credit = Math.min(Math.max(0, Number(paidPrice) || 0), price);
  return { current, target, price, credit, amount: Math.max(0, price - credit) };
}

export function formatCzk(value) {
  return new Intl.NumberFormat('cs-CZ').format(Math.round(Number(value) || 0)) + ' Kč';
}
