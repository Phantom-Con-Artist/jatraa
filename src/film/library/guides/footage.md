# Working with footage

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

## 1. Vet every clip first
Watch the **whole** clip on a sheet, not its middle frame. Note the good seconds, and anything that bars it:
- offensive words on clothing or signs; faces of children; number plates, screens and documents that can be read;
- shop signs and logos: fine in passing, not as the hero of a shot unless the user has the right;
- watermarks, burned-in captions, hard compression;
- **flashes** (fireworks, strobes, lightning, welding): run `check` before planning around it.

## 2. Frame rate
Mixing 24 or 25 fps clips into a 30 fps film repeats frames unevenly and judders on pans. Choose per clip:
- **Play it faster:** show every source frame once. 24 in 30 runs 1.25 times faster (`speed`, library "cutting"); aerials, crowds, water and clouds accept it, people walking and talking often do not.
- **Choose the film's rate to match most of the clips** when nothing forces 30.
- **Accept the repeats** on near-still shots.
- Optical-flow interpolation (`minterpolate`) only after looking at the result: it tears at edges.

Never change rate twice. Speed ramps need motion blur and a source with enough frames.

## 3. Size
- 720p in a 1080p film: full frame is acceptable when moving; do not crop in further. Soft shots belong in panels or under type.
- **Vertical clips in a wide film:** three across, or a strong crop of one area. Never blurred side bars.
- A 2.39 band hides the top and bottom: check heads. Opening the band to full height is worth one big moment.

## 4. One look
Order and tools: grade (library "grade").
Match first, style second: exposure, then white balance, then contrast, then one shared grade at low strength. Put a frame of every shot next to each other with `look {"as": "scopes", "at": […]}` and bring them to one height; `color {"like": …, "on": […]}` does the first rough step. Keep skin believable. Add light grain last, over everything, to hide differences in sharpness and banding.

## 5. Editing the music
- Map the song (`measure sound`); pick the section with a **rise and a landing**, not the first 30 seconds.
- Join sections **on a beat, at the same place in the bar**, with a 10 to 30 ms crossfade. Listen for a jump in key or a cut voice.
- Use the song's real ending, or let the last hit ring. A fade is the last choice.
- **Map the final mix again** before checking cuts: every join moves the grid.

## 6. Type inside the picture
The strongest titles belong to the shot: behind a ridge, a building or a person.
- **Dark subject on a bright sky:** build a matte from brightness (`lumakey`, or threshold and blur), then layer background, type, subject.
- **Straight edge** (horizon, wall): a soft mask line is enough.
- Moving subject in front of a busy scene: needs a real matte. Put it on the request list.
- Check every few frames for chatter at the edge, and that **no letter needed for reading** is hidden for the whole hold.

## 7. Rendering without waiting all day
- Cut on tracks (library "cutting"): clips are played from the files as they are, so nothing has to be cut out beforehand.
- Work at half size; re-render **only the shots that changed**, then join.
- One full-size render at the end. A small budget still allows two review rounds: on stills, then on the low-fi film.

## 8. Check
1. `check`: nothing at severity 4; look at every severity 3 stretch.
2. `measure sound`: the cuts you meant to land are on.
3. Contact sheet: repeated clips are deliberate, and neighbours differ.
4. Someone watches and listens. Say so if nobody has.
