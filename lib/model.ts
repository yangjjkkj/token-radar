// Meridian Radar's model: what would a pre-token protocol's token be worth,
// priced off the market that already exists?
//
// The snapshot is the only evidence. It holds 144 protocols whose tokens already
// trade, each with a market cap and a TVL, so the market itself prices TVL in
// every category. This model reads those prices instead of inventing one:
//
//   peerMultiple = median(mcap_usd / tvl_usd) over tokenized peers in the same
//                  category (3 peers minimum; fewer, and the market-wide median
//                  over all 144 tokenized protocols is used instead)
//   base         = tvl_usd x peerMultiple, the multiple winsorized to [0.05, 3]
//   growthMult   = 1 + 0.5 x clamp(change_7d, -30, +30) / 100
//   maturityMult = 0.70 + 0.30 x min(age_days, 1095) / 1095  (unknown age: 365)
//   breadthMult  = 1 + 0.01 x min(chains - 1, 10)
//   implied      = max(1, round(base x growthMult x maturityMult x breadthMult))
//
// Sensitivity is the same arithmetic at the peer set's 25th and 75th percentile
// multiples, so every row shows a range, not a magic number. No protocol name
// is ever special-cased: the same function scores every row, and the detail view
// names the peer set behind each number. A protocol is pre-token when its record
// carries no token (no market cap, no CoinGecko id, no symbol); that is what the
// record says, never a claim that it has none.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  peer_min_n: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max: number;
}

export const MODEL: ModelConstants = {
  peer_min_n: 3,
  multiple_floor: 0.05,
  multiple_cap: 3.0,
  growth_weight: 0.5,
  growth_floor: -30,
  growth_cap: 30,
  maturity_floor: 0.7,
  maturity_range: 0.3,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.01,
  breadth_max: 10,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'meridian-comparables-1';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_raw_multiple: number;
    peer_n: number;
    peer_category_n: number;
    peer_fallback: boolean;
    peer_p25: number;
    peer_p75: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    low_value_usd: number;
    high_value_usd: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row plus the farm plan, risks and thesis. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  watchlist: boolean;
  peer_multiple: number;
  peer_raw_multiple: number;
  peer_n: number;
  peer_category_n: number;
  peer_fallback: boolean;
  peer_p25: number;
  peer_p75: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  low_value_usd: number;
  high_value_usd: number;
  farm_steps: string[];
  risks: string[];
  thesis: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_peer_n: number;
  global_peer_median: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The q-th quantile of a sorted ascending array, by nearest rank; null when empty. */
function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))]!;
}

/** The median of a sorted ascending array. */
function medianOf(sorted: number[]): number | null {
  return quantile(sorted, 0.5);
}

const clampN = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The peer multiples of one category: market cap over TVL for its tokenized protocols. */
export interface PeerSet {
  multiples: number[];
  fallback: boolean;
  /** How many tokenized protocols the category itself holds, before any fallback. */
  category_n: number;
}

/** The tokenized peers a category's multiple is priced from, or the market-wide set. */
export function peerSet(snapshot: Snapshot, category: string | null, model: ModelConstants = MODEL): PeerSet {
  const multiplesOf = (list: SnapshotProtocol[]): number[] =>
    list
      .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
      .map((p) => p.mcap_usd! / p.tvl_usd)
      .sort((a, b) => a - b);
  const tokenized = snapshot.protocols.filter((p) => p.mcap_usd !== null);
  const sameCategory = category === null ? [] : multiplesOf(tokenized.filter((p) => p.category === category));
  if (sameCategory.length >= model.peer_min_n) return { multiples: sameCategory, fallback: false, category_n: sameCategory.length };
  return { multiples: multiplesOf(tokenized), fallback: true, category_n: sameCategory.length };
}

/** The market-wide peer multiple, for the dashboard's headline. */
export function globalPeerMedian(snapshot: Snapshot): { n: number; median: number } {
  const set = peerSet(snapshot, null);
  return { n: set.multiples.length, median: medianOf(set.multiples) ?? 0 };
}

/** Every multiplier and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peers: PeerSet,
  model: ModelConstants,
): {
  implied: number;
  low: number;
  high: number;
  peerMultiple: number;
  peerRaw: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const rawMedian = medianOf(peers.multiples) ?? 0;
  const peerMultiple = clampN(rawMedian, model.multiple_floor, model.multiple_cap);
  const p25 = clampN(quantile(peers.multiples, 0.25) ?? peerMultiple * 0.5, model.multiple_floor, model.multiple_cap);
  const p75 = clampN(quantile(peers.multiples, 0.75) ?? peerMultiple * 2, model.multiple_floor, model.multiple_cap);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clampN(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max);
  const base = protocol.tvl_usd * peerMultiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  const low = Math.max(1, Math.round(protocol.tvl_usd * p25 * growthMult * maturityMult * breadthMult));
  const high = Math.max(1, Math.round(protocol.tvl_usd * p75 * growthMult * maturityMult * breadthMult));
  return { implied, low, high, peerMultiple, peerRaw: rawMedian, growthPct, growthMult, maturityMult, breadthMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const peerCache = new Map<string, PeerSet>();
  const peersFor = (p: SnapshotProtocol): PeerSet => {
    const key = p.category ?? '';
    let set = peerCache.get(key);
    if (set === undefined) {
      set = peerSet(snapshot, p.category, model);
      peerCache.set(key, set);
    }
    return set;
  };

  const scored = [...chosen.values()].map((p) => {
    const peers = peersFor(p);
    const v = impliedValue(p, snapshot.as_of, peers, model);
    const p25 = clampN(quantile(peers.multiples, 0.25) ?? v.peerMultiple * 0.5, model.multiple_floor, model.multiple_cap);
    const p75 = clampN(quantile(peers.multiples, 0.75) ?? v.peerMultiple * 2, model.multiple_floor, model.multiple_cap);
    return { p, v, peerN: peers.multiples.length, peerCategoryN: peers.category_n, peerFallback: peers.fallback, p25, p75 };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      peer_multiple: s.v.peerMultiple,
      peer_raw_multiple: round4(s.v.peerRaw),
      peer_n: s.peerN,
      peer_category_n: s.peerCategoryN,
      peer_fallback: s.peerFallback,
      peer_p25: s.p25,
      peer_p75: s.p75,
      growth_pct: round4(s.v.growthPct),
      growth_multiplier: round4(s.v.growthMult),
      maturity_multiplier: round4(s.v.maturityMult),
      breadth_multiplier: round4(s.v.breadthMult),
      low_value_usd: s.v.low,
      high_value_usd: s.v.high,
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** What one transaction costs on a chain, in the words a farmer budgets by. */
function gasFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 'about $9 of gas';
  if (c === 'solana') return 'about $0.05 of gas';
  if (c === 'base' || c === 'arbitrum' || c === 'optimism' || c === 'zksync' || c === 'polygon' || c === 'bnb chain' || c === 'avalanche') return 'about $0.50 of gas';
  return 'about $2 of gas';
}

/** The category's core action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's second leg, two weeks in: a different action in the same protocol. */
function secondLegFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const half = Math.max(25, Math.round(capital / 2));
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $${half} against your supply on ${name} and redeposit it, so the position shows both sides.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Add $${half} to a second pool on ${name} on ${chain} so the position is not one pool only.`;
  if (c.includes('bridge')) return `Bridge $${half} back through ${name} in the other direction to show two-way use.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake a further $${half} through ${name} and keep the second receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Close the first hedge on ${name} and open a second one half its size.`;
  if (c.includes('curator') || c.includes('allocator')) return `Move $${half} into a second ${name} vault on ${chain} and keep both shares.`;
  return `Open a second, smaller position of $${half} in ${name} on ${chain} so the activity is not one deposit only.`;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * Every step is derived from the protocol's own record (category, chains, TVL,
 * age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasFor(chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'no cost to create; under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: `Send $${capital} of USDC to your fresh wallet on ${chain}.`,
      cost: gas,
      time: '10 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: secondLegFor(p, capital, chain),
      cost: `about $${Math.max(25, Math.round(capital / 2))} of capital and ${gas}`,
      time: '15 minutes, two weeks in',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes, then write the wallet, the dates and every transaction in a farm log.`,
      cost: 'no fee to check, and never pay to claim',
      time: '15 minutes',
    },
  ];
}

/** The category's own risk, in one line. */
function categoryRisk(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Liquidation risk: a sharp fall in the collateral can close the position before any token is counted.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Impermanent loss: the pool can lose value against holding the assets outright, even while fees accrue.';
  if (c.includes('bridge')) return 'Bridge risk: the bridged funds sit in a contract whose exploit would strand them on the far chain.';
  if (c.includes('staking') || c.includes('restak')) return 'Slashing and lock risk: staked assets can be cut or locked while the position is open.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Leverage risk: a small hedge can still be liquidated if the market moves against it fast.';
  if (c.includes('rwa')) return 'Issuer risk: the yield asset depends on an off-chain issuer and custodian, not only on code.';
  if (c.includes('insurance')) return 'Cover risk: a claim is paid only where the policy terms say the event is covered.';
  return 'Smart-contract risk: the position lives in code that has not been audited in this snapshot, so only farm what you can lose.';
}

/** Three risks for a protocol, from its own record. */
export function riskNotes(p: SnapshotProtocol): string[] {
  const tvl = p.tvl_usd >= 1e9 ? `$${(p.tvl_usd / 1e9).toFixed(1)}B` : `$${Math.round(p.tvl_usd / 1e6)}M`;
  return [
    categoryRisk(p),
    `Dilution: ${p.name} already holds ${tvl} of TVL, so the points pool is shared with many farmers, not a few early ones.`,
    `This protocol records no token, which is not proof it has none, and a token may never launch at all; then the implied value stays a model, never a payout.`,
  ];
}

/** Three things that would change the thesis, from the protocol's own figures. */
export function thesisNotes(p: SnapshotProtocol, age: number | null): string[] {
  const g = p.change_7d;
  const growth = g === null ? 'unreported' : `${g >= 0 ? '+' : ''}${g.toFixed(1)}% over seven days`;
  const chainNote = p.chains.length <= 1 ? `it runs on one chain (${chainOf(p)}), so a chain outage or a bridge failure hits the whole position` : `it runs on ${p.chains.length} chains, so a single chain's trouble is not the whole position`;
  const ageNote = age === null ? 'its listing date is unreported, so the age in the model is the 365-day default' : age < 180 ? `it has run only ${age} days with no token on record, so the record is still short` : `it has run ${age} days with no token on record, so the wait is already long`;
  return [
    `What would raise it: TVL growth holding above its current ${growth} while the peer multiple stays where the market prices it.`,
    `What would lower it: a TVL slide, or tokenized peers in ${p.category ?? 'its category'} repricing lower, which cuts the peer multiple the whole value rests on.`,
    `What to watch: ${ageNote}, and ${chainNote}.`,
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** A board row's full form for data.js: the farm plan, risks and thesis included. */
export function radarRow(row: BoardRow, snapshot: Snapshot): RadarRow {
  const p = snapshot.protocols.find((x) => x.slug === row.slug)!;
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    watchlist: snapshot.watchlist.includes(row.slug),
    peer_multiple: row.model.peer_multiple,
    peer_raw_multiple: row.model.peer_raw_multiple,
    peer_n: row.model.peer_n,
    peer_category_n: row.model.peer_category_n,
    peer_fallback: row.model.peer_fallback,
    peer_p25: row.model.peer_p25,
    peer_p75: row.model.peer_p75,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    low_value_usd: row.model.low_value_usd,
    high_value_usd: row.model.high_value_usd,
    farm_steps: row.farm_steps,
    risks: riskNotes(p),
    thesis: thesisNotes(p, row.age_days),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const global = globalPeerMedian(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_peer_n: global.n,
    global_peer_median: round4(global.median),
    rows: board.map((r) => radarRow(r, snapshot)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
