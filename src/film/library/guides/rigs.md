# Rules, rigs and tricks

## Rules
`{"expr": "…"}` stands wherever a number, a colour or a path can stand. In it: `t` seconds since the layer began, `T` since the film began, `value` what the keys say, `i` and `n` the number of a part or copy and how many there are. `title.x` is another layer's property, `accent` or `$accent` a value of the film. It can only calculate, so the same moment always gives the same picture.
```json
{"add": [{"id": "sun", "type": "shape", "shape": "ellipse", "width": 200, "height": 200, "fill": "#ffcf6b", "x": [[0, -600], [4000, 600, "travel"]]}, {"id": "moon", "type": "shape", "shape": "ellipse", "width": 60, "height": 60}]}
{"set": "moon", "x": {"expr": "follow(sun.x, 1.8, 0.45)"}, "y": {"expr": "sun.y - 160"}}
{"set": "sun", "rotation": {"expr": "sun.x / 100 * 180 / 3.14159"}}
```
A springy follower needs nothing more than `follow(what, turns per second, damping)`. A delay is `at(sun.x, -0.12)`.

## One number that drives many things
```json
{"film": {"values": {"open": [[0, 0], [900, 1, "settle"]]}}}
{"add": [{"id": "door_l", "type": "shape", "width": 480, "height": 1080, "x": {"expr": "-240 - open * 480"}}, {"id": "door_r", "type": "shape", "width": 480, "height": 1080, "x": {"expr": "240 + open * 480"}}]}
```

## Copies
```json
{"add": {"id": "petal", "type": "shape", "shape": "ellipse", "width": 60, "height": 200, "fill": "#ff7aa8", "copies": {"count": 12, "arrange": "ring", "radius": [[0, 0], [1200, 260, "spring(0.6)"]], "delay": 40}}}
{"set": "petal", "units": [{"by": "copy", "from": {"scale": 0}, "step": 40, "length": 600, "ease": "spring(0.7)"}]}
```

## One layer shown through another
```json
{"add": [{"id": "word", "type": "text", "text": "SUMMER", "size": 420, "weight": 900}, {"id": "sea", "type": "shader", "matte": "word", "code": "vec4 paint(vec2 p, vec2 uv, float t) { float w = sin(p.x * 0.01 + t * 2.0) * 0.5 + 0.5; return vec4(mix(vec3(0.0, 0.2, 0.5), vec3(0.1, 0.7, 0.8), w), 1.0); }"}]}
```
The layer named as the matte is not drawn itself.

## Bending time
A group's `clock` says which moment of its inside is shown. Everything in it slows, stops or runs backwards together, sound excepted.
```json
{"add": {"id": "scene", "type": "group", "length": 4000, "clock": [[0, 0], [1000, 1000, "linear"], [2000, 1200, "linear"], [4000, 3200, "linear"]], "layers": [{"id": "ball", "type": "shape", "shape": "ellipse", "width": 80, "height": 80, "x": [[0, -400], [3000, 400, "linear"]]}]}}
```

## Depth
Give layers a `z` (towards the viewer is positive) and move a camera: near things pass faster. Set `aperture` and `focus` for soft backgrounds. Keep words that are read close to square with the frame.
```json
{"set": "moon", "z": -600}
{"move": "circle", "at": 0, "length": 4000, "angle": 16}
```

## Paths
`along` is an SVG path a layer travels on, `progress` how far, `orient` points it in the direction of travel.
```json
{"add": {"id": "plane", "type": "shape", "shape": "polygon", "points": 3, "width": 50, "height": 70, "along": "M-700 200 C -300 -300 200 300 700 -200", "progress": [[0, 0], [3000, 1, "travel"]], "orient": true}}
```

## Numbers that count
```json
{"add": {"id": "count", "type": "text", "text": "{comma(value)} km", "size": 160, "value": [[0, 0], [1600, 12500, "power3.out"]]}}
```

## Sound that moves the picture
`level('music', 'low')` is how loud the bass is now, `beat('music')` jumps to 1 on each beat. Use them for small things; put the big moves on keys that land on markers.
