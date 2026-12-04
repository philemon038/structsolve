# StructSolve

Interactive structural analysis web app (no install needed).

- **2D truss analysis**: direct stiffness method; reactions, member forces, equilibrium check.
- **Continuous beams**: slope-deflection method; end moments, shear and bending-moment diagrams.
- **Design checks**: steel member (tension / AISC-style compression) and beam flexure.

Open `index.html` in a browser. Run the engine tests with `node test.js`.

Limitations: no sway frames, no support settlement. Design checks are a teaching aid; verify against your course's design code.
