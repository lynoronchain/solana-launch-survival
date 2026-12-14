# Solana Launch Survival

**How many new Solana launches are still alive a week later?**

Solana Launch Survival is a live analytics dashboard. It follows newly launched Solana tokens and pools and checks how many still have real liquidity and trading about **1, 7 and 30 days** after launch, split by launchpad and DEX (Pump.fun, PumpSwap, Meteora DBC / DAMM v2 / DLMM, Raydium LaunchLab / AMM / CLMM, Orca). Every number comes from the CoinGecko onchain API or Solana mainnet RPC, and the page turns them into plain-English insights, charts, a downloadable share card and an auto-written data story.

Live app: https://solanalaunchsurvival.vercel.app

Built from December 2026 for the CoinGecko × Superteam **Long Tail** hackathon (Analytics, Data & Media track).

## Screenshots

| Headline insights | Venues and Solana check | Share card and data story |
| --- | --- | --- |
| ![Headline insights](media/screenshot-1-insights.png) | ![Survival by venue and mint authority](media/screenshot-2-venues.png) | ![Share card and data story](media/screenshot-3-share.png) |

## What it shows

- **Headline insight** written from live data, for example "Of 239 Solana launches sampled ~7 days ago, only 3 (1.3%) still have $10K+ liquidity and $1K+ daily volume."
- **Survival by launch age**: ~1 day, ~7 days and ~30 days after launch, with sample sizes and creation-time ranges.
- **Survival by launchpad / DEX** for each cohort, with launchpads and AMMs labelled.
- **Where the liquidity went**: liquidity distribution of each cohort.
- **Graduating ≠ surviving**: how many launchpad tokens completed their bonding curve, and how many of those are still alive.
- **Solana check**: mint authority revoked vs active, freeze authority and Token-2022 share, compared with survival.
- **Every launch in the sample**: filterable table with links to the pool on GeckoTerminal and the token on Solscan.
- **Share**: download a clean PNG insight card and copy a short data story.
- **Adjustable survival rule**: change the liquidity and volume thresholds and every number updates instantly.

## How it works (survival method)

1. **Sample launches.** For each cohort window (pool age 24–48h, 168–192h and 720–744h) the server calls CoinGecko's megafilter for Solana pools sorted by `pool_created_at_desc`.
   - *Overall sample*: 6 four-hour slices across the 24h window × 2 pages, all DEXes.
   - *Per launchpad / DEX sample*: 3 eight-hour slices × 1 page with `dexes=<id>`.
   - Pools whose base token is SOL, USDC or USDT are skipped, and each token is counted once per sample.
2. **Check if they are alive.** For every sampled token the server reads token-level data from CoinGecko `tokens/multi`: `total_reserve_in_usd` and `volume_usd.h24` across **all** of the token's pools. So a launch that moved from a bonding curve to an AMM still counts as alive.
   - Default rule: **survived** = token liquidity ≥ $10K **and** 24h volume ≥ $1K. Anything else is **faded**. You can change both thresholds on the page.
3. **Solana onchain check.** The server calls Solana mainnet RPC `getMultipleAccounts` (jsonParsed) on every sampled mint to read mint authority, freeze authority and token program (SPL Token or Token-2022).
4. **Cache.** The full dataset (about 165 CoinGecko calls and 15 RPC calls) is built on the server and cached for 10 minutes, so the page stays fast and within API limits.

All charts and insights are computed in the browser from the raw data the API returns, and the method panel on the page lists the call counts, sample sizes and fetch timestamps.

## How CoinGecko API is used

All CoinGecko calls run on the server with the Pro API key from `COINGECKO_API_KEY` (header `x-cg-pro-api-key`). The key never reaches the browser.

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/pools/megafilter` (`networks=solana`, `dexes`, `sort=pool_created_at_desc`, `pool_created_hour_min/max`, `include=base_token`, `page`) | Build launch cohorts by pool age, overall and per launchpad / DEX. Gives pool name, DEX, creation time, pool liquidity, 24h volume and 24h transactions. |
| `GET /onchain/networks/solana/tokens/multi/{addresses}` | Token-level status: total liquidity across all pools, 24h volume, launchpad details (bonding curve completed) and CoinGecko listing. |
| `GET /onchain/networks/solana/dexes` | Used while building to pick the DEX / launchpad ids to sample. |

## How Solana is used

- The whole dataset is Solana: Solana pools on Solana launchpads and DEXes.
- The server calls **Solana mainnet RPC** (`https://api.mainnet-beta.solana.com`, or your own via `SOLANA_RPC_URL`) with `getMultipleAccounts` and `jsonParsed` encoding, in batches of 100 mints. It reads each mint's **mint authority**, **freeze authority** and **owner program** (SPL Token vs Token-2022), then compares survival for revoked vs active mint authority.
- RPC limits are handled with batching, retries and a "skipped" count shown on the page.
- Every row links to the token on Solscan.

## Run it locally

Requirements: Node.js 20 or newer and a CoinGecko Pro API key.

```bash
git clone https://github.com/lynoronchain/solana-launch-survival.git
cd solana-launch-survival
npm install
COINGECKO_API_KEY=your_coingecko_pro_api_key npm start   # open http://localhost:3002
```

The first load takes about 15 seconds while the server builds the dataset. After that it is cached for 10 minutes.

Optional: set `SOLANA_RPC_URL` to use your own Solana RPC endpoint.

### Deploy on Vercel

The repo includes `api/index.js` and `vercel.json`. Import it into Vercel, add `COINGECKO_API_KEY` as an environment variable (Production and Preview), and deploy. Static files in `public/` are served directly and `/api/*` runs the Express app.

## Project layout

```
server.js        Express app: data collection, caching, /api/survival
api/index.js     Vercel entry point (re-exports the Express app)
public/          index.html, style.css, app.js (charts, insights, share card)
media/           README screenshots
```

## Limits and honest caveats

- Samples are the newest pools at each time-slice boundary, not a full census of every launch.
- The index may drop long-inactive pools over time, so the ~30 day cohort can look healthier than reality (survivor bias). The page marks this.
- AMM samples (Orca, Raydium CLMM, Meteora DLMM and others) are *new pools*, which can include older tokens opening a new pool. Launchpad samples are new tokens.
- "Faded" only means low liquidity or volume right now. It says nothing about the intent of any project.
- Mint authority vs survival is a correlation, not a cause.

## Attribution

Data provided by [CoinGecko](https://www.coingecko.com) (CoinGecko onchain / GeckoTerminal data), following the [CoinGecko attribution guide](https://brand.coingecko.com/resources/attribution-guide). Solana account data from Solana mainnet RPC.

## Not financial advice

This project shows data insights only. It makes no price predictions and is not financial advice. Always do your own research.

## License

MIT
