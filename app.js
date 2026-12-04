/* StructSolve — UI layer. Uses StructSolve (engine.js) for all calculations. */
(function () {
  'use strict';
  const S = window.StructSolve;
  const $ = id => document.getElementById(id);
  const $$ = sel => Array.from(document.querySelectorAll(sel));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v, d = 2) => (Math.abs(v) < 5e-10 ? 0 : v).toFixed(d);
  const num = v => Number(v);
  const icon = (id, cls = '') => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;

  // ---------- Toasts ----------
  function toast(kind, title, text = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `${icon(kind === 'ok' ? 'ok' : 'alert')}<div><b>${esc(title)}</b>${text ? `<span>${esc(text)}</span>` : ''}</div>`;
    $('toasts').appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s, transform .3s'; el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; }, 3200);
    setTimeout(() => el.remove(), 3600);
  }

  // ---------- Theme ----------
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    $('theme-icon').innerHTML = `<use href="#i-${t === 'dark' ? 'sun' : 'moon'}"/>`;
    $('theme-toggle').querySelector('span').textContent = t === 'dark' ? 'Light theme' : 'Dark theme';
    document.querySelector('meta[name="theme-color"]').setAttribute('content', t === 'dark' ? '#0b1020' : '#f1f4fb');
    try { localStorage.setItem('structsolve-theme', t); } catch (_) {}
  }
  let savedTheme = 'dark';
  try { savedTheme = localStorage.getItem('structsolve-theme') || 'dark'; } catch (_) {}
  applyTheme(savedTheme);
  $('theme-toggle').addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  // ---------- Navigation ----------
  $$('.nav-btn').forEach(b => b.addEventListener('click', () => {
    $$('.nav-btn').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  }));

  // Result tabs
  function bindSeg(segId, onPick) {
    $(segId).addEventListener('click', e => {
      const b = e.target.closest('button[data-p]'); if (!b) return;
      $$('#' + segId + ' button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
      onPick(b.dataset.p);
    });
  }

  // Tooltip helper: position in percent of the stage box
  function tip(tipId, xPct, yPct, html) {
    const t = $(tipId);
    t.innerHTML = html;
    t.style.left = xPct + '%';
    t.style.top = yPct + '%';
    t.classList.add('show');
  }
  function untip(tipId) { $(tipId).classList.remove('show'); }

  // =====================================================
  // TRUSS
  // =====================================================
  const T = { nodes: [], members: [], supports: [], loads: [] };
  const SUPPORT_TYPES = { pin: 'Pin (Rx, Ry)', roller_y: 'Roller (Ry)', roller_x: 'Roller (Rx)' };
  const del = icon('x');
  let truss = { tab: 'reac', last: null };

  function renderTruss() {
    $('t-nodes').innerHTML = T.nodes.map((n, i) => `<tr>
      <td>${i}</td>
      <td><input type="number" step="any" data-k="nodes" data-i="${i}" data-f="x" value="${n.x}"></td>
      <td><input type="number" step="any" data-k="nodes" data-i="${i}" data-f="y" value="${n.y}"></td>
      <td><button class="icon-btn" data-del="nodes" data-i="${i}" aria-label="Delete node">${del}</button></td></tr>`).join('');
    $('t-members').innerHTML = T.members.map((m, i) => `<tr>
      <td>${i + 1}</td>
      <td><input type="number" min="0" step="1" data-k="members" data-i="${i}" data-f="i" value="${m.i}"></td>
      <td><input type="number" min="0" step="1" data-k="members" data-i="${i}" data-f="j" value="${m.j}"></td>
      <td><input type="number" step="any" data-k="members" data-i="${i}" data-f="A" value="${m.A}"></td>
      <td><button class="icon-btn" data-del="members" data-i="${i}" aria-label="Delete member">${del}</button></td></tr>`).join('');
    $('t-supports').innerHTML = T.supports.map((s, i) => `<tr>
      <td><input type="number" min="0" step="1" data-k="supports" data-i="${i}" data-f="node" value="${s.node}"></td>
      <td><select data-k="supports" data-i="${i}" data-f="type">${Object.entries(SUPPORT_TYPES).map(([k, v]) => `<option value="${k}" ${k === s.type ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><button class="icon-btn" data-del="supports" data-i="${i}" aria-label="Delete support">${del}</button></td></tr>`).join('');
    $('t-loads').innerHTML = T.loads.map((l, i) => `<tr>
      <td><input type="number" min="0" step="1" data-k="loads" data-i="${i}" data-f="node" value="${l.node}"></td>
      <td><input type="number" step="any" data-k="loads" data-i="${i}" data-f="fx" value="${l.fx}"></td>
      <td><input type="number" step="any" data-k="loads" data-i="${i}" data-f="fy" value="${l.fy}"></td>
      <td><button class="icon-btn" data-del="loads" data-i="${i}" aria-label="Delete load">${del}</button></td></tr>`).join('');
  }

  // Delegated editing for the four truss tables
  ['t-nodes', 't-members', 't-supports', 't-loads'].forEach(id => {
    const tb = $(id);
    tb.addEventListener('input', e => {
      const t = e.target; if (!t.dataset.k) return;
      const row = T[t.dataset.k][+t.dataset.i];
      const f = t.dataset.f;
      row[f] = f === 'type' ? t.value : (['x', 'y', 'A', 'fx', 'fy'].includes(f) ? num(t.value) : Math.round(num(t.value)));
    });
    tb.addEventListener('change', e => { if (e.target.tagName === 'SELECT') renderTruss(); });
    tb.addEventListener('click', e => {
      const btn = e.target.closest('[data-del]'); if (!btn) return;
      const d = btn.dataset.del, i = +btn.dataset.i;
      if (d === 'nodes') {
        T.nodes.splice(i, 1);
        const shift = v => (v > i ? v - 1 : v);
        T.members = T.members.filter(m => m.i !== i && m.j !== i).map(m => ({ ...m, i: shift(m.i), j: shift(m.j) }));
        T.supports = T.supports.filter(s => s.node !== i).map(s => ({ ...s, node: shift(s.node) }));
        T.loads = T.loads.filter(l => l.node !== i).map(l => ({ ...l, node: shift(l.node) }));
      } else T[d].splice(i, 1);
      renderTruss();
    });
  });
  $$('[data-add]').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.add;
    if (k === 'nodes') T.nodes.push({ x: 0, y: 0 });
    if (k === 'members') T.members.push({ i: 0, j: 1, A: 0.001 });
    if (k === 'supports') T.supports.push({ node: 0, type: 'pin' });
    if (k === 'loads') T.loads.push({ node: 0, fx: 0, fy: -10 });
    renderTruss();
  }));

  function buildTrussModel() {
    const E = num($('t-E').value);
    return {
      nodes: T.nodes.map(n => ({ x: num(n.x), y: num(n.y) })),
      members: T.members.map(m => ({ i: m.i, j: m.j, A: num(m.A), E })),
      supports: T.supports.map(s => ({ node: s.node, rx: s.type === 'pin' || s.type === 'roller_x', ry: s.type === 'pin' || s.type === 'roller_y' })),
      loads: T.loads.map(l => ({ node: l.node, fx: num(l.fx), fy: num(l.fy) })),
    };
  }

  function drawTruss(model, result) {
    const W = 640, H = 360, pad = 70;
    const xs = model.nodes.map(n => n.x), ys = model.nodes.map(n => n.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((W - 2 * pad) / Math.max(maxX - minX, 1e-6), (H - 2 * pad) / Math.max(maxY - minY, 1e-6));
    const offX = (W - s * (maxX - minX)) / 2, offY = (H - s * (maxY - minY)) / 2;
    const P = model.nodes.map((n, i) => ({ x: offX + (n.x - minX) * s, y: H - offY - (n.y - minY) * s, i }));
    const colorOf = st => st === 'tension' ? 'var(--tension)' : st === 'compression' ? 'var(--compression)' : 'var(--zero)';
    let out = `<defs><marker id="arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent-load, #6366f1)"/></marker></defs>`;

    // Members (drawn first so nodes sit on top)
    model.members.forEach((m, k) => {
      const a = P[m.i], b = P[m.j];
      const st = result ? result.members[k].state : 'zero';
      const cls = result ? 'member draw-in' : 'member';
      out += `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${colorOf(st)}" stroke-width="5" stroke-linecap="round" style="animation-delay:${k * 40}ms" />`;
      out += `<line class="hit" data-m="${k}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="transparent" stroke-width="18" style="cursor:pointer"/>`;
      if (result) {
        const N = result.members[k].N;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const ox = (-dy / len) * 14, oy = (dx / len) * 14;
        out += `<text x="${mx + ox}" y="${my + oy}" font-size="12" font-weight="600" text-anchor="middle" fill="${colorOf(st)}" style="paint-order:stroke;stroke:var(--surface-2);stroke-width:5px">${fmt(N, 1)}</text>`;
      }
    });
    // Supports
    (model.supports || []).forEach(sp => {
      const p = P[sp.node]; if (!p) return;
      if (sp.rx && sp.ry) {
        out += `<polygon points="${p.x},${p.y + 9} ${p.x - 14},${p.y + 28} ${p.x + 14},${p.y + 28}" fill="var(--brand)" opacity=".85"/>`;
        out += `<line x1="${p.x - 20}" y1="${p.y + 30}" x2="${p.x + 20}" y2="${p.y + 30}" stroke="var(--muted)" stroke-width="2.5" stroke-linecap="round"/>`;
      } else {
        out += `<polygon points="${p.x},${p.y + 9} ${p.x - 12},${p.y + 24} ${p.x + 12},${p.y + 24}" fill="var(--brand)" opacity=".5"/>`;
        out += `<circle cx="${p.x - 6}" cy="${p.y + 31}" r="3" fill="var(--muted)"/><circle cx="${p.x + 6}" cy="${p.y + 31}" r="3" fill="var(--muted)"/>`;
      }
    });
    // Nodes
    P.forEach(p => {
      out += `<circle class="node" data-n="${p.i}" cx="${p.x}" cy="${p.y}" r="8" fill="var(--surface)" stroke="var(--brand)" stroke-width="2.5" style="cursor:pointer"/>`;
      out += `<text x="${p.x + 11}" y="${p.y - 9}" font-size="11.5" fill="var(--muted)">N${p.i}</text>`;
    });
    // Loads
    (model.loads || []).forEach(l => {
      const p = P[l.node]; if (!p) return;
      const mag = Math.hypot(l.fx, l.fy); if (!mag) return;
      const L = 58, ux = l.fx / mag, uy = l.fy / mag;
      const tx = p.x - ux * L, ty = p.y - uy * L;
      out += `<line x1="${tx}" y1="${ty}" x2="${p.x - ux * 9}" y2="${p.y - uy * 9}" stroke="var(--accent-load, #22d3ee)" stroke-width="2.5" marker-end="url(#arrowhead)"/>`;
      out += `<text x="${tx + 4}" y="${ty - 6}" font-size="12" font-weight="600" fill="var(--brand-2)">${fmt(mag, 1)} kN</text>`;
    });
    $('t-svg').innerHTML = out;

    // Hover: members show force; nodes show displacement
    const stage = $('t-stage');
    $('t-svg').onmouseover = e => {
      const hit = e.target.closest('.hit');
      if (hit && result) {
        const k = +hit.dataset.m, m = result.members[k];
        const a = P[model.members[k].i], b = P[model.members[k].j];
        tip('t-tip', ((a.x + b.x) / 2 / W) * 100, ((a.y + b.y) / 2 / H) * 100,
          `Member ${k + 1}: ${fmt(m.N, 2)} kN · ${m.state}`);
        return;
      }
      const node = e.target.closest('.node');
      if (node && result) {
        const d = result.displacements[+node.dataset.n];
        const p = P[+node.dataset.n];
        tip('t-tip', (p.x / W) * 100, (p.y / H) * 100,
          `N${node.dataset.n}: ux ${fmt(d.ux * 1000, 3)} mm, uy ${fmt(d.uy * 1000, 3)} mm`);
        return;
      }
      untip('t-tip');
    };
    $('t-svg').onmouseleave = () => untip('t-tip');
    stage.dataset.ready = '1';
  }

  function renderTrussResults() {
    const box = $('t-results');
    const last = truss.last;
    if (!last) { box.innerHTML = `<div class="empty">${icon('truss')}<div>Analyse the truss to see reactions, member forces and the method.</div></div>`; return; }
    const r = last.result;
    if (truss.tab === 'reac') {
      const maxT = Math.max(0, ...r.members.map(m => m.N));
      const maxC = Math.min(0, ...r.members.map(m => m.N));
      const sumR = r.reactions.reduce((a, x) => a + Math.abs(x.Ry) + Math.abs(x.Rx), 0);
      box.innerHTML = `<div class="result-body">
        <div class="kpis">
          <div class="kpi"><span>Max tension</span><b>${fmt(maxT)} kN</b><small>${r.members.findIndex(m => m.N === maxT) + 1 ? 'member ' + (r.members.findIndex(m => m.N === maxT) + 1) : ''}</small></div>
          <div class="kpi"><span>Max compression</span><b>${fmt(maxC)} kN</b><small>${r.members.findIndex(m => m.N === maxC) + 1 ? 'member ' + (r.members.findIndex(m => m.N === maxC) + 1) : ''}</small></div>
          <div class="kpi"><span>Σ |reactions|</span><b>${fmt(sumR)} kN</b><small>${r.reactions.length} support node(s)</small></div>
        </div>
        <div class="table-wrap"><table class="res-table"><thead><tr><th>Node</th><th class="num">Rx (kN)</th><th class="num">Ry (kN)</th></tr></thead><tbody>
          ${r.reactions.map(x => `<tr><td>N${x.node}</td><td class="num">${fmt(x.Rx)}</td><td class="num">${fmt(x.Ry)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="hint">Equilibrium: ΣFx = ${fmt(r.equilibrium.sumFx, 6)} kN, ΣFy = ${fmt(r.equilibrium.sumFy, 6)} kN ${Math.abs(r.equilibrium.sumFx) < 1e-6 && Math.abs(r.equilibrium.sumFy) < 1e-6 ? '<span class="badge ok">balanced</span>' : '<span class="badge bad">check</span>'}</p>
      </div>`;
    } else if (truss.tab === 'forces') {
      const maxAbs = Math.max(1e-9, ...r.members.map(m => Math.abs(m.N)));
      box.innerHTML = `<div class="result-body table-wrap"><table class="res-table"><thead><tr><th>Member</th><th class="num">L (m)</th><th class="num">N (kN)</th><th>Magnitude</th><th>State</th></tr></thead><tbody>
        ${r.members.map(m => {
          const pct = (Math.abs(m.N) / maxAbs) * 100;
          const col = m.state === 'tension' ? 'var(--tension)' : m.state === 'compression' ? 'var(--compression)' : 'var(--zero)';
          const b = m.state === 'tension' ? 't' : m.state === 'compression' ? 'c' : 'z';
          return `<tr><td>${m.id} <span class="hint" style="margin:0">N${m.i}–N${m.j}</span></td><td class="num">${fmt(m.L, 3)}</td><td class="num">${fmt(m.N)}</td>
          <td style="min-width:90px"><div style="height:6px;border-radius:6px;background:var(--surface-2);overflow:hidden"><div style="height:100%;width:${pct}%;background:${col};transition:width .6s ease"></div></div></td>
          <td><span class="badge ${b}">${m.state}</span></td></tr>`;
        }).join('')}
      </tbody></table></div>`;
    } else {
      box.innerHTML = `<div class="result-body"><ol class="steps">${r.steps.map(s => `<li><span>${esc(s)}</span></li>`).join('')}</ol></div>`;
    }
  }
  bindSeg('t-seg', p => { truss.tab = p; renderTrussResults(); });

  function runTruss() {
    try {
      if (!T.nodes.length) throw new Error('Add nodes first.');
      const model = buildTrussModel();
      model.nodes.forEach((n, i) => { if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) throw new Error(`Node ${i} has invalid coordinates.`); });
      const t0 = performance.now();
      const result = S.solveTruss(model);
      const ms = (performance.now() - t0).toFixed(1);
      truss.last = { model, result };
      drawTruss(model, result);
      $('t-status').className = 'badge ok'; $('t-status').textContent = 'Analysed';
      renderTrussResults();
      toast('ok', 'Truss analysed', `${model.members.length} members solved in ${ms} ms`);
    } catch (e) {
      truss.last = null;
      $('t-status').className = 'badge bad'; $('t-status').textContent = 'Error';
      $('t-results').innerHTML = `<div class="empty">${icon('alert')}<div>${esc(e.message)}</div></div>`;
      try { drawTruss(buildTrussModel(), null); } catch (_) {}
      toast('err', 'Could not analyse the truss', e.message);
    }
  }
  $('t-solve').addEventListener('click', runTruss);

  $('t-example').addEventListener('click', () => {
    // 4-panel Pratt-style truss, 4 m panels, 3 m height, 20 kN on the bottom chord
    T.nodes = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 8, y: 0 }, { x: 12, y: 0 }, { x: 16, y: 0 }, { x: 4, y: 3 }, { x: 8, y: 3 }, { x: 12, y: 3 }];
    const A = 0.002;
    T.members = [
      { i: 0, j: 1, A }, { i: 1, j: 2, A }, { i: 2, j: 3, A }, { i: 3, j: 4, A },
      { i: 5, j: 6, A }, { i: 6, j: 7, A },
      { i: 0, j: 5, A }, { i: 5, j: 1, A }, { i: 1, j: 6, A }, { i: 6, j: 2, A }, { i: 2, j: 7, A }, { i: 7, j: 3, A }, { i: 4, j: 7, A },
    ];
    T.supports = [{ node: 0, type: 'pin' }, { node: 4, type: 'roller_y' }];
    T.loads = [{ node: 1, fx: 0, fy: -20 }, { node: 2, fx: 0, fy: -20 }, { node: 3, fx: 0, fy: -20 }];
    renderTruss(); runTruss();
  });

  // =====================================================
  // BEAM
  // =====================================================
  const B = { supports: ['fixed', 'pinned'], spans: [{ L: 5, EI: 10000, w: 10, pts: '' }] };
  const BEAM_TYPES = { fixed: 'Fixed', pinned: 'Pinned / roller', free: 'Free end' };
  let beam = { tab: 'reac', last: null };

  function renderBeam() {
    $('b-spans').innerHTML = B.spans.map((s, i) => `<tr>
      <td>${i + 1}</td>
      <td><input type="number" step="any" min="0" data-bs="${i}" data-f="L" value="${s.L}"></td>
      <td><input type="number" step="any" min="0" data-bs="${i}" data-f="EI" value="${s.EI}"></td>
      <td><input type="number" step="any" data-bs="${i}" data-f="w" value="${s.w}"></td>
      <td><input type="text" data-bs="${i}" data-f="pts" value="${esc(s.pts)}" placeholder="20@2, 10@4"></td>
      <td><button class="icon-btn" data-bdel="${i}" aria-label="Delete span">${del}</button></td></tr>`).join('');
    $('b-supports').innerHTML = B.supports.map((t, i) => `<tr><td>N${i}</td><td><select data-bsup="${i}">${Object.entries(BEAM_TYPES).map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${v}</option>`).join('')}</select></td></tr>`).join('');
  }
  $('b-spans').addEventListener('input', e => {
    const t = e.target; if (!t.dataset.bs) return;
    const s = B.spans[+t.dataset.bs], f = t.dataset.f;
    s[f] = f === 'pts' ? t.value : num(t.value);
  });
  $('b-spans').addEventListener('click', e => {
    const btn = e.target.closest('[data-bdel]'); if (!btn || B.spans.length === 1) return;
    const i = +btn.dataset.bdel;
    B.spans.splice(i, 1); B.supports.splice(i + 1, 1);
    renderBeam();
  });
  $('b-supports').addEventListener('change', e => { B.supports[+e.target.dataset.bsup] = e.target.value; });
  $('b-add-span').addEventListener('click', () => {
    B.spans.push({ L: 4, EI: 10000, w: 0, pts: '' }); B.supports.push('pinned'); renderBeam();
  });

  function parsePts(str) {
    if (!str || !str.trim()) return [];
    return str.split(',').map(t => t.trim()).filter(Boolean).map(tok => {
      const m = tok.match(/^(-?[\d.]+)\s*@\s*(-?[\d.]+)$/);
      if (!m) throw new Error(`Point load "${tok}" must look like P@a, e.g. 20@2.`);
      return { P: +m[1], a: +m[2] };
    });
  }

  const BW = 700, BPL = 64, BPR = 24;
  let beamGeom = null;

  function plotDiagram(res, key, top, H, color, gradId, downPositive, title, unit, xscale) {
    const vals = res.spans.flatMap(s => s[key]);
    const vmax = Math.max(1e-9, ...vals.map(v => Math.abs(v)));
    const yMid = top + H / 2;
    const scale = (H / 2 - 18) / vmax;
    const sign = downPositive ? 1 : -1;
    let pts = [], xc = BPL;
    res.spans.forEach(s => {
      s.xs.forEach((x, q) => pts.push([xc + x * xscale, yMid - sign * s[key][q] * scale]));
      xc += s.L * xscale;
    });
    const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    const area = line + ` L${pts[pts.length - 1][0].toFixed(1)},${yMid} L${pts[0][0].toFixed(1)},${yMid} Z`;
    const peak = vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    const pi = vals.indexOf(peak);
    let s = `<text x="${BPL}" y="${top + 12}" font-size="12.5" font-weight="650" fill="var(--text)">${title}</text>`;
    s += `<defs><linearGradient id="${gradId}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity=".03"/></linearGradient></defs>`;
    s += `<line x1="${BPL}" y1="${yMid}" x2="${BW - BPR}" y2="${yMid}" stroke="var(--border)" stroke-width="1.2"/>`;
    s += `<path d="${area}" fill="url(#${gradId})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>`;
    if (pi >= 0 && Math.abs(peak) > 1e-9) {
      const p = pts[pi];
      s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" fill="${color}"/>`;
      s += `<text x="${(p[0] + 8).toFixed(1)}" y="${(p[1] + (sign * peak >= 0 ? -8 : 14)).toFixed(1)}" font-size="12" font-weight="600" fill="var(--text)">${fmt(peak, 2)} ${unit}</text>`;
    }
    return s;
  }

  function drawBeam(res) {
    const totalL = res.spans.reduce((t, s) => t + s.L, 0);
    const xscale = (BW - BPL - BPR) / totalL;
    const beamY = 92;
    let out = '';
    // Load annotations and beam
    let xNode = BPL;
    const nodeX = [BPL];
    res.spans.forEach((s, k) => { xNode += s.L * xscale; nodeX.push(xNode); });
    res.spans.forEach((s, k) => {
      const x0 = nodeX[k], x1 = nodeX[k + 1];
      if (s.w) {
        out += `<rect x="${x0}" y="${beamY - 40}" width="${x1 - x0}" height="16" rx="5" fill="var(--brand)" opacity=".18"/>`;
        out += `<text x="${(x0 + x1) / 2}" y="${beamY - 28}" font-size="11.5" text-anchor="middle" fill="var(--brand)" font-weight="600">w = ${fmt(s.w, 1)} kN/m</text>`;
      }
      (s.pts || []).forEach(p => {
        const x = x0 + p.a * xscale;
        out += `<line x1="${x}" y1="${beamY - 40}" x2="${x}" y2="${beamY - 4}" stroke="var(--brand-2)" stroke-width="2.2" marker-end="url(#arrowB)"/>`;
        out += `<text x="${x + 5}" y="${beamY - 30}" font-size="11.5" font-weight="600" fill="var(--brand-2)">${fmt(p.P, 1)} kN</text>`;
      });
    });
    out = `<defs><marker id="arrowB" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--brand-2)"/></marker></defs>` + out;
    out += `<line x1="${BPL}" y1="${beamY}" x2="${BW - BPR}" y2="${beamY}" stroke="var(--text)" stroke-width="4" stroke-linecap="round"/>`;
    res.reactions.forEach((r, k) => {
      const x = nodeX[k];
      if (r.type === 'fixed') out += `<rect x="${x - 4}" y="${beamY - 18}" width="8" height="36" rx="2" fill="var(--brand)" opacity=".75"/>`;
      else if (r.type === 'pinned') out += `<polygon points="${x},${beamY + 3} ${x - 11},${beamY + 18} ${x + 11},${beamY + 18}" fill="var(--brand)" opacity=".75"/><line x1="${x - 14}" y1="${beamY + 20}" x2="${x + 14}" y2="${beamY + 20}" stroke="var(--muted)" stroke-width="2" stroke-linecap="round"/>`;
      out += `<circle cx="${x}" cy="${beamY}" r="4.5" fill="var(--surface)" stroke="var(--text)" stroke-width="2"/>`;
      out += `<text x="${x}" y="${beamY + 36}" font-size="11.5" text-anchor="middle" fill="var(--muted)">N${k}</text>`;
    });

    // Diagrams
    const H = 120;
    const shearTop = 150, momentTop = 300;
    out += plotDiagram(res, 'V', shearTop, H, 'var(--brand)', 'gV', false, 'Shear force V (kN)', 'kN', xscale);
    out += plotDiagram(res, 'M', momentTop, H, 'var(--brand-2)', 'gM', true, 'Bending moment M (kN·m)', 'kN·m', xscale);

    // Hover cursor
    out += `<g id="b-cursor" opacity="0" pointer-events="none"><line x1="0" y1="130" x2="0" y2="432" stroke="var(--text)" stroke-width="1" stroke-dasharray="4 4" opacity=".5"/></g>`;
    $('b-svg').innerHTML = out;
    beamGeom = { xscale, totalL, res };
  }

  // Hover readout on the beam diagrams
  $('b-svg').addEventListener('mousemove', e => {
    if (!beamGeom) return;
    const svg = $('b-svg'); const rect = svg.getBoundingClientRect();
    const vx = (e.clientX - rect.left) * (BW / rect.width);
    if (vx < BPL || vx > BW - BPR) { untip('b-tip'); $('b-cursor').setAttribute('opacity', 0); return; }
    const target = (vx - BPL) / beamGeom.xscale;
    let best = null, xo = 0;
    beamGeom.res.spans.forEach((s, k) => {
      s.xs.forEach((x, q) => {
        const X = xo + x;
        if (!best || Math.abs(X - target) < Math.abs(best.X - target)) best = { X, V: s.V[q], M: s.M[q], span: k + 1, x };
      });
      xo += s.L;
    });
    const cx = BPL + best.X * beamGeom.xscale;
    const cur = $('b-cursor');
    cur.querySelector('line').setAttribute('x1', cx); cur.querySelector('line').setAttribute('x2', cx);
    cur.setAttribute('opacity', 1);
    tip('b-tip', (cx / BW) * 100, 4, `Span ${best.span} · x = ${fmt(best.x, 2)} m<br>V = ${fmt(best.V, 2)} kN · M = ${fmt(best.M, 2)} kN·m`);
  });
  $('b-svg').addEventListener('mouseleave', () => { untip('b-tip'); $('b-cursor').setAttribute('opacity', 0); });

  function renderBeamResults() {
    const box = $('b-results');
    const last = beam.last;
    if (!last) { box.innerHTML = `<div class="empty">${icon('beam')}<div>Analyse the beam to see support reactions, span end moments and the method.</div></div>`; return; }
    const r = last.result;
    if (beam.tab === 'reac') {
      box.innerHTML = `<div class="result-body">
        <div class="kpis">
          <div class="kpi"><span>Max |M|</span><b>${fmt(r.maxM.value)} kN·m</b><small>at ${fmt(r.maxM.x, 2)} m, span ${r.maxM.span + 1}</small></div>
          <div class="kpi"><span>Max |V|</span><b>${fmt(r.maxV.value)} kN</b><small>at ${fmt(r.maxV.x, 2)} m, span ${r.maxV.span + 1}</small></div>
          <div class="kpi"><span>Total load</span><b>${fmt(r.equilibrium.totalLoad)} kN</b><small>ΣR = ${fmt(r.equilibrium.sumR)} kN</small></div>
        </div>
        <div class="table-wrap"><table class="res-table"><thead><tr><th>Node</th><th>Type</th><th class="num">Ry (kN)</th><th class="num">M (kN·m)</th><th class="num">θ (rad)</th></tr></thead><tbody>
          ${r.reactions.map(x => `<tr><td>N${x.node}</td><td>${BEAM_TYPES[x.type]}</td><td class="num">${fmt(x.Ry)}</td><td class="num">${fmt(x.moment)}</td><td class="num">${fmt(x.theta, 5)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="hint">ΣR − ΣW = ${fmt(r.equilibrium.difference, 6)} kN ${Math.abs(r.equilibrium.difference) < 1e-6 ? '<span class="badge ok">balanced</span>' : '<span class="badge bad">check</span>'}</p>
      </div>`;
    } else if (beam.tab === 'ends') {
      box.innerHTML = `<div class="result-body table-wrap"><table class="res-table"><thead><tr><th>Span</th><th class="num">M_left (kN·m)</th><th class="num">M_right (kN·m)</th></tr></thead><tbody>
        ${r.endMoments.map((e, i) => `<tr><td>Span ${i + 1}</td><td class="num">${fmt(e.left)}</td><td class="num">${fmt(e.right)}</td></tr>`).join('')}
      </tbody></table><p class="hint">End moments are clockwise-positive on the member.</p></div>`;
    } else {
      box.innerHTML = `<div class="result-body"><ol class="steps">${r.steps.map(s => `<li><span>${esc(s)}</span></li>`).join('')}
        <li><span>Slope-deflection per span: <span class="formula">M_ij = (2EI/L)(2θi + θj) + FEM_ij</span>, <span class="formula">M_ji = (2EI/L)(2θj + θi) + FEM_ji</span>. No settlement or sway is assumed.</span></li></ol></div>`;
    }
  }
  bindSeg('b-seg', p => { beam.tab = p; renderBeamResults(); });

  function runBeam() {
    try {
      const spans = B.spans.map((s, i) => {
        if (!(s.L > 0)) throw new Error(`Span ${i + 1} must have a positive length.`);
        if (!(s.EI > 0)) throw new Error(`Span ${i + 1} must have a positive EI.`);
        return { L: num(s.L), EI: num(s.EI), w: num(s.w) || 0, pts: parsePts(s.pts) };
      });
      const t0 = performance.now();
      const result = S.solveBeam({ supports: B.supports.slice(), spans });
      const ms = (performance.now() - t0).toFixed(1);
      beam.last = { result };
      drawBeam(result);
      $('b-status').className = 'badge ok'; $('b-status').textContent = 'Analysed';
      renderBeamResults();
      toast('ok', 'Beam analysed', `${spans.length} span(s) solved in ${ms} ms`);
    } catch (e) {
      beam.last = null;
      $('b-status').className = 'badge bad'; $('b-status').textContent = 'Error';
      $('b-results').innerHTML = `<div class="empty">${icon('alert')}<div>${esc(e.message)}</div></div>`;
      toast('err', 'Could not analyse the beam', e.message);
    }
  }
  $('b-solve').addEventListener('click', runBeam);

  $('b-example').addEventListener('click', () => {
    B.supports = ['pinned', 'pinned', 'pinned'];
    B.spans = [{ L: 5, EI: 10000, w: 10, pts: '' }, { L: 5, EI: 10000, w: 10, pts: '' }];
    renderBeam(); runBeam();
  });

  // =====================================================
  // DESIGN
  // =====================================================
  function kpiHTML(items) {
    return `<div class="kpis">${items.map(i => `<div class="kpi"><span>${i.label}</span><b>${i.value}</b></div>`).join('')}</div>`;
  }
  function setDesign(id, title, iconName, body, ok) {
    $(id).innerHTML = `<div class="card-head"><h3>${icon(iconName)}${title}</h3>${ok === undefined ? '' : `<span class="badge ${ok ? 'ok' : 'bad'}">${ok ? 'PASS' : 'FAIL'}</span>`}</div>${body}`;
  }
  $('d-check').addEventListener('click', () => {
    try {
      const c = S.checkMember({ N: num($('d-N').value), A: num($('d-A').value), fy: num($('d-fy').value), KL: num($('d-KL').value), r: num($('d-r').value) });
      setDesign('d-result', 'Member check', 'truss',
        kpiHTML([
          { label: 'Demand |N|', value: `${fmt(c.demand, 1)} kN` },
          { label: 'Capacity φRn', value: `${fmt(c.capacity, 1)} kN` },
          { label: 'Utilisation', value: fmt(c.ratio, 2) },
        ]) +
        `<p class="hint">${c.type === 'tension' ? 'Tension yielding governs.' : 'Compression buckling governs.'}</p>
        <table class="res-table"><tbody>
          ${c.type === 'tension'
            ? `<tr><td>Tension yield, Tn = fy·A</td><td class="num">${fmt(c.Tn, 1)} kN</td></tr>`
            : `<tr><td>Slenderness λ = KL/r</td><td class="num">${fmt(c.lambda, 1)}</td></tr>
               <tr><td>Elastic buckling stress Fe</td><td class="num">${fmt(c.Fe, 1)} MPa</td></tr>
               <tr><td>Critical stress Fcr</td><td class="num">${fmt(c.Fcr, 1)} MPa</td></tr>
               <tr><td>Compressive strength Pn = Fcr·A</td><td class="num">${fmt(c.Pn, 1)} kN</td></tr>`}
          <tr><td>Resistance factor φ</td><td class="num">${c.phi}</td></tr>
        </tbody></table>`, c.ok);
      toast(c.ok ? 'ok' : 'err', c.ok ? 'Member passes' : 'Member fails', `Utilisation ${fmt(c.ratio, 2)}`);
    } catch (e) { setDesign('d-result', 'Member check', 'alert', `<div class="empty">${esc(e.message)}</div>`); toast('err', 'Check failed', e.message); }
  });
  $('f-check').addEventListener('click', () => {
    try {
      const c = S.checkBeam({ M: num($('f-M').value), Z: num($('f-Z').value), fy: num($('f-fy').value) });
      setDesign('f-result', 'Beam flexure check', 'beam',
        kpiHTML([
          { label: 'Demand |M|', value: `${fmt(c.demand, 1)} kN·m` },
          { label: 'Capacity φMn', value: `${fmt(c.capacity, 1)} kN·m` },
          { label: 'Utilisation', value: fmt(c.ratio, 2) },
        ]) + `<p class="hint">Mn = fy·Z = ${fmt(c.Mn, 1)} kN·m, φ = ${c.phi}.</p>`, c.ok);
      toast(c.ok ? 'ok' : 'err', c.ok ? 'Beam passes' : 'Beam fails', `Utilisation ${fmt(c.ratio, 2)}`);
    } catch (e) { setDesign('f-result', 'Beam flexure check', 'alert', `<div class="empty">${esc(e.message)}</div>`); toast('err', 'Check failed', e.message); }
  });

  // ---------- Start ----------
  T.nodes = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }];
  T.members = [{ i: 0, j: 1, A: 0.001 }, { i: 0, j: 2, A: 0.001 }, { i: 1, j: 2, A: 0.001 }];
  T.supports = [{ node: 0, type: 'pin' }, { node: 1, type: 'roller_y' }];
  T.loads = [{ node: 2, fx: 0, fy: -10 }];
  renderTruss(); runTruss();
  renderBeam(); runBeam();
  // Design views start with the intro cards
  $('d-result').innerHTML = `<div class="empty">${icon('design')}<div>Enter a member and press <b>Check member</b>.</div></div>`;
  $('f-result').innerHTML = `<div class="empty">${icon('beam')}<div>Enter a beam section and press <b>Check beam</b>.</div></div>`;
})();
