# Pixel motion: pictures that move by their colours alone

In early computer games a picture had a short list of colours, and each pixel only knew its number in that list. When the list was turned by one, water fell, fire burned and snow came down, though no pixel had moved. Mark Ferrari made the most admired pictures of this kind. Take the technique, never his pictures.

The effect `cycle` does it here, for drawings, photographs, titles and halftones.

## Ready-made

```json
{"pixel": "aurora"}
{"pixel": "snow", "speed": 7}
{"add": {"id": "headline", "type": "text", "text": "NIGHT SHIFT", "size": 190, "weight": 900}}
{"pixel": "molten", "on": "headline"}
{"pixel": "halftone pulse", "as": "beat", "at": 4000}
```

`library "cycles"` lists them all. Scenes that lie over others: rain, snow, stars, aurora, fire, marquee, city.

Rain and snow fall in columns here, as they did then. For flakes that drift each by itself take copies of a small shape and a rule for their place:

```json
{"add": {"id": "flakes", "type": "shape", "shape": "ellipse", "width": 8, "height": 8, "fill": "#ffffffd0", "copies": {"count": 90}, "units": [{"by": "copy", "add": {"x": "rand(i) * 2000 - 1000 + sin(t * (0.4 + rand(i + 50)) + i) * 40", "y": "mod(rand(i + 100) * 1140 + t * (50 + 90 * rand(i + 200)), 1140) - 570", "scale": "0.5 + rand(i + 300)"}}]}}
```

Everything in them can be changed afterwards. `size` is the size of a pixel, and a scene is drawn for it anew:

```json
{"set": "aurora", "cycle.size": 9, "cycle.speed": 5}
```

Any of them can be printed as a halftone:

```json
{"pixel": "sea", "mark": "dot", "as": "printed-sea", "at": 6000, "length": 2000}
```

## Your own

Two things make a cycle: where in the row of colours each pixel begins (`by`), and the row itself (`colors`).

| by | a pixel begins | use it for |
|---|---|---|
| light | where its brightness says | shaded pictures, gradients, footage, noise |
| color | at the colour it has; all others stay still | drawn pixel art with a few colours that run |
| place | by how far along `angle` it lies | titles, logos, flat shapes |
| middle | by its distance from the middle | rings, pulses |
| turn | by its direction from the middle | rays, dials |
| number | where a drawing in GLSL says | scenes of your own |

```json
{"add": {"id": "stream", "type": "shape", "shape": "rect", "width": 420, "height": 1080, "x": -500, "effects": [{"type": "cycle", "by": "place", "length": 300, "rough": 0.4, "speed": 12, "colors": {"gradient": "linear", "stops": [[0, "#123a5c"], [0.5, "#dff6ff"], [1, "#123a5c"]]}}]}}
```

- **End where you began.** The last colour is followed by the first. Give both the same colour, or set `back` to run there and back.
- **`blend`** 0 jumps from colour to colour, as old machines did. 1 fades and looks like many more colours.
- **Speed** is counted in colours a second. 4 to 6 is calm, 8 to 14 flows, above 20 rushes. Hard jumps faster than a third of the frame rate flicker.
- **Let most of the picture stand still.** One or two things that run in a quiet scene are alive; everything at once is noise. `mask` and `pick` keep a cycle in its place.
- **Two cycles on one layer** need ids, and with `by` "color" they need colours of their own.
- **To the beat:** set `speed` to 0 and give `shift` keys.

```json
{"set": "stream", "cycle.speed": 0}
{"key": "stream.cycle.shift", "keys": [[0, 0], [500, 4, "settle"], [1000, 8, "settle"]]}
```

## A scene of your own

Draw once, by numbers: a `shader` layer returns `vec4(i, 0, 0, 1)`, where i from 0 to 1 is the place in the row of colours. The drawing never uses time; the cycle moves it. What has green or blue in it stays as you drew it, so banks and houses stand still beside the water. Alpha 0 leaves a pixel open.

```json
{"add": {"id": "river", "type": "shader", "motionBlur": false, "values": {"cell": {"expr": "self.cycle.size", "value": 6}, "bank": "#23402c"}, "code": "vec4 paint(vec2 p, vec2 uv, float t) {\n  vec2 q = (floor(p / cell) + 0.5) * cell;\n  float middle = 160.0 * sin(q.y / 210.0), wide = 90.0 + (q.y + 540.0) * 0.25;\n  if (abs(q.x - middle) > wide) return vec4(bank * (0.7 + 0.6 * noise(q / 40.0)), 1.0);\n  return vec4(fract(q.y / 300.0 + fbm(vec2(q.x / 30.0, q.y / 160.0)) * 1.4), 0.0, 0.0, 1.0);\n}", "effects": [{"type": "cycle", "by": "number", "steps": 24, "speed": 14, "colors": {"gradient": "linear", "stops": [[0, "#123a5c"], [0.6, "#3c93c2"], [0.8, "#e8fbff"], [1, "#123a5c"]]}}]}}
```

Work on whole pixels (`q`), as above, so that a pixel has one number. A number that grows downwards falls, one that grows from the middle flies outwards. Noise in it makes the bands ragged; a jump from 1 to 0 is not seen, as the row closes there.

## Day into night

`into` draws the same places with other colours, so one drawing has many hours. Keys on it fade from one set to the next; all sets need the same number of colours. This works on a picture with few colours: list them in `colors` with `steps` 0 and `by` "color", and set `speed` to 0 if nothing is to run.

```json
{"set": "stream", "cycle.into": {"keys": [{"t": 0, "v": {"gradient": "linear", "stops": [[0, "#123a5c"], [0.5, "#dff6ff"], [1, "#123a5c"]]}}, {"t": 6000, "v": {"gradient": "linear", "stops": [[0, "#080a24"], [0.5, "#6a5fd0"], [1, "#080a24"]]}}]}}
```

## Halftones

With a `mark` other than square each cell is a printed dot, diamond, line, ring or cross.

- **The picture decides the size** (`swell` 0): a photograph as a halftone whose ink changes colour. `ink` true for dark on light paper.
- **The cycle decides the size** (`swell` 1): marks grow and shrink as the wave passes. Use one colour, or two that are close, and let the size speak.
- **`own`** 1 keeps the picture’s own colours, so that only the size of the dots moves: `halftone photo`.
- `screen` turns the cells: 45 looks printed, 0 looks digital. Cells of 12 to 20 px read as print, 30 and more as a pattern.
- Small type falls apart under a halftone. Put words beside it or over it, on a plain ground.

```json
{"add": {"id": "dots", "type": "shape", "shape": "rect", "width": 1920, "height": 1080, "effects": [{"type": "cycle", "by": "middle", "length": 600, "mark": "dot", "size": 26, "swell": 1, "paper": "#f6efe0", "colors": {"gradient": "linear", "stops": [[0, "#e8364f"], [1, "#e8364f"]]}}]}}
```

## Loops

A round takes `steps` divided by `speed` seconds (with `back`: twice `steps` less 2). A film that lasts a whole number of rounds of every cycle in it repeats without a seam: 16 colours at 8 a second come round every 2 s.
