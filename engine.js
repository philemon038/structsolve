/*
 * StructSolve engine: pure calculation core (no DOM).
 * Units: kN, m, kN·m. E in kN/m² (steel 2.0e8), A in m², EI in kN·m².
 * Sign conventions:
 *   Truss: tension positive.
 *   Beam: loads positive downward. Slope-deflection end moments are clockwise-positive.
 *         Bending moment diagram is sagging-positive.
 */
(function (root) {
  'use strict';

  // ---------- Linear algebra ----------
  function solveLinear(A, b) {
    const n = b.length;
    let scale = 0;
    for (const row of A) for (const v of row) scale = Math.max(scale, Math.abs(v));
    const tol = Math.max(scale, 1) * 1e-10;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < tol) {
        throw new Error('The system is singular: the structure is unstable or not fully restrained.');
      }
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = c + 1; r < n; r++) {
        const f = M[r][c] / M[c][c];
        if (f === 0) continue;
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = M[r][n];
      for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
      x[r] = s / M[r][r];
    }
    return x;
  }

  // ---------- 2D truss: direct stiffness method ----------
  // model = { nodes:[{x,y}], members:[{i,j,E,A}], supports:[{node,rx,ry}], loads:[{node,fx,fy}] }
  function solveTruss(model) {
    const n = model.nodes.length;
    const nd = 2 * n;
    if (n < 2) throw new Error('A truss needs at least two nodes.');
    if (!model.members.length) throw new Error('Add at least one member.');
    const K = Array.from({ length: nd }, () => new Array(nd).fill(0));
    const steps = [];

    const members = model.members.map((m, idx) => {
      const a = model.nodes[m.i], b = model.nodes[m.j];
      if (!a || !b || m.i === m.j) throw new Error(`Member ${idx + 1} is not connected to two different nodes.`);
      const dx = b.x - a.x, dy = b.y - a.y;
      const L = Math.hypot(dx, dy);
      if (L < 1e-9) throw new Error(`Member ${idx + 1} has zero length.`);
      const c = dx / L, s = dy / L;
      const k = (m.E * m.A) / L;
      const dof = [2 * m.i, 2 * m.i + 1, 2 * m.j, 2 * m.j + 1];
      const kl = [
        [c * c, c * s, -c * c, -c * s],
        [c * s, s * s, -c * s, -s * s],
        [-c * c, -c * s, c * c, c * s],
        [-c * s, -s * s, c * s, s * s],
      ];
      for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) K[dof[r]][dof[q]] += k * kl[r][q];
      return { ...m, id: idx + 1, L, c, s, k, dof };
    });
    steps.push(`Element stiffness: k = EA/L · [c², cs, −c², −cs; …] for each of ${members.length} members.`);

    const F = new Array(nd).fill(0);
    for (const ld of model.loads || []) {
      F[2 * ld.node] += ld.fx || 0;
      F[2 * ld.node + 1] += ld.fy || 0;
    }
    const restrained = new Array(nd).fill(false);
    for (const sp of model.supports || []) {
      if (sp.rx) restrained[2 * sp.node] = true;
      if (sp.ry) restrained[2 * sp.node + 1] = true;
    }
    const free = [];
    for (let d = 0; d < nd; d++) if (!restrained[d]) free.push(d);
    steps.push(`Degrees of freedom: ${nd} total, ${restrained.filter(Boolean).length} restrained, ${free.length} free.`);

    const Kff = free.map(r => free.map(c => K[r][c]));
    const Ff = free.map(d => F[d]);
    const uf = free.length ? solveLinear(Kff, Ff) : [];
    steps.push('Solved [K_ff]{u_f} = {F_f} for the free nodal displacements.');

    const u = new Array(nd).fill(0);
    free.forEach((d, k) => (u[d] = uf[k]));

    const reactionsByDof = {};
    for (let d = 0; d < nd; d++) {
      if (!restrained[d]) continue;
      let s = -F[d];
      for (let q = 0; q < nd; q++) s += K[d][q] * u[q];
      reactionsByDof[d] = s;
    }
    steps.push('Reactions: {R} = [K]{u} − {F} on the restrained degrees of freedom.');

    const reactions = (model.supports || []).map(sp => ({
      node: sp.node,
      Rx: sp.rx ? reactionsByDof[2 * sp.node] : 0,
      Ry: sp.ry ? reactionsByDof[2 * sp.node + 1] : 0,
    }));

    const memberResults = members.map(m => {
      const delta = (u[m.dof[2]] - u[m.dof[0]]) * m.c + (u[m.dof[3]] - u[m.dof[1]]) * m.s;
      const N = (m.E * m.A / m.L) * delta;
      return { id: m.id, i: m.i, j: m.j, L: m.L, N, state: Math.abs(N) < 1e-9 ? 'zero' : N > 0 ? 'tension' : 'compression' };
    });
    steps.push('Member axial force: N = (EA/L)·δ, where δ is the change in length (tension positive).');

    // Equilibrium check
    let sumFx = 0, sumFy = 0;
    for (const r of reactions) { sumFx += r.Rx; sumFy += r.Ry; }
    for (const ld of model.loads || []) { sumFx += ld.fx || 0; sumFy += ld.fy || 0; }

    return {
      displacements: model.nodes.map((_, i) => ({ node: i, ux: u[2 * i], uy: u[2 * i + 1] })),
      reactions,
      members: memberResults,
      equilibrium: { sumFx, sumFy },
      steps,
    };
  }

  // ---------- Continuous beam: slope-deflection method ----------
  // model = {
  //   supports: ['fixed'|'pinned'|'free', ...]   (length = spans + 1; 'pinned' and 'free' both have zero moment at the end)
  //   spans: [{ L, EI, w (udl, kN/m, downward +), pts:[{P, a}] (point loads, kN downward, a from left end) }]
  // }
  function solveBeam(model) {
    const spans = model.spans;
    const N = spans.length;
    if (!N) throw new Error('Add at least one span.');
    const sup = model.supports;
    if (!sup || sup.length !== N + 1) throw new Error('Supports must be given for every node (spans + 1).');
    const steps = [];

    const fem = spans.map(sp => {
      const L = sp.L, w = sp.w || 0;
      let fl = -(w * L * L) / 12, fr = (w * L * L) / 12;
      for (const p of sp.pts || []) {
        const a = p.a, b = L - a;
        fl += -(p.P * a * b * b) / (L * L);
        fr += (p.P * a * a * b) / (L * L);
      }
      return { fl, fr };
    });
    steps.push('Fixed-end moments (clockwise positive): FEM_ij = −wL²/12 − Pab²/L², FEM_ji = +wL²/12 + Pa²b/L².');

    // Unknowns: rotation at each node that is not fixed
    const unknownNodes = [];
    for (let k = 0; k <= N; k++) if (sup[k] !== 'fixed') unknownNodes.push(k);
    const idxOf = {};
    unknownNodes.forEach((k, i) => (idxOf[k] = i));

    // End moment at node k from the span touching it, given theta vector (object node->theta)
    function endMoments(theta) {
      const Ms = spans.map((sp, s) => {
        const kk = (2 * sp.EI) / sp.L;
        const tl = theta[s], tr = theta[s + 1];
        return {
          ML: kk * (2 * tl + tr) + fem[s].fl,
          MR: kk * (2 * tr + tl) + fem[s].fr,
        };
      });
      return Ms;
    }
    function residual(thetaVec) {
      const theta = new Array(N + 1).fill(0);
      unknownNodes.forEach((k, i) => (theta[k] = thetaVec[i]));
      const Ms = endMoments(theta);
      return unknownNodes.map(k => {
        let sum = 0;
        if (k < N) sum += Ms[k].ML;          // span to the right: this node is its left end
        if (k > 0) sum += Ms[k - 1].MR;      // span to the left: this node is its right end
        return sum;
      });
    }

    const zero = new Array(unknownNodes.length).fill(0);
    const r0 = residual(zero);
    const A = unknownNodes.map(() => new Array(unknownNodes.length).fill(0));
    for (let j = 0; j < unknownNodes.length; j++) {
      const e = zero.slice();
      e[j] = 1;
      const rj = residual(e);
      for (let i = 0; i < unknownNodes.length; i++) A[i][j] = rj[i] - r0[i];
    }
    const thetaVec = unknownNodes.length ? solveLinear(A, r0.map(v => -v)) : [];
    steps.push('Joint equilibrium: Σ(end moments at each unrestrained joint) = 0. Solved for the joint rotations θ.');

    const theta = new Array(N + 1).fill(0);
    unknownNodes.forEach((k, i) => (theta[k] = thetaVec[i]));
    const Mend = endMoments(theta);

    // Span statics: reactions, bending moment and shear diagrams
    const spanResults = spans.map((sp, s) => {
      const L = sp.L, w = sp.w || 0;
      const Mi = Mend[s].ML, Mj = Mend[s].MR;
      const W = w * L + (sp.pts || []).reduce((t, p) => t + p.P, 0);
      const Wx = w * L * L / 2 + (sp.pts || []).reduce((t, p) => t + p.P * p.a, 0);
      const Rj = (Wx + Mi + Mj) / L;
      const Ri = W - Rj;
      const n = 60;
      const xs = [], Vs = [], Ms2 = [];
      for (let q = 0; q <= n; q++) {
        const x = (L * q) / n;
        let V = Ri - w * x;
        let M = Ri * x - (w * x * x) / 2 + Mi;
        for (const p of sp.pts || []) {
          if (x > p.a) { V -= p.P; M -= p.P * (x - p.a); }
        }
        xs.push(x); Vs.push(V); Ms2.push(M);
      }
      return { L, Mleft: Mi, Mright: Mj, Rleft: Ri, Rright: Rj, xs, V: Vs, M: Ms2 };
    });
    steps.push('Span statics: R_right = (ΣWx + M_left + M_right)/L, R_left = ΣW − R_right; M(x) = R_left·x − wx²/2 − Σ P(x−a) + M_left.');

    // Support reactions and support moments (sagging convention: hogging negative)
    const reactions = [];
    for (let k = 0; k <= N; k++) {
      const Ry = (k > 0 ? spanResults[k - 1].Rright : 0) + (k < N ? spanResults[k].Rleft : 0);
      let Mk = 0;
      if (k > 0) Mk = -spanResults[k - 1].Mright; // sagging at the right end of the left span
      else if (k < N) Mk = spanResults[0].Mleft;
      reactions.push({ node: k, type: sup[k], Ry, moment: Mk, theta: theta[k] });
    }
    const totalLoad = spans.reduce((t, sp) => t + sp.w * sp.L + (sp.pts || []).reduce((a, p) => a + p.P, 0), 0);
    const sumR = reactions.reduce((t, r) => t + r.Ry, 0);

    let maxM = { value: 0, x: 0, span: 0 }, maxV = { value: 0, x: 0, span: 0 };
    spanResults.forEach((sr, s) => {
      sr.M.forEach((m, q) => { if (Math.abs(m) > Math.abs(maxM.value)) maxM = { value: m, x: sr.xs[q], span: s }; });
      sr.V.forEach((v, q) => { if (Math.abs(v) > Math.abs(maxV.value)) maxV = { value: v, x: sr.xs[q], span: s }; });
    });

    return {
      theta,
      spans: spanResults.map((sr, s) => ({ ...sr, spanIndex: s })),
      endMoments: spanResults.map((sr) => ({ left: sr.Mleft, right: sr.Mright })),
      reactions,
      maxM,
      maxV,
      equilibrium: { totalLoad, sumR, difference: sumR - totalLoad },
      steps,
    };
  }

  // ---------- Design checks (steel, AISC-style, SI units) ----------
  // Member axial design. A in cm², r in mm, KL in m, fy & E in MPa. Returns capacities in kN.
  function checkMember({ N, A, fy, KL, r, E = 200000 }) {
    const phiT = 0.9, phiC = 0.9;
    const Tn = fy * A / 10;                       // kN (yielding of gross area)
    const lambda = (KL * 1000) / r;
    const Fe = (Math.PI ** 2 * E) / (lambda * lambda);
    const limit = 4.71 * Math.sqrt(E / fy);
    const Fcr = lambda <= limit ? fy * Math.pow(0.658, fy / Fe) : 0.877 * Fe;
    const Pn = (Fcr * A) / 10;
    const isTension = N >= 0;
    const capacity = isTension ? phiT * Tn : phiC * Pn;
    const demand = Math.abs(N);
    return {
      type: isTension ? 'tension' : 'compression',
      lambda, Fe, Fcr, Tn, Pn, phi: isTension ? phiT : phiC,
      capacity, demand,
      ratio: capacity > 0 ? demand / capacity : Infinity,
      ok: demand <= capacity,
    };
  }

  // Beam flexural check. Z in cm³, fy in MPa, M in kN·m (lateral bracing assumed).
  function checkBeam({ M, Z, fy }) {
    const phi = 0.9;
    const Mn = (fy * Z) / 1000; // kN·m
    const capacity = phi * Mn;
    const demand = Math.abs(M);
    return { Mn, phi, capacity, demand, ratio: capacity > 0 ? demand / capacity : Infinity, ok: demand <= capacity };
  }

  const api = { solveLinear, solveTruss, solveBeam, checkMember, checkBeam };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.StructSolve = api;
})(typeof window !== 'undefined' ? window : globalThis);
