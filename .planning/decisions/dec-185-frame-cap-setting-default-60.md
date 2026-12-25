---
id: DEC-185
status: standing
decided: 2026-11-14
area: perf
governs: PERF-48, PERF-63, src/frame-cap.js, src/main.js, src/settings.js, frame cap, frame rate, fps, requestAnimationFrame
supersedes:
---
# DEC-185: A frame-rate cap setting, 60 / 30 / display rate, default 60

**Ruling.** "yes, default 60" — to "a setting with 60 / 30 / display rate, default 60".

**Amended 2026-12-25** (PERF-63). The owner: "Another option to weight is only allowing 60,90 and 120 fps framerates in settings". What the setting means now: the number picks the nearest EVEN rate the screen can show, one frame every N refreshes with N = round(display rate / setting), and the settings row shows that real rate (60 on a 165 Hz screen draws every 3rd refresh and reads "55 fps"; on 144 Hz, "72 fps"). The even-divisor reading of his words is the agent's, because 60, 90 and 120 cannot be paced evenly on 144 or 165 Hz; it awaits his word. The list itself (60 / 30 / 90 / 120 / display rate, default 60) is unchanged. Approved by the owner the same day: "Yes merge. Basically we want to do the most robust and simplest thing that is likely to work on the most machines regarding framerate". Built to that: where the callbacks have no steady beat (a machine that cannot keep up, a full screen timed by a second display) there is no even rate to pick, and the setting is the plain rate kept on average, as before.

**Why.** `requestAnimationFrame` runs at the display's rate, so a 120 Hz screen renders 120 frames a second: about twice the render CPU and GPU for frames the fixed 60 Hz physics never fills.

**Replaces.** Nothing (uncapped rendering at the display rate).

**Source.** Owner, answering PERF-48 lever 5 on the tracker, 2026-11-14. Owner's words. Only rendering is capped; physics stays on the fixed-timestep accumulator.
