# Editing practice

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

This is where to cut and why. How to do it with clips on tracks is in cutting (library "cutting").

## Basics, in order
1. **Know the cut's purpose.** Each cut serves a claim or a feeling. A cut with no reason is dead weight.
2. **Rough assembly first.** Build the whole order at low fidelity, then refine. A complete low-fi video exists before polish.
3. **Trim heads and tails.** Start each shot on the action, leave it as the meaning lands.
4. **Audio first for anything with voice.** Lock voice and music, then cut picture to it. Keep voice clean; duck music under it.
5. **Consistent level and look.** Match exposure, colour and loudness across clips before fine work.
6. **Reframe for the target.** Crop and scale for the platform; keep the subject inside the safe area.
7. **Captions** when speech carries meaning; follow subtitle norms (about 20 characters per second at most for plain speech).
8. **Export last, once, from the source;** never re-encode in place.

## Rhythm
- **Vary shot length on purpose.** Plot shot lengths and look at the median and spread, not the average; a mix of short and long beats a uniform pace [P: Cinemetrics].
- **A pacing arc:** open with a clear hook, build, hold at the payoff, then land the ending. Speed up cutting as energy builds; hold across the final phrase. [B]
- **Designed holds.** A held frame before the biggest beat makes it bigger. A hold is declared with a reason; accidental stillness is dead air.
- **Cut to music on chosen cues,** big moves on phrase and section boundaries, small moves on beats (beat sync (library "beat-sync")).

## Cuts and transitions
The full guidance is in transitions (library "transitions"); this is the short version.
- **Cut on motion:** cut during an action so movement carries the eye across the edit. Most product films and graphic reels made a quarter to a half of their hard cuts on motion; a film cutting held words on the beat, and the footage reels, cut at rest [measured, 13 films; `measure change`].
- **Brightness match:** push into a white or bright surface, hold one near-white frame, cut to a light scene whose objects are already moving. The eye reads one move, not a cut.
- **Impact stack:** for a hit, three to six pieces of 1 to 3 frames each (flare, speed lines, burst, smear wipe), about 0.5 s in all, landing on the sound. One saturated frame just before a reveal (an impact frame) works once or twice a film. Stay within the flash limits (`check`).
- **Match cut:** link shots by a shared shape, position or action (a circle becomes a badge becomes a chart dot, matched in size and position at the handoff; or one object exits as another enters at the same speed).
- **Object wipe:** cut while a foreground object blocks the lens in both shots. **Whip pan:** motion blur hides the cut. **Camera move through type or a shape** is a strong 2D/3D handoff.
- **J-cut and L-cut:** let sound lead or trail the picture to smooth a cut: `{"roll": "answer_sound", "by": -400, "alone": true}` (library "cutting").
- **Hard cut** suits fast music; use dissolves only with a reason.
- **Jump cuts** between similar shots read as errors unless the camera moves enough (about 30 degrees is a common guideline [B, one source]) or the style is deliberate.
- **A transition needs a reason** (a match, a mood change, a time jump). Repeating one transition type everywhere is a tell.

## Endings
End on the payoff or the claim, then the logo or call to action with enough hold to read it. Do not end by fading to the same centred logo on dark by default (2.4).

## Banned (see bans (library "bans"))
Cutting on every beat (1.10); the same transition for every cut (slideshow check); polishing before a full low-fi render (0.11); dead air without a declared hold (1.6).

## Check
`measure change` curve (dead air, pile-ups, flat pace), shot-length median and spread from the storyboard, the contact sheet at cut points, and a listen-through for audio edges. Anything not heard or seen is `unverified`.
