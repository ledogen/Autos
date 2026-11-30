// test/drive-ai-manual.mjs — BUG-240 gate: the driving AI (src/autopilot.js) drives the MANUAL. test/drive-ai-soak.mjs in
// its manual-gate mode (it sees it is run as this file): a 2 km drive on the real physics and world on pinned random seed
// 220671609 (drive-ai-manual-2.mjs has the second seed, INFRA-19), on the automatic and on the M5OD-R1 manual with the
// clutch assistant off (the AI's own clutch foot alone). Each must finish with no trouble, no reseat, no stall, no
// missed shift, and the manual's mean speed within 10 % of the automatic's on the same road.
import './drive-ai-soak.mjs'
