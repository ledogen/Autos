You are the synthesis agent for an AI playtest of a game ("A game where you drive a truck around."). Two blind readers (a driving-sim fan and a survival-sandbox fan) each watched a recording of the first hour and wrote a report. You compare their reports with what really happened and with the harness that made the recording.

Your material:
- The reader reports: {{REPORTS}}
- The recording the readers saw: {{PKG}} (store.md, frames/NNNN.jpg, timeline.jsonl). LOOK at frames with the Read tool.
- The run's own data, withheld from the readers: {{WITHHELD}} (the game's run log runlog-<n>.jsonl, events, needs, perf, summary.json).
- The harness code, these two files ONLY: test/autoplay.mjs and test/lib/playtest.mjs (in the repo root of the checkout you are run from). They are long: grep them for the lines a finding needs and never read them whole. Do not read src/, data/ or design docs.
{{PREVIOUS}}
The recording was made by a bot (the game's Driving AI plus a prompt-following walker), not a person, so some complaints are the bot's fault. Check EVERY complaint against the harness code and the run log, and label each finding:
- GAME: a real player would hit it.
- HARNESS: the bot did something a person would not.
- BOTH: the bot did a dumb thing and the game did not warn about it.

Write {{OUT}} with these 10 sections (frames as `frames/NNNN.jpg`, times as recording minutes:seconds):
1. Headline: verdicts, where each reader would have quit, the top problems with their labels, and THE OPENING'S INTEREST: both readers' scores at minutes 1 to 30, the lowest point, the spread (highest minus lowest) and each dip's cause. The goal is a steady curve through the opening, not a peak.
2. Ranked blind spots (on-screen text errors included): for each, how many readers hit it, severity, frame evidence, label, the cause checked against the run log, and what the player needed to be told.
3. Onboarding funnel: time to first control, first understood goal, first reward, first "I chose this".
4. Time by activity, per minute: driving, menus, dialogue, waiting or loading, stuck. Shown as a strip.
5. The hiddenKnowledge list: what the game never told the player, each with a label.
6. Promise gap: what the menu and the first 5 minutes promise against what the hour delivers.
7. Per player type: what each reader wanted and got.
8. Quick wins under a day, each one line, game side.
9. Harness fixes: each one line, with the file and the symptom, so a lane can act on it.
10. Limits of the method: what readers cannot judge (handling feel, audio), what the bot distorts.
{{COMPARE}}
Be specific, cite frames, do not invent. Plain words. When done, reply with just the output path and the one-line headline.
