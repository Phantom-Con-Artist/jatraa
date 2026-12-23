# Drawing: characters, faces and frame by frame

Three ways, from the most work to the least. Good characters mix them.

## 1. A rig: parts that turn and change shape
Best for faces and bodies that act for long. Draw it once as SVG with every part named, and bring it in with `split`: each part becomes a layer you can move.
```json
{"add": {"id": "face", "type": "image", "split": true, "width": 700, "height": 700, "svg": "<svg viewBox='0 0 400 400'><ellipse id='head' cx='200' cy='200' rx='130' ry='150' fill='#f2c6a0'/><ellipse id='eye_l' cx='150' cy='180' rx='16' ry='20' fill='#2b1d14'/><ellipse id='eye_r' cx='250' cy='180' rx='16' ry='20' fill='#2b1d14'/><path id='brow_l' d='M125 140 Q150 125 175 138' fill='none' stroke='#5a3a22' stroke-width='9' stroke-linecap='round'/><path id='brow_r' d='M225 138 Q250 125 275 140' fill='none' stroke='#5a3a22' stroke-width='9' stroke-linecap='round'/><path id='mouth' d='M160 265 Q200 290 240 265' fill='none' stroke='#7c2f2a' stroke-width='9' stroke-linecap='round'/></svg>"}}
```
Drive it with a few named values, so that a whole expression is one number and every part follows:
```json
{"film": {"values": {"smile": 0, "blink": 0, "look": 0}}}
{"set": ["eye_l", "eye_r"], "scaleY": {"expr": "max(0.06, 1 - blink)"}}
{"set": "brow_l", "y": {"expr": "value - smile * 8 - blink * -4"}}
{"set": "brow_r", "y": {"expr": "value - smile * 8 - blink * -4"}}
{"film": {"values": {"blink": [[0, 0], [1800, 0], [1870, 1, "power2.in"], [1910, 1], [2020, 0, "power2.out"]], "smile": [[0, 0], [2300, 0], [2700, 1, "settle"]]}}}
```
Shapes change by keys on `path`. Keep the same number of points and the same order, and the change is clean:
```json
{"key": "mouth.path", "keys": [[2300, "M-40 0 Q0 0 40 0"], [2700, "M-46 -6 Q0 30 46 -6", "settle"]]}
```
Hang things on others by rule, a little late: `{"expr": "at(head.rotation, -0.08) * 1.4"}` for hair, `follow(head.x, 2.2, 0.35)` for an earring.

## 2. Drawings one after another
Best for effects, transformations, and anything whose shape changes too much for a rig: smoke, water, a run, a splash. A `cels` layer holds one SVG picture after another; each stays until the next.
```json
{"add": {"id": "splash", "type": "cels", "width": 600, "height": 600, "boil": 1.2, "cels": []}}
{"draw": "splash", "at": "0f", "svg": "<svg viewBox='0 0 100 100'><ellipse cx='50' cy='80' rx='6' ry='3' fill='#8fd3ff'/></svg>"}
{"draw": "splash", "at": "2f", "svg": "<svg viewBox='0 0 100 100'><path d='M40 80 Q44 55 48 78 Q50 40 53 78 Q58 58 60 80 Z' fill='#8fd3ff'/></svg>"}
{"draw": "splash", "at": "5f", "svg": "<svg viewBox='0 0 100 100'><path d='M30 80 Q34 40 44 74 Q50 20 57 74 Q67 44 70 80 Z' fill='#8fd3ff'/><circle cx='28' cy='40' r='2.5' fill='#8fd3ff'/><circle cx='73' cy='35' r='2' fill='#8fd3ff'/></svg>"}
```
How to draw so that it moves well:
1. **Poses first.** Draw the extremes: the start, the highest point, the contact, the rest. Look at them with `look` as `onion`.
2. **Then the breakdowns** halfway, on the arc the thing travels, not on the straight line between. Bend the arc towards where the force comes from.
3. **Then the in-betweens,** closer to the poses than to the middle: that is what easing is in drawings.
4. Twelve drawings a second (each for two frames) is the usual look; one frame each for fast parts, three or four for quiet ones.
5. Keep volumes. When something gets longer it gets thinner.
6. Lines may differ a little from drawing to drawing: `boil` does it for you. Keep it under 2 px on calm things.
7. Smears: for one or two frames at the fastest point draw the thing long along its way, or several times.
8. Reuse with `use`: a blink is open, half, closed, half, open.

## 3. Hand-made motion for anything
`hold: 2` shows a layer on twos, as if each position had been drawn. `wobble` lets the line of a shape live. Together they turn clean vectors into something drawn.
```json
{"set": "face", "hold": 2, "motionBlur": false}
```

## Acting, for faces
- The eyes go first, then the head, then the body. 3 to 5 frames apart.
- Blinks: 2 frames closing, 1 to 2 closed, 3 to 4 opening. One goes with every turn of the head and every change of thought. Never at even distances.
- An expression has a start, a peak that is a little too much, and a rest. Anticipate it with the opposite: a frown before a smile, down before up.
- The brows tell the feeling, the mouth only its strength. Keep both sides slightly different.
- Something is always alive: breathing 1 to 2 %, a drift of the gaze. But it is one thing, not all.

Look at a face in this order: silhouette (`look` with `only` the head), key poses side by side, `onion` around each change, then `trail` of the eyes and brows. A face that reads at 200 px wide reads everywhere.
