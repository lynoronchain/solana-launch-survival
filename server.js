// Solana Launch Survival
// Follows newly launched Solana pools and checks how many are still alive ~1, ~7 and ~30 days later,
// split by launchpad / DEX. Every number comes from the CoinGecko onchain API or Solana mainnet RPC.
// The API key is read from the environment and only ever used here, on the server.
const express = require('express');
const path = require('path');

const PORT = process.env.PORT || 3002;
const CG = 'https://pro-api.coingecko.com/api/v3/onchain';
const RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const CACHE_MS = 10 * 60 * 1000;

// Launch cohorts: pool age windows in hours (CoinGecko megafilter pool_created_hour_min / max).
const COHORTS = [
  { id: 'd1', label: '~1 day', short: '1D', lo: 24, hi: 48 },
  { id: 'd7', label: '~7 days', short: '7D', lo: 168, hi: 192 },
  { id: 'd30', label: '~30 days', short: '30D', lo: 720, hi: 744 },
];
// Launchpads and DEXes sampled one by one (CoinGecko /onchain/networks/solana/dexes ids).
const DEXES = [
  { id: 'pump-fun', name: 'Pump.fun', kind: 'Launchpad' },
  { id: 'pumpswap', name: 'PumpSwap', kind: 'AMM' },
  { id: 'meteora-dbc', name: 'Meteora DBC', kind: 'Launchpad' },
  { id: 'meteora-damm-v2', name: 'Meteora DAMM v2', kind: 'AMM' },
  { id: 'meteora', name: 'Meteora DLMM', kind: 'AMM' },
  { id: 'raydium-launchlab', name: 'Raydium LaunchLab', kind: 'Launchpad' },
  { id: 'raydium', name: 'Raydium', kind: 'AMM' },
  { id: 'raydium-clmm', name: 'Raydium CLMM', kind: 'AMM' },
  { id: 'orca', name: 'Orca', kind: 'AMM' },
];
// Overall sample: 6 time slices spread over each 24h cohort window, 2 pages (40 pools) each, all DEXes.
const OVERALL_SLICES = [0, 4, 8, 12, 16, 20];
const OVERALL_PAGES = 2;
// Per-DEX sample: 3 slices of 8h, 1 page (20 pools) each.
const DEX_SLICES = [0, 8, 16];
// Base tokens that are really quote assets (wSOL, USDC, USDT) are skipped: they are not launches.
const SKIP_BASE = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB']);
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const stats = () => ({ cgCalls: 0, cgErrors: 0, rpcCalls: 0, rpcErrors: 0, endpoints: {} });

async function cg(st, endpointLabel, pathAndQuery) {
  const key = process.env.COINGECKO_API_KEY;
  if (!key) { const e = new Error('Server is missing COINGECKO_API_KEY.'); e.status = 500; throw e; }
  st.endpoints[endpointLabel] = (st.endpoints[endpointLabel] || 0) + 1;
  for (let attempt = 0; attempt < 3; attempt++) {
    st.cgCalls++;
    try {
      const res = await fetch(CG + pathAndQuery, { headers: { 'x-cg-pro-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (res.status === 429) { await sleep(1500 * (attempt + 1)); continue; }
      if (res.status === 401 || res.status === 403) { const e = new Error('CoinGecko rejected the API key (HTTP ' + res.status + '). Set a valid COINGECKO_API_KEY on the server.'); e.status = 502; e.fatal = true; throw e; }
      if (!res.ok) { st.cgErrors++; if (attempt < 2) { await sleep(600); continue; } return null; }
      return await res.json();
    } catch (e) {
      if (e.fatal) throw e;
      st.cgErrors++;
      if (attempt < 2) await sleep(600);
    }
  }
  return null;
}

// Run async jobs with a concurrency limit.
async function pool(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

function megafilterUrl({ dex, lo, hi, page }) {
  const q = new URLSearchParams({ networks: 'solana', sort: 'pool_created_at_desc', pool_created_hour_min: String(lo), pool_created_hour_max: String(hi), include: 'base_token', page: String(page) });
  if (dex) q.set('dexes', dex);
  return '/pools/megafilter?' + q.toString();
}

const r2 = (v) => (v === null ? null : Math.round(v * 100) / 100);
function parsePools(json, cohortId) {
  if (!json || !Array.isArray(json.data)) return [];
  const inc = new Map((json.included || []).map((x) => [x.id, x.attributes || {}]));
  return json.data.map((p) => {
    const a = p.attributes || {}; const r = p.relationships || {};
    const base = inc.get(r.base_token && r.base_token.data && r.base_token.data.id) || {};
        const tx = (a.transactions && a.transactions.h24) || {};
    return {
      id: a.address, cohort: cohortId, name: a.name, dex: r.dex && r.dex.data && r.dex.data.id,
      createdAt: a.pool_created_at, baseMint: base.address || null, baseSymbol: base.symbol || null,
      poolLiquidityUsd: r2(num(a.reserve_in_usd)), poolVolume24hUsd: r2(num(a.volume_usd && a.volume_usd.h24)),
      poolTx24h: (num(tx.buys) || 0) + (num(tx.sells) || 0),
    };
  });
}

async function rpcMints(st, mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      st.rpcCalls++;
      try {
        const res = await fetch(RPC_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [chunk, { encoding: 'jsonParsed', commitment: 'confirmed' }] }), signal: AbortSignal.timeout(12000) });
        if (res.status === 429) { st.rpcErrors++; await sleep(2000 * (attempt + 1)); continue; }
        const j = await res.json();
        if (!j || !j.result || !Array.isArray(j.result.value)) { st.rpcErrors++; await sleep(1000); continue; }
        j.result.value.forEach((acc, k) => {
          const info = acc && acc.data && acc.data.parsed && acc.data.parsed.info;
          if (!acc || !info) { out[chunk[k]] = { ok: false }; return; }
          out[chunk[k]] = { ok: true, mintRevoked: info.mintAuthority == null, freezeRevoked: info.freezeAuthority == null, program: acc.owner === TOKEN_2022 ? 'token-2022' : acc.owner === TOKEN_PROGRAM ? 'spl-token' : 'other' };
          if (j.result.context) st.rpcSlot = Math.max(st.rpcSlot || 0, j.result.context.slot || 0);
        });
        ok = true;
      } catch (e) { st.rpcErrors++; await sleep(800); }
    }
    await sleep(250);
  }
  return out;
}

async function buildDataset() {
  const st = stats(); const started = Date.now(); const times = { pools: [], tokens: [] };
  const jobs = [];
  for (const c of COHORTS) {
    for (const o of OVERALL_SLICES) for (let page = 1; page <= OVERALL_PAGES; page++) jobs.push({ cohort: c.id, set: 'overall', lo: c.lo + o, hi: c.lo + o + 4, page });
    for (const d of DEXES) for (const o of DEX_SLICES) jobs.push({ cohort: c.id, set: d.id, dex: d.id, lo: c.lo + o, hi: c.lo + o + 8, page: 1 });
  }
  const results = await pool(jobs, 8, async (j) => {
    times.pools.push(new Date().toISOString());
    const json = await cg(st, 'GET /onchain/pools/megafilter', megafilterUrl(j));
    return { j, pools: parsePools(json, j.cohort), ok: !!json };
  });
  // Pools keyed by address; samples are lists of pool addresses (deduped by token mint inside each sample).
  const pools = {}; const samples = {};
  for (const c of COHORTS) samples[c.id] = { overall: [], byDex: Object.fromEntries(DEXES.map((d) => [d.id, []])), failedPages: 0 };
  const seen = {};
  for (const { j, pools: ps, ok } of results) {
    if (!ok) samples[j.cohort].failedPages++;
    const key = j.cohort + ':' + j.set; seen[key] = seen[key] || new Set();
    for (const p of ps) {
      if (!p.id || !p.baseMint || SKIP_BASE.has(p.baseMint)) continue;
      if (j.dex && p.dex !== j.dex) continue;
      if (seen[key].has(p.baseMint)) continue; // one launch per token per sample
      seen[key].add(p.baseMint);
      pools[p.id] = pools[p.id] || p;
      if (j.set === 'overall') samples[j.cohort].overall.push(p.id); else samples[j.cohort].byDex[j.set].push(p.id);
    }
  }
  // Token-level status across all of a token's pools (so a bonding curve that graduated still counts as alive).
  const mints = [...new Set(Object.values(pools).map((p) => p.baseMint))];
  const tokens = {};
  const chunks = []; for (let i = 0; i < mints.length; i += 30) chunks.push(mints.slice(i, i + 30));
  await pool(chunks, 6, async (ch) => {
    const fetchedAt = new Date().toISOString();
    const json = await cg(st, 'GET /onchain/networks/solana/tokens/multi/{addresses}', '/networks/solana/tokens/multi/' + ch.join(','));
    for (const t of (json && json.data) || []) {
      const a = t.attributes || {}; const lp = a.launchpad_details || null;
      tokens[a.address] = { liquidityUsd: r2(num(a.total_reserve_in_usd)), volume24hUsd: r2(num(a.volume_usd && a.volume_usd.h24)), onCoinGecko: !!a.coingecko_coin_id, launchpad: lp ? { completed: !!lp.completed } : null };
      times.tokens.push(fetchedAt);
    }
  });
  // Solana mainnet RPC: mint + freeze authority and token program for every sampled mint.
  const rpcStart = new Date().toISOString();
  const rpc = await rpcMints(st, mints);
  for (const m of mints) { tokens[m] = tokens[m] || { missing: true }; tokens[m].rpc = rpc[m] || null; }
  const rpcChecked = mints.filter((m) => rpc[m] && rpc[m].ok).length;
  return {
    fetchedAt: new Date().toISOString(), buildMs: Date.now() - started,
    windows: { poolsFrom: times.pools.sort()[0], poolsTo: times.pools.sort().pop(), tokensFrom: times.tokens.sort()[0], tokensTo: times.tokens.sort().pop(), rpcAt: rpcStart },
    cohorts: COHORTS, dexes: DEXES, samples, pools, tokens,
    stats: { ...st, pools: Object.keys(pools).length, tokens: mints.length, tokensWithData: Object.values(tokens).filter((t) => !t.missing).length, rpcChecked, rpcSkipped: mints.length - rpcChecked },
    method: {
      sampling: 'For each cohort window (pool age 24-48h, 168-192h, 720-744h) the server asks CoinGecko megafilter for Solana pools sorted by pool_created_at_desc. Overall sample: 6 four-hour slices x 2 pages across all DEXes. Per launchpad/DEX sample: 3 eight-hour slices x 1 page with dexes=<id>. Pools whose base token is SOL, USDC or USDT are skipped and each token is counted once per sample.',
      status: 'Status uses token-level data from CoinGecko tokens/multi (total_reserve_in_usd and volume_usd.h24 across all pools), so a launch that moved from a bonding curve to an AMM is still counted as alive. Thresholds are adjustable on the page.',
      solana: 'Mint authority, freeze authority and token program come from Solana mainnet RPC getMultipleAccounts (jsonParsed) on each token mint.',
      caveat: 'The index may drop long-inactive pools over time, so the oldest cohort can look healthier than reality (survivor bias). Samples are the newest pools at each slice boundary, not a full census.',
    },
  };
}

let memo = null; let inflight = null;
async function getDataset(force) {
  if (!force && memo && Date.now() - memo.t < CACHE_MS) return memo.v;
  if (!inflight) inflight = buildDataset().then((v) => { memo = { t: Date.now(), v }; return v; }).finally(() => { inflight = null; });
  return inflight;
}

app.get('/api/health', (req, res) => res.json({ ok: true, hasKey: !!process.env.COINGECKO_API_KEY, cachedAt: memo ? new Date(memo.t).toISOString() : null }));
app.get('/api/survival', async (req, res) => {
  try {
    const data = await getDataset(false);
    res.set('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=1200');
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || 'Failed to build dataset.' });
  }
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log('Solana Launch Survival on http://localhost:' + PORT);
    getDataset(false).catch((e) => console.log('warmup failed:', e.message));
  });
}
module.exports = app;
