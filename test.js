const { solveTruss, solveBeam, checkMember } = require('./engine.js');

let pass = 0, fail = 0;
function near(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)); }
function check(name, cond, info = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, info); }
}

// 1. Triangular truss: pin at (0,0), roller at (4,0), 10 kN down at apex (2,3)
{
  const E = 2e8, A = 0.001;
  const r = solveTruss({
    nodes: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }],
    members: [{ i: 0, j: 1, E, A }, { i: 0, j: 2, E, A }, { i: 1, j: 2, E, A }],
    supports: [{ node: 0, rx: true, ry: true }, { node: 1, rx: false, ry: true }],
    loads: [{ node: 2, fx: 0, fy: -10 }],
  });
  const R0 = r.reactions.find(x => x.node === 0), R1 = r.reactions.find(x => x.node === 1);
  check('truss R0y = 5', near(R0.Ry, 5), R0.Ry);
  check('truss R1y = 5', near(R1.Ry, 5), R1.Ry);
  check('truss R0x = 0', near(R0.Rx, 0, 1e-6) || Math.abs(R0.Rx) < 1e-9, R0.Rx);
  check('truss equilibrium', Math.abs(r.equilibrium.sumFy) < 1e-6 && Math.abs(r.equilibrium.sumFx) < 1e-6);
  const C = 10 * Math.sqrt(13) / 6;
  check('bottom chord = +3.333 (tension)', near(r.members[0].N, 10 / 3), r.members[0].N);
  check('diagonal 0-2 = -6.009 (compression)', near(r.members[1].N, -C), r.members[1].N);
  check('diagonal 1-2 = -6.009 (compression)', near(r.members[2].N, -C), r.members[2].N);
}

// 1b. Unstable truss should throw
{
  let threw = false;
  try {
    solveTruss({
      nodes: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }],
      members: [{ i: 0, j: 1, E: 1, A: 1 }, { i: 0, j: 2, E: 1, A: 1 }],
      supports: [{ node: 0, rx: true, ry: true }, { node: 1, rx: false, ry: true }],
      loads: [{ node: 2, fx: 0, fy: -10 }],
    });
  } catch (e) { threw = true; }
  check('unstable truss raises error', threw);
}

// 2. Fixed-fixed single span, UDL: M = wL²/12, R = wL/2
{
  const r = solveBeam({
    supports: ['fixed', 'fixed'],
    spans: [{ L: 6, EI: 1000, w: 12, pts: [] }],
  });
  check('fixed-fixed M_left = -36', near(r.endMoments[0].left, -36), r.endMoments[0].left);
  check('fixed-fixed M_right = +36', near(r.endMoments[0].right, 36), r.endMoments[0].right);
  check('fixed-fixed R = 36 each', near(r.reactions[0].Ry, 36) && near(r.reactions[1].Ry, 36));
  check('fixed-fixed rotations zero', r.theta[0] === 0 && r.theta[1] === 0);
  check('fixed-fixed midspan sag = wL²/24 = 18', near(r.spans[0].M[30], 18), r.spans[0].M[30]);
}

// 3. Two equal pinned-pinned-pinned spans, UDL: support M = wL²/8, R_end = 3wL/8, R_mid = 5wL/4
{
  const r = solveBeam({
    supports: ['pinned', 'pinned', 'pinned'],
    spans: [{ L: 5, EI: 1000, w: 10, pts: [] }, { L: 5, EI: 1000, w: 10, pts: [] }],
  });
  check('two-span interior M = -31.25', near(r.reactions[1].moment, -31.25), r.reactions[1].moment);
  check('two-span end R = 18.75', near(r.reactions[0].Ry, 18.75), r.reactions[0].Ry);
  check('two-span centre R = 62.5', near(r.reactions[1].Ry, 62.5), r.reactions[1].Ry);
  check('two-span end moments zero', near(r.endMoments[0].left, 0) && near(r.endMoments[1].right, 0));
  check('two-span equilibrium', Math.abs(r.equilibrium.difference) < 1e-6, r.equilibrium.difference);
}

// 4. Simply supported span, midpoint point load: M_max = PL/4
{
  const r = solveBeam({
    supports: ['pinned', 'pinned'],
    spans: [{ L: 4, EI: 1000, w: 0, pts: [{ P: 20, a: 2 }] }],
  });
  check('SS point load Mmax = 20', near(r.maxM.value, 20), r.maxM.value);
  check('SS point load R = 10 each', near(r.reactions[0].Ry, 10) && near(r.reactions[1].Ry, 10));
}

// 5. Design: a 20 cm², r=50 mm, KL=3 m, fy=250 member in compression and tension
{
  const c = checkMember({ N: -100, A: 20, fy: 250, KL: 3, r: 50 });
  check('member compression check runs', c.type === 'compression' && c.capacity > 0, JSON.stringify(c));
  const t = checkMember({ N: 100, A: 20, fy: 250, KL: 3, r: 50 });
  check('member tension capacity = 0.9*250*20/10 = 450', near(t.capacity, 450), t.capacity);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
