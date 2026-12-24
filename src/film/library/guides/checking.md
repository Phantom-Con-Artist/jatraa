# Checking

You cannot watch the film, so ask for evidence. Numbers are cheaper and more certain than pictures; pictures show what no number does.

## check
Plays every frame and finds: words cut off, too close to the edge, too small, too pale, in each other's way or gone too soon to read; layers never seen; flashing; dead air; holes, leftovers and jumps between clips on tracks, sound out of step with its picture, footage that goes on after its file has ended; everything starting at once; one ease everywhere; linear moves; fonts and colours outside the brand; missing files; rules that fail. Each finding has a time, the layers and what usually helps. An `error` must be repaired. A `warning` is repaired or has a reason you can say. A `note` is a thought.

## Claims
`check` also tries what you say must be true, on every frame of its stretch, and gives the first and the worst frame where it is not. Write claims for what the brief demands and for what you nearly got wrong. With `keep` they stay with the film and are tried every time.
```claims
{"that": "title.bottom < line.top - 20", "from": 0, "to": 4000}
{"that": "abs(title.cx) < 2", "at": 2500}
{"that": "logo.opacity == 1 and logo.speed < 1", "from": "drop", "to": "drop+1500"}
```
Of a layer you can ask left, right, top, bottom, cx, cy, w, h, x, y, scale, rotation, opacity, size, shown (the share of its letters that have arrived), speed (px per second on screen) and every property of its own. `film.width`, `film.height`, `T` and all functions of `library "rules"` work too. Frames on which one of the layers is not in the picture do not count; `title.there == 1` says that it has to be.

## look
- Without a time: the moments that matter, chosen from what lands and leaves.
- `as: "onion"`: several moments in one frame, for arcs and spacing.
- `as: "trail"`: the way a layer travels, a dot for each frame. Even dots are linear, dots that close up are easing.
- `as: "slice"`: one line of the picture over time. A moving edge draws its own easing curve.
- `as: "before"`: the same moment without a step, next to it with the step, and the difference.
- `around` follows one layer closely; `show` adds boxes, safe areas or the grid.

## measure
`motion` tells each movement in words and numbers: from, to, when, how fast, how much too far. `layers` gives exact boxes at a moment, `gaps` the distances and what lines up, `color` the main colours and the light, `change` how much moves from frame to frame, `sound` the loudness, the beats, the hits.

## A good order after any change
1. The numbers of the result of `edit`: did it touch what you meant?
2. One picture at the moment that changed most.
3. `measure motion` of the layer, if it is about movement.
4. `check` of that stretch.
5. The whole film, `check` and a sheet of its moments, before you say that it is done.
