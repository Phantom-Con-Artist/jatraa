# The edit language

A film is data. Its layers lie back to front, so later ones cover earlier ones. Times are milliseconds; "1.5s", "36f" and marker names such as "drop" or "drop+200" work everywhere. Positions are film pixels from the middle of the frame, x to the right and y down: a film of 1920×1080 runs from -960 to 960 and from -540 to 540.

`edit` takes a list. Either all of it works or nothing changes, and one call is one step that can be taken back by itself. So send what belongs together in one call.

## Add
```json
{"add": {"id": "sky", "type": "shape", "width": 1920, "height": 1080, "fill": {"gradient": "linear", "angle": 90, "stops": [[0, "#f4b28a"], [1, "#5b3a6e"]]}}}
{"add": {"id": "title", "type": "text", "text": "Good morning", "font": "Fraunces", "size": 170, "weight": 700, "y": -60, "fill": "#fff6ea"}}
{"add": {"id": "card", "type": "group", "at": 2000, "length": 4000, "layers": [{"id": "panel", "type": "shape", "width": 900, "height": 420, "radius": 36, "fill": "#2a1d33"}, {"id": "line", "type": "text", "text": "Coffee is ready", "size": 84}]}}
{"add": {"id": "dot", "type": "shape", "shape": "ellipse", "width": 40, "height": 40, "x": 300}, "in": "card", "before": "line"}
```
`in`, `before`, `after` or `index` say where; without them a layer goes on top, but under an `adjust` layer that finishes the whole film. A group has a middle, a time and a size of its own: what is inside moves with it. The layer types are text, shape, image, video, cels, shader, web, group, adjust, camera and sound; `library "text"` lists what a text can do, and so on.

## Change
```json
{"set": "title", "size": 180, "tracking": -0.02}
{"set": ["panel", "dot"], "opacity": 0.95}
{"set": "dot", "opacity": null}                                // back to its default
```
Long text, such as the source of a page or a shader, need not be sent again: quote the part that changes, `{"set": "app", "html": {"replace": "Good morning", "with": "Good evening"}}`. The quote must occur once; `"all": true` changes every place, and a list makes several changes.

## Move
A property that moves has keys: [time, value, ease]. The time counts from the layer's own start, so a layer that is moved in time takes its motion along. The ease belongs to the key it arrives at.
```json
{"set": "title", "y": [[0, 20], [900, -60, "settle"]], "opacity": [[0, 0], [300, 1, "linear"]]}
{"key": "title.scale", "at": 1500, "v": 1.08, "ease": "travel"}  // one key more, the others stay
{"key": "title.scale", "T": "3s", "v": 1.02}                      // T counts in film time
{"key": "title.y", "at": 900, "ease": [0.16, 1, 0.3, 1]}          // only the ease of a key that is there
{"unkey": "title.scale", "at": 3000}
```
Eases: `settle` for what arrives, `travel` for what crosses the frame, `drive` for heavy things, `fall` for what drops, `linear`, `hold` to jump, `smooth` to run through a key without stopping, `spring(0.6)`, any GSAP name, or a bezier of four numbers. `library "eases"` says more.

## Ready-made moves
```json
{"move": "rise", "on": "line"}                                    // in, as the layer begins
{"move": "lift", "on": "panel", "length": 700}
{"move": "fade", "on": "card", "out": true}                       // out, as it ends
{"move": "pulse", "on": "dot", "at": 1500}
{"move": "push", "at": 0, "length": 6000, "zoom": 1.08}           // the camera, added when there is none
```
Each becomes ordinary keys, units and effects that you can change afterwards. `library "moves"` lists all, among them the joins from one scene to the next.

To bring something into the middle of the picture, name it and let the camera work it out: `{"frame": "title", "at": 2000, "length": 900, "fill": 0.6}` goes to the layer until it fills 60 % of the frame, `{"frame": ".cta", "in": "app"}` to a part of a page, `{"frame": "film"}` back to the whole. A length of 0 is a cut.

## Letters, words and lines, one after another
```json
{"set": "line", "units": [{"by": "word", "step": 90, "length": 700, "ease": "settle", "from": {"y": 50, "opacity": 0}, "clip": true}]}
```
`from` is where parts come from, `to` where they leave to, `add` how they differ while in range. `clip` hides them until they are over their line. A group does the same with `"by": "child"`.

## Effects
```json
{"set": "title", "glow": {"radius": 60, "strength": 0.4, "threshold": 0.6}}
{"key": "title.glow.strength", "at": 1500, "v": 1.2, "ease": "power2.out"}
{"remove": "title.glow"}
{"add": {"id": "finish", "type": "adjust", "effects": [{"type": "grade", "contrast": 1.08, "shadowsHue": 230, "shadowsColor": 0.1}, {"type": "grain", "amount": 0.03}]}}
```
On a layer an effect changes that layer; on an `adjust` layer it changes everything behind it. A colour grading for the whole film comes ready-made (`library "looks"`):
```json
{"look": "warm print", "amount": 0.7}
```

## Time
```json
{"shift": "card", "by": 400}
{"trim": "card", "from": 2600, "to": 5500}                       // starts later, but what moves inside stays where it is in the film
{"retime": "card", "by": 1.25}                                    // slower, with everything inside
{"mark": "drop", "at": 3500, "kind": "beat"}
{"land": "card", "on": "drop"}                                    // it arrives exactly there
{"stagger": ["panel", "dot", "line"], "by": 80, "order": "center"}
{"split": "sky", "T": 5000, "as": "sky_later"}
```

## Footage on tracks
```json
{"clip": "interview", "from": "12s", "to": "16s"}                 // a piece of a file: V1 with its sound on A1, made when missing
{"clip": "street", "from": 2000, "to": 5000}                      // follows it
{"trim": "street", "to": 6500, "ripple": true}                    // ends sooner, and what comes later moves up
{"cut": [3000, 3400]}                                             // a stretch out of all tracks
{"speed": "street", "by": 2, "ripple": true}                      // twice as fast, so it is over sooner
{"transition": "street", "type": "dissolve", "length": 400}      // the clip before it fades into it, and so does its sound
```
Clips on a track never overlap, and picture and sound are cut together. `library "cutting"` is the way to a finished cut, `library "tracks"` lists every edit.

## Order and groups
```json
{"order": "title", "after": "card"}
{"group": ["panel", "dot"], "as": "plate"}
{"copy": "title", "as": "echo", "opacity": 0.2, "y": 120}
{"rename": "echo", "to": "shadow_title"}
{"remove": "shadow_title"}
```
A new group begins with the first of its layers, and times inside it count from there. The answer says when that is.

## The film itself
```json
{"film": {"length": 9000, "background": "#1b1020", "values": {"accent": "#ffcf6b"}}}
{"set": "dot", "fill": "$accent"}
{"film": {"plan": {"idea": "A morning in one take", "tokens": ["settle", "travel", "spring(0.7)"]}}}
```
Put colours that come back into `values` and use them as `$name`: changing the value changes all of them. `plan` holds the idea, the storyboard and what has to stay true; keep it up to date, because it is what another agent, or you after a break, will read.

## Rules instead of keys
```json
{"set": "dot", "y": {"expr": "sin(t * 2) * 14"}}
{"set": "title", "x": {"expr": "follow(dot.x, 2, 0.6) * 0.1"}}
```
`library "rules"` lists the functions. A rule can stand on top of keys or of a plain value: `value` in it is what was there before.

## Frame by frame
```json
{"draw": "bird", "at": 0, "svg": "<svg viewBox='0 0 100 100'><path d='M10 50 Q30 20 50 50 Q70 20 90 50' fill='none' stroke='#fff' stroke-width='6'/></svg>"}
{"draw": "bird", "at": 200, "svg": "<svg viewBox='0 0 100 100'><path d='M10 40 Q30 60 50 50 Q70 60 90 40' fill='none' stroke='#fff' stroke-width='6'/></svg>"}
{"draw": "bird", "at": 400, "use": 0}
```
`library "drawing"` shows how to draw characters and faces that way, and how to rig them instead.
