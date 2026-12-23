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
Looks: `clean`, `warm-print`, `cool-night`, `soft-day`, `silver`, or your own `.json` (exposure, temperature, contrast, pivot, shadows, highlights, saturation, black, shoulder). The `.cube` file opens in most editing and 3D programs.

- A LUT expects the same kind of picture it was made for. These expect **ordinary video**; a log or ACES LUT on ordinary video breaks it.
- **Brand colours:** grade a still that shows them, then measure. If they move, protect them or lower the strength.
- Deliver once, from the source. Grading an already compressed file twice shows bands.

## 5. Optional helpers (only if installed; never bundled)
Run `media` to see them. Ask before installing anything.
- **OpenColorIO** (BSD licence): real camera and ACES conversions, and checking colour configs. `library "looks"` bakes an ACES display transform for linear or ACEScct work, such as Blender renders. Not needed for graphics made in display colour.
- **G'MIC** (CeCILL licences, similar to the GPL): a large set of picture filters, good for **textures and stills**: paper, print, film character, worn surfaces. Find a filter with `gmic help <word>`. Prepare a texture once and animate it. Most filters flicker if run on every frame, so render two seconds and look before using one on video. Not tested with this skill.

## Check
- Put the strip of finished shots beside the colour script.
- `measure color`: notes answered, or intended and recorded.
- View on a phone at half brightness, and once in grey.
- Compare with the ungraded film. If the grade does not clearly help, leave it out.
