# Colour over time, and grading

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

## 1. Colour script
Before building, draw one strip: a swatch or thumbnail per shot, left to right, with its ground, light colour and the one accent. Read it without the story:
- Does it **go somewhere**: cool to warm, full to empty, many to one?
- Is there a **turn**, where colour changes because the story does?
- Does one colour belong to one idea and appear only with it?
- Is the strongest colour saved? Strong all the way is strong nowhere.
- Are neighbours different enough to feel the cut, and is there something shared so it stays one film?

## 2. Ways colour looks rich
- **Big areas of one hue, many values.** A red room with dark red shadow and orange light beats five colours.
- **Contrast of several kinds at once:** light and dark, warm and cool, pure and grey, large and small. Pick two to push.
- **Neutral next to strong.** A quiet grey or cream makes the accent look brighter than more saturation would.
- **Shadows have a hue.** Pull them slightly towards the opposite of the light.
- **Saturation peaks in the middle tones.** Very bright and very dark colour goes quieter, as on film.
- **Near colours** (red, orange, pink) feel designed; evenly spaced rainbow colours feel like a chart.

Cheap signs: neon on black, the same teal and orange on everything, purple to blue gradients, saturation raised everywhere, grey shadows under coloured light.

## 3. Grade in this order
1. **Repair:** exposure, then white balance, per shot.
2. **Match:** put shots side by side and make black, white and the main neutral agree. Skin and brand colours win arguments.
3. **Contrast,** around the middle so mid tones stay put.
4. **Look:** one gentle split between shadows and lights, one saturation choice.
5. **Guide the eye:** darken what does not matter, rather than brightening what does.
6. **Finish:** glow, then grain, then delivery conversion. Never grade after the grain.

One look for the whole film, at **partial strength**. If you notice the grade, take a third off.

## 4. Tools
- **Ready looks:** `{"look": "warm print", "amount": 0.7}` in `edit`. **By hand:** the effect `grade`, on one layer or on an adjust layer over everything.
- **Log footage** is grey until Jatraa knows how it was recorded: `color {"recorded": "S-Log3", "on": ["shot"]}`. Do it before any grading.
- **A reference:** `color {"like": "photo"}` gives the film, or one clip with "on", the colours of another picture or of a moment of the film. It matches brightness and colour, not the direction of light. Look at it, and lower the amount if it goes too far.
- **Highlights:** `color {"view": "film"}` lets light above white roll off as on film (ACES 2.0). Good for glow, lamps and shaders. It also darkens middle tones a little and shifts brand colours, so leave it off for flat graphics.
- **For other programs:** `color {"save": "look"}` writes the look as a .cube file.
- A LUT expects the same kind of picture it was made for. A log LUT on ordinary video breaks it.
- **Brand colours:** grade a still that shows them, then measure. If they move, protect them or lower the strength.
- Deliver once, from the source. Grading an already compressed file twice shows bands.

## Check
- Put the strip of finished shots beside the colour script.
- `measure color`: notes answered, or intended and recorded.
- View on a phone at half brightness, and once in grey.
- Compare with the ungraded film. If the grade does not clearly help, leave it out.
