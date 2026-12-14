// Solana Launch Survival front end. All numbers are computed in the browser from /api/survival,
// which returns raw CoinGecko + Solana RPC data. Thresholds change the result instantly.
(function () {
    const $ = (s) => document.querySelector(s);
  const S = { data: null, liq: 10000, vol: 1000, venueC: 'd7', distC: 'd7', page: 0 };
  const PER_PAGE = 12;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => { if (n == null) return 'n/a'; const a = Math.abs(n); if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M'; if (a >= 1e3) return '$' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K'; return '$' + Math.round(n); };
  const usdT = (n) => (n >= 1000 ? '$' + (n / 1000) + 'K' : '$' + n);
  const pct = (k, n, d) => (n ? ((100 * k) / n).toFixed(d == null ? 1 : d) + '%' : 'n/a');
  const utc = (iso) => (iso ? iso.replace('T', ' ').slice(0, 16) + ' UTC' : '');
  const median = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); if (!s.length) return null; const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  const tok = (p) => S.data.tokens[p.baseMint];
  const alive = (p) => { const t = tok(p); return !!(t && !t.missing && t.liquidityUsd != null && t.liquidityUsd >= S.liq && (t.volume24hUsd || 0) >= S.vol); };
  const pools = (ids) => ids.map((id) => S.data.pools[id]).filter(Boolean);
  const overall = (c) => pools(S.data.samples[c].overall);
  const byDex = (c, d) => pools(S.data.samples[c].byDex[d] || []);
  const union = (c) => { const seen = new Set(); const out = []; const s = S.data.samples[c]; for (const id of [...s.overall, ...Object.values(s.byDex).flat()]) { const p = S.data.pools[id]; if (!p || seen.has(p.baseMint)) continue; seen.add(p.baseMint); out.push(p); } return out; };
  const dexName = (id) => { const d = S.data.dexes.find((x) => x.id === id); return d ? d.name : id; };
  const cohort = (id) => S.data.cohorts.find((c) => c.id === id);
  const rate = (arr) => ({ k: arr.filter(alive).length, n: arr.length });

  function venueRates(c) {
    return S.data.dexes.map((d) => ({ ...d, ...rate(byDex(c, d.id)) })).filter((v) => v.n > 0)
      .sort((a, b) => b.k / b.n - a.k / a.n || b.n - a.n);
  }

  function compute() {
    const D = S.data; const r = {};
    r.coh = D.cohorts.map((c) => { const o = overall(c.id); const ts = o.map((p) => p.createdAt).sort(); return { ...c, ...rate(o), from: ts[0], to: ts[ts.length - 1], zeroTx: o.filter((p) => { const t = tok(p); return !t || t.missing || !(t.volume24hUsd > 0); }).length }; });
    r.c7 = r.coh.find((c) => c.id === 'd7');
    const v7 = venueRates('d7').filter((v) => v.n >= 15);
    r.bestVenue = v7[0] || null;
    const lp7 = D.dexes.filter((d) => d.kind === 'Launchpad').flatMap((d) => byDex('d7', d.id));
    r.lp7 = rate(lp7);
    const u7 = union('d7');
    const lpT = u7.filter((p) => tok(p) && tok(p).launchpad);
    const grad = lpT.filter((p) => tok(p).launchpad.completed);
    r.grad = { n: lpT.length, g: grad.length, a: grad.filter(alive).length };
    r.medAlive = median(u7.filter(alive).map((p) => tok(p).liquidityUsd));
    r.medDead = median(u7.filter((p) => !alive(p) && tok(p)).map((p) => tok(p).liquidityUsd));
    r.nAlive7 = u7.filter(alive).length; r.nU7 = u7.length;
    // Mint authority: all cohorts, unique tokens with an RPC result
    const seen = new Set(); const all = [];
    for (const c of D.cohorts) for (const p of union(c.id)) { if (seen.has(p.baseMint)) continue; seen.add(p.baseMint); const t = tok(p); if (t && t.rpc && t.rpc.ok && !t.missing) all.push(p); }
    const rev = all.filter((p) => tok(p).rpc.mintRevoked), act = all.filter((p) => !tok(p).rpc.mintRevoked);
    r.mint = { rev: rate(rev), act: rate(act), total: all.length, freeze: all.filter((p) => tok(p).rpc.freezeRevoked).length, t22: all.filter((p) => tok(p).rpc.program === 'token-2022').length };
    return r;
  }

  // ---------- render ----------
  function renderAll() {
    const r = compute(); S.r = r; window.__view = r;
    const L = usdT(S.liq), V = usdT(S.vol);
    const c7 = r.c7; const p7 = c7.n ? (100 * c7.k) / c7.n : 0;
    $('#headline').innerHTML = 'Of <b>' + c7.n + '</b> Solana launches sampled ~7 days ago, ' + (p7 < 20 ? 'only ' : '') + '<span class="big">' + c7.k + ' (' + pct(c7.k, c7.n) + ')</span> still have ' + L + '+ liquidity and ' + V + '+ daily volume.';
    const c1 = r.coh[0], c30 = r.coh[2];
    $('#heroSub').innerHTML = 'At ~1 day the rate is <b>' + pct(c1.k, c1.n) + '</b> (n=' + c1.n + '), at ~30 days <b>' + pct(c30.k, c30.n) + '</b> (n=' + c30.n + '). ' + pct(c7.zeroTx, c7.n, 0) + ' of the 7-day sample had <b>no trading volume at all</b> in the last 24h.';
    $('#cohortCards').innerHTML = r.coh.map((c) => '<div class="coh' + (c.id === 'd30' ? ' warn' : '') + '"><div class="lab">' + c.label + ' after launch</div><div class="pct ' + (c.id === 'd7' ? 'em' : '') + '">' + pct(c.k, c.n) + '</div><div class="meter"><i style="width:' + (c.n ? Math.max(0.5, (100 * c.k) / c.n) : 0) + '%"></i></div><div class="frac"><b>' + c.k + '</b> of ' + c.n + ' survived</div><div class="rng">created ' + (c.from || '').slice(5, 16).replace('T', ' ') + ' → ' + (c.to || '').slice(5, 16).replace('T', ' ') + ' UTC</div>' + (c.id === 'd30' ? '<div class="bias">Older index may skip long-dead pools</div>' : '') + '</div>').join('');

    const bv = r.bestVenue;
    const cards = [
      { k: 'Best 7-day venue (n ≥ 15)', v: bv ? bv.name : 'n/a', cls: 'em', d: bv ? pct(bv.k, bv.n) + ' survived (' + bv.k + ' of ' + bv.n + '). Launchpads combined: ' + pct(r.lp7.k, r.lp7.n) + ' (' + r.lp7.k + ' of ' + r.lp7.n + ').' : 'Not enough data.', s: 'megafilter dexes=' + (bv ? bv.id : '') + ' · tokens/multi' },
      { k: 'Graduating ≠ surviving', v: r.grad.g ? pct(r.grad.a, r.grad.g, 0) : 'n/a', cls: 'sky', d: r.grad.g + ' of ' + r.grad.n + ' launchpad tokens (~7d) completed their bonding curve. Of those, ' + r.grad.a + ' still meet the rule.', s: 'tokens/multi · launchpad_details.completed' },
      { k: 'Median liquidity, ~7d', v: usd(r.medAlive), cls: 'em', d: 'Survivors (n=' + r.nAlive7 + ') vs <b>' + usd(r.medDead) + '</b> for faded launches (n=' + (r.nU7 - r.nAlive7) + ').', s: 'tokens/multi · total_reserve_in_usd' },
      { k: 'No volume in 24h, ~7d', v: pct(c7.zeroTx, c7.n, 0), cls: 'am', d: c7.zeroTx + ' of ' + c7.n + ' tokens in the 7-day overall sample had $0 of trading volume across all their pools in the last 24 hours.', s: 'tokens/multi · volume_usd.h24' },
    ];
    $('#insights').innerHTML = cards.map((c) => '<div class="card ins"><div class="k">' + c.k + '</div><div class="v ' + c.cls + '">' + esc(c.v) + '</div><div class="d">' + c.d + '</div><div class="src">' + esc(c.s) + '</div></div>').join('');

    renderCurve(r); renderVenues(); renderDist(); renderMint(r); renderTable(); renderShare(r);
  }

  function renderCurve(r) {
    const W = 680, H = 300, pad = 46, bw = 120; const maxP = Math.max(5, ...r.coh.map((c) => (c.n ? (100 * c.k) / c.n : 0)));
    const top = Math.ceil(maxP / 5) * 5; const sx = (i) => pad + 40 + i * ((W - pad * 2 - 40 - bw) / 2);
    const sy = (p) => H - 50 - (p / top) * (H - 100);
    let g = '<svg viewBox="0 0 ' + W + ' ' + H + '"><defs><linearGradient id="gb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#7dd3fc" stop-opacity=".5"/></linearGradient></defs>';
    for (let t = 0; t <= top; t += top / 5) g += '<line x1="' + pad + '" x2="' + (W - 10) + '" y1="' + sy(t) + '" y2="' + sy(t) + '" stroke="#1d2633"/><text x="' + (pad - 8) + '" y="' + (sy(t) + 4) + '" fill="#8693a6" font-size="12" text-anchor="end">' + t.toFixed(top < 10 ? 1 : 0) + '%</text>';
    r.coh.forEach((c, i) => { const p = c.n ? (100 * c.k) / c.n : 0; const x = sx(i), y = sy(p);
      g += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(2, H - 50 - y) + '" rx="10" fill="url(#gb)" opacity="' + (c.id === 'd30' ? .6 : 1) + '"/>';
      g += '<text x="' + (x + bw / 2) + '" y="' + (y - 12) + '" fill="#e8edf4" font-size="22" font-weight="800" text-anchor="middle">' + pct(c.k, c.n) + '</text>';
      g += '<text x="' + (x + bw / 2) + '" y="' + (H - 28) + '" fill="#cdd7e5" font-size="14" font-weight="700" text-anchor="middle">' + c.label + '</text>';
      g += '<text x="' + (x + bw / 2) + '" y="' + (H - 10) + '" fill="#8693a6" font-size="12" text-anchor="middle">' + c.k + ' of ' + c.n + '</text>'; });
    $('#curve').innerHTML = g + '</svg>';
    $('#curveFoot').textContent = 'Overall sample = newest pools at 6 time slices across each 24h window, all venues, one launch per token. The ~30 day bar is lighter because the index may no longer list some long-dead pools.';
  }

  function renderVenues() {
    const vs = venueRates(S.venueC); const W = 680, rowH = 30, H = vs.length * rowH + 10; const x0 = 230, x1 = W - 110;
    const max = Math.max(10, ...vs.map((v) => (100 * v.k) / v.n));
    let g = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
    vs.forEach((v, i) => { const y = i * rowH + 4; const p = (100 * v.k) / v.n; const w = Math.max(3, (p / max) * (x1 - x0)); const low = v.n < 15;
      g += '<text x="0" y="' + (y + 17) + '" fill="' + (low ? '#8693a6' : '#e8edf4') + '" font-size="14" font-weight="600">' + esc(v.name) + '</text>';
      g += '<rect x="' + (x0 - 82) + '" y="' + (y + 4) + '" width="66" height="18" rx="5" fill="' + (v.kind === 'Launchpad' ? 'rgba(167,139,250,.15)' : 'rgba(125,211,252,.13)') + '"/><text x="' + (x0 - 49) + '" y="' + (y + 17) + '" fill="' + (v.kind === 'Launchpad' ? '#a78bfa' : '#7dd3fc') + '" font-size="10.5" font-weight="700" text-anchor="middle">' + (v.kind === 'Launchpad' ? 'LAUNCHPAD' : 'AMM') + '</text>';
      g += '<rect x="' + x0 + '" y="' + (y + 3) + '" width="' + (x1 - x0) + '" height="20" rx="6" fill="#18202b"/><rect x="' + x0 + '" y="' + (y + 3) + '" width="' + w + '" height="20" rx="6" fill="' + (v.kind === 'Launchpad' ? '#a78bfa' : '#34d399') + '" opacity="' + (low ? .45 : .95) + '"/>';
      g += '<text x="' + (x1 + 10) + '" y="' + (y + 18) + '" fill="#e8edf4" font-size="14" font-weight="800">' + p.toFixed(0) + '%</text><text x="' + (x1 + 52) + '" y="' + (y + 18) + '" fill="#8693a6" font-size="12">n=' + v.n + '</text>'; });
    $('#venues').innerHTML = g + '</svg>';
  }

  function renderDist() {
    const B = [[0, 100, '<$100'], [100, 1000, '$100–1K'], [1000, 5000, '$1K–5K'], [5000, 10000, '$5K–10K'], [10000, 50000, '$10K–50K'], [50000, 250000, '$50K–250K'], [250000, Infinity, '$250K+']];
    const u = union(S.distC).filter((p) => tok(p) && !tok(p).missing);
    const cnt = B.map((b) => u.filter((p) => { const l = tok(p).liquidityUsd || 0; return l >= b[0] && l < b[1]; }));
    const W = 680, H = 290, x0 = 20, bw = (W - 40) / B.length; const max = Math.max(...cnt.map((c) => c.length), 1);
    let g = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
    cnt.forEach((c, i) => { const h = (c.length / max) * (H - 90); const x = x0 + i * bw + 8; const y = H - 50 - h; const ok = B[i][0] >= S.liq;
      g += '<rect x="' + x + '" y="' + y + '" width="' + (bw - 16) + '" height="' + Math.max(2, h) + '" rx="8" fill="' + (ok ? '#34d399' : '#3a4657') + '"/>';
      g += '<text x="' + (x + (bw - 16) / 2) + '" y="' + (y - 8) + '" fill="#e8edf4" font-size="16" font-weight="800" text-anchor="middle">' + c.length + '</text>';
      g += '<text x="' + (x + (bw - 16) / 2) + '" y="' + (H - 28) + '" fill="#cdd7e5" font-size="12.5" font-weight="600" text-anchor="middle">' + B[i][2] + '</text>'; });
    g += '<text x="' + (W / 2) + '" y="' + (H - 6) + '" fill="#8693a6" font-size="12" text-anchor="middle">Token liquidity today, ' + cohort(S.distC).label + ' after launch (n=' + u.length + ' tokens)</text>';
    $('#dist').innerHTML = g + '</svg>';
    const under1k = cnt[0].length + cnt[1].length;
    $('#distFoot').innerHTML = '<b>' + pct(under1k, u.length, 0) + '</b> of these tokens have under $1K of liquidity left. Green bars meet the liquidity rule (' + usdT(S.liq) + '+). Data: CoinGecko tokens/multi total_reserve_in_usd.';
  }

  function renderMint(r) {
    const m = r.mint;
    $('#mint').innerHTML = '<div class="mintgrid"><div class="mbox"><div class="t">Mint authority revoked</div><div class="p em">' + pct(m.rev.k, m.rev.n) + '</div><div class="n">' + m.rev.k + ' of ' + m.rev.n + ' tokens survived</div></div>' +
      '<div class="mbox"><div class="t">Mint authority still active</div><div class="p am">' + pct(m.act.k, m.act.n) + '</div><div class="n">' + m.act.k + ' of ' + m.act.n + ' tokens survived</div></div></div>' +
      '<div class="mstats"><div class="mstat"><b>' + pct(m.rev.n, m.total, 0) + '</b><span>of new mints have mint authority revoked</span></div><div class="mstat"><b>' + pct(m.freeze, m.total, 0) + '</b><span>have freeze authority revoked</span></div><div class="mstat"><b>' + pct(m.t22, m.total, 0) + '</b><span>use the Token-2022 program</span></div></div>';
    $('#mintFoot').innerHTML = 'All cohorts, ' + m.total + ' unique mints checked with getMultipleAccounts (jsonParsed)' + (S.data.stats.rpcSkipped ? ', ' + S.data.stats.rpcSkipped + ' skipped (RPC limit)' : '') + '. Revoking mint authority is now the default on launchpads, so it no longer separates survivors; active-mint tokens are rare and often older tokens opening new pools. Correlation, not cause.';
  }

  function tableRows() {
    let rows = union(S.tC || 'd7');
    const v = $('#fVenue').value, st = $('#fStatus').value, so = $('#fSort').value;
    if (v) rows = rows.filter((p) => p.dex === v);
    if (st) rows = rows.filter((p) => (st === 'alive') === alive(p));
    const L = (p) => (tok(p) && tok(p).liquidityUsd) || 0, Vv = (p) => (tok(p) && tok(p).volume24hUsd) || 0;
    rows.sort(so === 'vol' ? (a, b) => Vv(b) - Vv(a) : so === 'age' ? (a, b) => (b.createdAt > a.createdAt ? 1 : -1) : (a, b) => L(b) - L(a));
    return rows;
  }
  function renderTable() {
    S.tC = $('#fCohort').value; const rows = tableRows(); const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)); S.page = Math.min(S.page, pages - 1);
    const slice = rows.slice(S.page * PER_PAGE, S.page * PER_PAGE + PER_PAGE);
    $('#tbl tbody').innerHTML = slice.map((p) => { const t = tok(p) || {}; const a = alive(p); const rpc = t.rpc && t.rpc.ok ? (t.rpc.mintRevoked ? '<span class="em">revoked</span>' : '<span class="am">active</span>') : '<span class="mut">n/a</span>';
      return '<tr><td><b>' + esc(p.name) + '</b></td><td>' + esc(dexName(p.dex)) + '</td><td class="mono">' + esc((p.createdAt || '').replace('T', ' ').slice(0, 16)) + '</td><td class="r">' + usd(t.liquidityUsd) + '</td><td class="r">' + usd(t.volume24hUsd) + '</td><td class="r">' + p.poolTx24h + '</td><td>' + rpc + '</td><td><span class="st ' + (a ? 'alive">Survived' : 'dead">Faded') + '</span></td><td><a href="https://www.geckoterminal.com/solana/pools/' + esc(p.id) + '" target="_blank" rel="noopener">Pool</a> · <a href="https://solscan.io/token/' + esc(p.baseMint) + '" target="_blank" rel="noopener">Solscan</a></td></tr>'; }).join('') || '<tr><td colspan="9" class="mut">No launches match these filters.</td></tr>';
    $('#tCount').textContent = rows.length + ' launches · ' + rows.filter(alive).length + ' survived · page ' + (S.page + 1) + ' of ' + pages;
  }

  function story(r) {
    const c = r.coh; const L = usdT(S.liq), V = usdT(S.vol); const bv = r.bestVenue;
    return 'How many new Solana launches are still alive a week later?\n\n' +
      'I sampled ' + r.c7.n + ' Solana tokens launched ~7 days ago using CoinGecko onchain data. Only ' + r.c7.k + ' (' + pct(r.c7.k, r.c7.n) + ') still have ' + L + '+ liquidity and ' + V + '+ in 24h volume.\n\n' +
      '~1 day: ' + pct(c[0].k, c[0].n) + ' (n=' + c[0].n + ')\n~7 days: ' + pct(c[1].k, c[1].n) + ' (n=' + c[1].n + ')\n~30 days: ' + pct(c[2].k, c[2].n) + ' (n=' + c[2].n + ', older index may skip dead pools)\n\n' +
      pct(r.c7.zeroTx, r.c7.n, 0) + ' of the 7-day sample had $0 trading volume in the last 24h.\n' +
      (bv ? 'Best 7-day venue in the sample: ' + bv.name + ' at ' + pct(bv.k, bv.n, 0) + ' (n=' + bv.n + ').\n' : '') +
      (r.grad.g ? 'Graduating is not surviving: of ' + r.grad.g + ' launchpad tokens that completed their bonding curve, ' + r.grad.a + ' still meet the rule.\n' : '') +
      '\nData: CoinGecko onchain API + Solana RPC, fetched ' + utc(S.data.fetchedAt) + '. Data insight, not financial advice.';
  }

  function renderShare(r) {
    $('#story').value = story(r);
    const cv = $('#shareCanvas'); const x = cv.getContext('2d'); const W = 1200, H = 675;
    const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0c1a17'); g.addColorStop(.55, '#0a0d12'); g.addColorStop(1, '#0b1520'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(125,211,252,.05)'; x.lineWidth = 1; for (let i = 0; i < W; i += 60) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); } for (let i = 0; i < H; i += 60) { x.beginPath(); x.moveTo(0, i); x.lineTo(W, i); x.stroke(); }
    const F = (w, s) => w + ' ' + s + 'px Inter, system-ui, sans-serif';
    x.fillStyle = '#34d399'; x.font = F(700, 20); x.fillText('SOLANA LAUNCH SURVIVAL', 64, 82);
    x.fillStyle = '#e8edf4'; x.font = F(800, 46); x.fillText('How many new Solana launches', 64, 146); x.fillText('are still alive a week later?', 64, 202);
    const p7 = pct(r.c7.k, r.c7.n);
    x.fillStyle = '#34d399'; x.font = F(800, 132); x.fillText(p7, 64, 360);
    const pw = x.measureText(p7).width;
    x.fillStyle = '#cdd7e5'; x.font = F(600, 26); x.fillText(r.c7.k + ' of ' + r.c7.n + ' launches', 64 + pw + 30, 300); x.fillStyle = '#8693a6'; x.font = F(500, 22); x.fillText('still have ' + usdT(S.liq) + '+ liquidity', 64 + pw + 30, 334); x.fillText('and ' + usdT(S.vol) + '+ daily volume', 64 + pw + 30, 362);
    // cohort bars
    const bx = 64, by = 420, bwid = 640; x.font = F(700, 20);
    r.coh.forEach((c, i) => { const y = by + i * 54; const p = c.n ? c.k / c.n : 0; const max = Math.max(...r.coh.map((q) => (q.n ? q.k / q.n : 0)), .05);
      x.fillStyle = '#cdd7e5'; x.fillText(c.label, bx, y + 22); x.fillStyle = '#1b2430'; rr(x, bx + 130, y + 4, bwid - 130, 24, 8); x.fill();
      x.fillStyle = c.id === 'd7' ? '#34d399' : '#7dd3fc'; rr(x, bx + 130, y + 4, Math.max(8, (bwid - 130) * (p / max) * .8), 24, 8); x.fill();
      x.fillStyle = '#e8edf4'; x.fillText(pct(c.k, c.n) + '  ', bx + bwid + 16, y + 23); x.fillStyle = '#8693a6'; x.font = F(500, 17); x.fillText('n=' + c.n, bx + bwid + 100, y + 23); x.font = F(700, 20); });
    // side facts
    const sx = 800; x.fillStyle = 'rgba(18,24,33,.85)'; rr(x, sx, 260, 340, 300, 18); x.fill(); x.strokeStyle = '#2b3748'; x.stroke();
    const bv = r.bestVenue; const facts = [[pct(r.c7.zeroTx, r.c7.n, 0), 'had $0 volume in 24h (~7d)'], [bv ? pct(bv.k, bv.n, 0) : 'n/a', bv ? 'best 7d venue: ' + bv.name : 'best venue'], [r.grad.g ? pct(r.grad.a, r.grad.g, 0) : 'n/a', 'of graduated tokens still alive']];
    facts.forEach((f, i) => { x.fillStyle = i === 0 ? '#fbbf24' : '#34d399'; x.font = F(800, 38); x.fillText(f[0], sx + 26, 318 + i * 92); x.fillStyle = '#aab6c7'; x.font = F(500, 18); x.fillText(f[1], sx + 26, 346 + i * 92); });
    x.fillStyle = '#8693a6'; x.font = F(500, 17); x.fillText('Data provided by CoinGecko · Solana RPC · fetched ' + utc(S.data.fetchedAt) + ' · Data insight, not financial advice', 64, 640);
  }
  function rr(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

  function renderMethod() {
    const D = S.data; const m = D.method;
    $('#mSampling').textContent = m.sampling; $('#mStatus').textContent = m.status; $('#mSolana').textContent = m.solana; $('#mCaveat').textContent = m.caveat;
    $('#fetchInfo').textContent = 'Fetched ' + utc(D.fetchedAt) + ' · cached up to 10 min';
    const ss = D.cohorts.map((c) => { const s = D.samples[c.id]; return c.label + ': overall n=' + s.overall.length + ', per-venue n=' + Object.values(s.byDex).reduce((a, b) => a + b.length, 0) + (s.failedPages ? ', ' + s.failedPages + ' pages failed' : ''); }).join(' · ');
    $('#calls').innerHTML = esc(Object.entries(D.stats.endpoints).map(([k, v]) => k + ' ×' + v).join('   ·   ')) + '<br>Solana RPC getMultipleAccounts ×' + D.stats.rpcCalls + ' · ' + D.stats.rpcChecked + ' mints checked' + (D.stats.rpcSlot ? ' at slot ' + D.stats.rpcSlot : '') + '<br>' + esc(ss) + '<br>Pools fetched ' + utc(D.windows.poolsFrom) + ' – ' + utc(D.windows.poolsTo) + ', token data ' + utc(D.windows.tokensTo) + ', RPC ' + utc(D.windows.rpcAt);
    $('#fVenue').innerHTML = '<option value="">All venues</option>' + D.dexes.map((d) => '<option value="' + d.id + '">' + esc(d.name) + '</option>').join('');
  }

  // ---------- events ----------
  $('#liq').addEventListener('change', (e) => { S.liq = +e.target.value; if (S.data) renderAll(); });
  $('#vol').addEventListener('change', (e) => { S.vol = +e.target.value; if (S.data) renderAll(); });
  const seg = (id, key, fn) => $(id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $(id).querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); S[key] = b.dataset.c; if (S.data) fn(); });
  seg('#venueSeg', 'venueC', renderVenues); seg('#distSeg', 'distC', renderDist);
  ['#fCohort', '#fVenue', '#fStatus', '#fSort'].forEach((s) => $(s).addEventListener('change', () => { S.page = 0; if (S.data) renderTable(); }));
  $('#prev').addEventListener('click', () => { S.page = Math.max(0, S.page - 1); renderTable(); });
  $('#next').addEventListener('click', () => { S.page++; renderTable(); });
  $('#dlPng').addEventListener('click', () => { const a = document.createElement('a'); a.download = 'solana-launch-survival-' + (S.data ? S.data.fetchedAt.slice(0, 10) : 'card') + '.png'; a.href = $('#shareCanvas').toDataURL('image/png'); a.click(); $('#copied').textContent = 'PNG card downloaded.'; });
  $('#copyStory').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('#story').value); $('#copied').textContent = 'Data story copied to clipboard.'; } catch (e) { $('#story').select(); document.execCommand('copy'); $('#copied').textContent = 'Data story copied.'; } });

  async function load() {
    const st = $('#status');
    try {
      const res = await fetch('/api/survival'); const j = await res.json();
      if (!res.ok) throw new Error(j.error || 'HTTP ' + res.status);
      S.data = j; window.__survival = j;
      st.className = 'status ok'; $('#statusText').textContent = 'Live · ' + j.stats.tokens.toLocaleString() + ' launches · fetched ' + utc(j.fetchedAt);
      renderMethod(); renderAll();
    } catch (e) {
      st.className = 'status err'; $('#statusText').textContent = 'Data unavailable';
      $('#headline').textContent = 'Live data could not be loaded.';
      $('#heroSub').innerHTML = '<div class="err">' + esc(e.message) + '</div>';
    }
  }
  load();
})();
