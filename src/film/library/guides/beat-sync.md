# Beat sync, bars and phrases

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

First make the cue map and learn from it what is certain: a tempo that is `none` has no beat to cut on, bars that are `assumed` carry no big move. Never claim sync from a guessed BPM.

## From sound to motion
Match the kind of sound to the kind of change, and its shape to the ease.

| In the sound | In the picture |
|---|---|
| `drop`, a new part | Scene change, camera, logo, a new palette. One big move each. |
| `rest` | Hold still or empty the frame. The silence is what makes the next hit big. |
| `build` | More, faster or closer, step by step. It ends at `end`, not at `into`: leave the gap empty. |
| `break` | Take things away, slow down, wide shot. |
| low hits | Weight: scale, a drop, a push of the camera |
| mid hits | A cut, a word, a change of pose |
| high hits | Small and light: ticks, glints, a line drawn |
| `attackMs` under 10 | A cut or a snap of one or two frames |
| 10 to 40 | A short, hard ease-out |
| over 40 | A swell: ease in and out, land on `peak`, not on `t` |
| `decayMs` | About how long the settle may last |

A move that lands on a hit **starts before it**: start = hit time - travel. Travel is 120 to 650 ms: short for a hard hit and a small distance, longer for a soft one or a long way [I]. Plan the landing first, then count back.

## Frames, not seconds
Set markers from what `measure` hears (`what: "sound"`), and land everything on them by name: `land` for layers, `lands` for made sounds. Times stay exact to the thousandth of a millisecond, so nothing drifts. With a clip or a song that starts later or `skip`s its beginning, measure its layer, not the file: then the times are those of the film.

## Beats, bars, phrases, sections
- A **beat** is a pulse; a **bar** groups beats (often 4); a **phrase** groups bars (often 4 or 8); a **section** is a stretch with a different energy (intro, verse, build, drop).
- Land **big** moves (a camera move, a logo, a scene change) on phrase and section boundaries. Land **small** moves (a word, a detail) on beats and offbeats. Hold across the last phrase for the hero.
- **Do not cut on every beat.** It becomes metronomic and predictable. Vary shot length; a cut slightly off the beat can create tension. Speed up cutting as the music builds, hold at the payoff. [B]
- **Measured** [13 films]: product films and reels put at most 45 percent of hard cuts within 2 frames of a beat (random cuts would score 10 to 30). They meet the sound three ways: locked to the beat for one run (a word per beat in a closing list, a panel per beat), cut on sound hits rather than the grid, or led by voice and motion. A music-led edit (an AMV, a music video) is the exception: there the cut is the beat, landed on the accents, not on a flat grid. `measure sound` flags a film locked to the beat.
- Half and double speed fit the same attacks. `tempo.alternatives` lists the other reading when somebody hears it. For motion the slower pulse is often the better one.

## Rules for the score
- Every cue used has a role in the storyboard (riser end, impact, scene change).
- Report the ratio of cues used to cues available; near 100 percent usually means cutting on every beat.
- Say what was verified by ear and what was not.
- When the film is cut, compare `measure change` (where the picture jumps) with the beats and hits: which big landings does no cut meet, and does it cut on every beat?
