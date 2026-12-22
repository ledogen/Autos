# Audio credits

- `engine/*` engine loops, crank takes and `muffler-stock.flac`: rendered with **engine-sim** v0.1.11a by
  AngeTheGreat (Ange Yaghi), MIT licence (Copyright 2022). Bake notes: `src/engine/NOTES.md`.
- `engine/keyoff.flac`, `engine/starter-*.flac`, `pump/`, `strap/`, `glug/`, `bump/`, `handbrake/`, `hits/`,
  `shop/impact-*`, `shop/air-ratchet-*`: the owner's own recordings (Zoom H1n field session, 2026-11-29), cut
  and layered for FEAT-344. The `hits/` and `bump/` takes are layered with the Sonniss files below.

## Sonniss #GameAudioGDC bundles

Files listed below come from the free Sonniss GDC bundles (https://sonniss.com/gameaudiogdc/), used under
the Sonniss bundle licence: royalty-free use and modification in this game, no attribution required. They
remain the property of their recordists and are NOT covered by this repo's CC BY-NC licence (see
`LICENSE`): they may not be reused, sold or redistributed on their own ("as they come"), and may not be
used to train AI. Never put one in a store item. DEC-209. Each line: our file ← bundle year, publisher -
pack, original file name.

- `hits/*` (layers): GDC Game Audio Bundle 3of5, Mechanical Wave - Undoing-Computer, "Hit Impact Hard Metal Scrap Debris_UC 01"
- `hits/*` (layers): GDC 2020 Part 5of14, PMSFX - Rocky Impacts, "PM_RI_Source_53 Rocks Impact Hit Single Stone"
- `hits/*` (layers): GDC 2017 Part 5of9, Mindful Audio - Elements - Ice, "thick ice hits impacts debris bright 03"
- `shop/miter-saw-1.flac`: GDC 2020 Part14of14, Wav Junction Sound Effects - Power Tools, "0008_Miter_Chop_Saw_2"
- `shop/change-tyre-1.flac`: GDC 2016 Part 1of6, Chupapsound - Megane RS Sport car, "change tyre 2"
- `shop/socket-wrench-1.flac`: GDC 2019 Part 2of8, Cfry - Hand Tools, "socket wrench 5"
- `shop/air-blow-gun-1.flac`: GDC 2017 Part 4of9, Fascinated Sound - Scene Shop Tool Box, "Compressed Air 06 Hiss and Spurt"

FEAT-345 (DEC-571), first second and trims noted:
- `money/paid.flac`: GDC 2019 Part 5of8, Shapeforms - The Mint, "Coins_Drop_Carpet_06"
- `money/paying.flac`: GDC 2018 Part 3of8, Effectsworks - COINAGE, "Coin_Wood_Table_Singles_Drop_Spin_Takes_5" (trim)
- `money/rank-missed.flac`: GDC 2017 Part 4of9, Griffin Sound Design - Mugs, "MUG_Tile_Floor_Drop_and_Break" (first second)
- `ambience/birds-1.flac`, `birds-2.flac`: GDC 2016 Part 2of6, Mindful Audio - Woodland Atmosphere, "MAFX001 dew drops wind birds woodpecker", "MAFX001 soft wind chaffinch wren bees" (loops)
- `ambience/camp-zip.flac`: GDC 2016 Part 2of6, Mindful Audio - Elements - Zippers, "MAFX002 Wool Coat metal zipper - fast zips" (trim)
- `ambience/campfire.flac`: GDC 2018 Part 6of8, The Sound Keeper - Small Fire, "sm-fire-firewood-small-03-DPAmono" (loop)
- `ambience/jobsite.flac`: GDC 2020 Part14of14, Wav Junction Sound Effects - Tools, "0005_Hammer_on_Wood"
- `ambience/stream-far.flac`, `stream-near.flac`: GDC Game Audio Bundle 4of5, Sound Ex Machina - Water Flow, "Rapid small river flow (close perspective) 02", "Calm small river flow (close perspective) 01" (loops)

FEAT-398 round 3 (DEC-723), tyre squeal loops, all GDC 2018 Part 5of8, Pole Position - Skids & Screeches Tarmac (mono 32 kHz, spans joined and loop-crossfaded by `tools/audio-proto/squeal-r3-cut.mjs`):
- `tire/breakaway.flac`: "Skids_Tarmac_t3_exterior_skidding_wet_tires_CSS5_handheld", 0.9-3.6 s + 6.3-9.0 s + 12.3-14.6 s (three breakaway chirps with their tails)
- `tire/slide.flac`: "Skids_Tarmac_t4_exterior_skidding_in_circles_MKH8060_stand", 20.5-27 s (steady scrub)
- `tire/squeal.flac`: same take, 108-114 s (tonal squeal)

FEAT-379 (rock slides; cuts: wip/audio/rock-slide/cut.sh, mono 44.1 kHz FLAC):
- `rockslide/bed.flac`, `bed-boss.flac` (the boss bed under a 350 Hz lowpass of the thunder tail): GDC 2018 Part 5of8, Soundrangers - Foley Elements Rocks, Dirt And Stone, "rockslide_02" (1.0-4.3 s, looped); boss bed adds Soundrangers - Thunder, "thunder_mountainous_big_crack_02" (6.0-9.7 s)
- `rockslide/impact-1..4.flac`: same Foley pack, "boulder_impact_on_stones_14" (0-0.4 s), "brick_impact_debris_02" (0-0.35 s, 0.22-0.52 s); and GDC 2018 Part 1of8, Antisample - Rocks and Stones, "Rock_Impact_Slide_Various_Garbage_MONO_09" (0.08-0.4 s)
- `rockslide/blast.flac`: GDC 2018 Part 5of8, Soundrangers - Thunder, "thunder_mountainous_big_crack_02" (first 1.8 s)

DEC-820 (the piano in the bed), GDC 2019 Part 2of8, Matt Script - Destroyed Piano (mono 44.1 kHz FLAC):
- `piano/crash-1.flac`, `crash-2.flac`: "Piano_Destroyed_demolished_broken_Wurlitzer_Upright_Impact_string_note_hit_ringing out_buzzing_string_01" and "..._03" (silence trimmed)
- `piano/plink-1.flac`, `plink-2.flac`: the same two takes from 0.28 s and 0.24 s (the strings ringing on after the blow), pitched up 1.5x
