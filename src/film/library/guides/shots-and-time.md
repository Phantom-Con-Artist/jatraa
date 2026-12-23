# Shots, hero frames, slow motion and fast cuts

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

## 1. Choose the shot from what the viewer must see
For each beat ask: what must be seen, and from where? Then choose **size**, **angle** and **lens**.
| Need | Shot |
|---|---|
| show the whole product and its context | wide or establishing |
| show how it works | medium, from the side that shows the mechanism |
| show craft, material, a detail | close or macro |
| show scale or the layout of a state change | top-down or high angle |
| make it feel strong or important | slightly low angle |
| compare or stack | straight on, level |
In 3D the lens is field of view: about 25 to 40 degrees is a natural product look [I]; wider distorts, narrower flattens. Vary size and angle between neighbours; do not hold the same size and angle for three shots (the slideshow check compares layout and camera labels).

## 2. The hero frame
Every shot has one **hero frame**: the frame that would work as a still. Design it first (composition, focal point, negative space), then animate to and from it. Mark its timecode in the storyboard notes; hold, hit and cue it. If you cannot name the hero frame, the shot has no point.

## 3. Slow motion
Use it for **one** thing per piece: the product's decisive moment (the lock, the click, the reveal), a peak of action, or a detail the eye needs time to read. Not for filler.
- **Generated graphics:** slow the time of the animation curve (remap time), do not interpolate frames. A ramp reads best: normal speed, ease into slow, hold the key moment, ease out. 0.5 to 1.5 seconds of slowed time is a starting range [I].
- **Footage:** needs a high-frame-rate source; frame interpolation (optical flow) can fake it but can smear, so check the frames.
- **Blur and sound follow the remap:** keep the shutter proportional to the new speed; drop the sound, or pitch and stretch it down, or go to silence with one low hit.
- Slow motion is a payoff; a held beat before it and a return to speed after it make it land.

## 4. Fast cuts
Use fast cuts for energy: a **build-up** to a payoff, a feature rundown on a beat, a section the music lifts, a montage of detail. Do not use them for text that must be read, the first look at the hero, or an emotional beat.
- A shot must last long enough to register: about 6 to 12 frames at 30 fps for a pure image, longer if it holds text [I]. Modern films average about 2.5 s per shot, action much shorter [B].
- **Anchor the focus:** keep the hero in roughly the same screen region across a fast run, so the eye need not search after each cut.
- Every cut is a **new angle or detail**, never the same picture twice.
- **Contrast pays:** a run of fast cuts followed by a hold is stronger than fast cuts all the way; plan the hold (editing (library "editing")).
- Cut on chosen cues (beat sync (library "beat-sync")), not on every beat.

## 4b. Measured pace archetypes (reference clips, tool-measured)
| Archetype | Measured | Use |
|---|---|---|
| Continuous take, objects morph into each other | 2 cuts in 17 s, never still, a new idea every 1.5 to 2 s | 3D product films |
| Beat-grid fast cut | shots of 0.52 to 0.53 s on a grid, one 3 to 4 s shot, ends on a 2 s black hold | music-led, social, launch energy |
| Long calm minimal | about 7 s per phrase, 58 percent still | brand essays, premium |
| Official SaaS demo | median 2.8 to 3.2 s, 1.7 to 3 cuts per 10 s, cursor as guide | software launches |
Soft joins hide from cut detection: use `measure change` and the contact sheet. Details: a separate program.

## 5. Components must not block the focus
Overlays, labels, cards, particles and text must not cover the hero. Mark the hero with `hero:` in the box probe; `check` flags any text covering more than 15 percent of it (`focus-blocked`). Judge the 3D object with the squint sheet too.

## Banned (see bans (library "bans"))
Same size and angle three shots in a row; slow motion as filler; fast cuts over reading text; components covering the hero (1.21).

## Check
Storyboard lists shot size and angle and the hero frame per shot; the motion-energy curve shows both fast and held parts; shot-length median and spread; the focus check; the squint sheet. Unseen frames are `unverified`.
