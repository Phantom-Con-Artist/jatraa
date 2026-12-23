# Motion physics and motion blur

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

## 1. Weight and material
Decide what the centrepiece is made of and how it moves, then let every micro-animation say it. A heavy metal hinge starts slowly, settles with one small overshoot and a quiet click; a light plastic part snaps and rings; a fabric or paper part lags and drifts. Record one line per piece: material, weight, how it comes to rest.

## 2. The small moves that make it feel real
**Default: a smooth, long-tail settle** (a critically damped spring or a decelerating curve). Bounce and overshoot are the first thing viewers read as cheap in agent-made video [V]. Add the others only where the product's mechanism implies them.
| Move | What it is | Starting value |
|---|---|---|
| Anticipation | a small counter-move before the big move | 3 to 6 frames, a few percent of the travel |
| Smooth settle | arrive and come to rest without bounce | the default for every arrival |
| Overshoot | pass the target slightly, return | rare and playful only; 3 to 8 percent, spring damping about 20 to 30 |
| Follow-through | parts keep moving after the body stops | 2 to 6 frames of lag, then rest |
| Overlapping action | parts of one object move at different rates | offset parts by 2 to 5 frames |
| Secondary motion | shadow, reflection, light catch lag the main motion [B] | a few frames behind |
| Contact | a landing shows weight: a shadow tightens, a small compression | one beat on impact |
| Squash and stretch | stretch along fast motion, squash on contact, volume kept | playful brands only |
Pick the two or three the mechanism implies (for a folding product: panel overlap, a quiet hinge settle, a contact shadow) and use them wherever the mechanism appears, so the piece has **one physics**.

## 3. Aliveness during a hold
**A hold drifts one way and hands its speed to the exit** [measured, 13 films]. In product films and graphic reels, frames where nothing moved were 4 to 13 percent of the running time (a minimal type film 40, footage reels about 30). Held words kept shrinking or growing: one shrank 9 percent in 0.42 s, speeding up, and the cut came on its fastest frame. Sets and interfaces kept drifting after they settled.
- **Drift:** one direction per shot (push in, pull out, slide), about 2 to 10 percent of scale or a slow pan across the hold. It starts as the entrance settles, never late in the shot, and speeds up into the exit or cut. Vary it between shots (ban 1.9).
- **A still is a choice:** declare it in the storyboard with a reason (a reading beat, a punchline, the pause before the biggest hit).
- **Banned:** "breathing" (up and down in a loop), drift that reverses or wanders, drift that pulls the eye off the focal point while it is read, motion on wall-clock time. **No motion beats bad motion** [V]: if a drift cannot be clean, hold still and declare it.
- Also allowed: motion that is an **event of the product** (a light catch when a part moves, a shadow tightening on contact). Stagger reveals to the voice or the cue instead of animating idle things.

## 4. Motion blur
- A **180 degree shutter** is the film norm; narrower reads staccato, wider adds speed [B]. Start at 180.
- Blur **fast moves** (camera pushes, whips, fast scale, spinning parts). Do not blur type at rest; heavy blur destroys type and interface legibility [B: DEmotion].
- In 3D and 2.5D, blur the camera and fast objects with sub-frame sampling. Jatraa does this by itself; film.shutter sets the angle.
- Strobing on a fast move is the sign blur is missing; smearing on a hero word is the sign it is too much.
- After a time remap (slow motion), blur follows the **remapped** speed, not the clip's original speed (shots and time (library "shots-and-time")).

## 5. Banned (see bans (library "bans"))
Default bounce (1.2); fast moves with no blur (1.13); one effect on every element (1.3); breathing loops, or drift that reverses, wanders or starts late; physics unrelated to the product's material.

## Check
Contact sheet at the peak of the fastest move (blur present, type legible); sample the overshoot against the declared percent; `check` for springs; `measure change` for frozen against drifting frames and the longest frozen runs; a frozen run you did not declare is a finding.
