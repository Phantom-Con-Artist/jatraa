# Colour

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

If a brand kit exists, its palette is **locked**; the library below only fills gaps. Colour comes from the **product**, not the category. Every colour is written as **source, role, reason**: "orange, accent, taken from the product's own anodised panel".

How colour moves through the film, and grading: grade (library "grade"). Coloured light on materials: light (library "light").

## 1. Choose the structure before the hue
Changing the accent does not escape a default. Pick a **palette structure** first and record why: coloured ground; true white with full-colour blocks; dark ground lit by the product; two-ink print; the product's material as the ground; a data palette. Pure white or black is fine when a fact justifies it.

A video is a sequence, so it can use **two or three grounds**, and a colour can be **carried across a join** (an orange object that becomes the next scene's bar). Plan which colour travels.

## 2. Banned defaults (see bans (library "bans"))
Dark slate with a neon accent; purple-to-blue gradients; glow on text; black and gold for "luxury"; navy for finance; sage and terracotta for "craft"; cream with one rust accent. A category cliché is allowed only when the brand already owns it. Instead take the colours of the product's own world: material, packaging, place, interface, data.

## 3. Sanzo Wada partners
The palette library holds Wada's 348 printed colour combinations (1933 to 1934), measured for screens. Open it **after** you have a source pigment, never instead of one; a combination chosen because it is pretty has no because.
- Choose by the **need** (calm and wide lightness range, or one vivid colour with room), not by taste. Write the because.
- `adapt` maps colours onto ground, text, accent and support; a colour it had to invent is labelled derived.
- **Use one combination per piece.** Mixing two brings back the evenly spread palette.
- **Proportion decides.** Start with one dominant ground (about 60 to 70 percent of a frame), support (20 to 30), a sharp accent (5 to 10), then adjust from frames. Wada shows equal blocks; a frame never does.
- **Printed is not lit.** Values come from printed swatches; judge them on rendered frames and keep each adjustment's hue.
- **Keep it varied.** Record the combination and seed; `--exclude` earlier picks next time. If two builds in a row ended on Wada's muted printed look, change structure. Credit Wada when you publish the origin ("Wada combination 46, adapted").

## 4. Roles for video
Ground(s), text (primary and secondary), accent, support fills, and for 3D a **light** and a **shadow** colour. Keep them as film values, with one name for each role:
```
"palette": { "grounds": ["#0e1c18", "#ece6d6"], "text": "#f2efe4", "accent": "#ff7a3d",
  "support": ["#cfe3d8"], "source": "combination 46 adapted, orange from the product panel" }
```

## 5. Contrast and legibility
- Measure the **composited** colour the viewer sees: after opacity, blur, lighting, overlays, footage. For text over 3D or footage, sample the frame pixels behind the text. `check`.
- Body-size text needs 4.5:1; large text and meaningful non-text marks 3:1 (WCAG AA). Do not round 4.47 up to 4.5 or call a caption "large".
- Two colours that sing in print can sit at 1.1:1. Use such pairs for areas and illustration, never for text.
- **Never carry meaning by hue alone.** Pair it with words, shape or position.
- Keep text colour stable across a join so reading is not interrupted.

## 6. Colour in motion and delivery
- **Plan a colour script** before building: one swatch strip for the whole film (grade (library "grade")).
- **3D shifts colour.** Lighting changes a material's rendered colour; a join that hands a colour from 3D to a flat layer must match the **rendered** pixel, not the hex token. Sample the frame.
- **Gradients** only when they represent light, material or a data transition; record the stops. Dark gradients band in 8-bit; add light grain (motion tokens (library "motion-tokens")).
- **Colour range and tags:** deliver limited range with bt709 tags for the web; check a still after export for a washed-out shift.
- **Flashes:** no alternating high-contrast colour flashes (see bans 0.13).
- **Colour-vision check:** view the squint sheet in grayscale (`look with a small width`); status and emphasis must survive without hue.

## Check
Palette source recorded; contrast pairs measured on rendered frames; the squint sheet read; one combination used; the colour carried across any join matches its rendered value. Unmeasured pairs are `unverified`.
