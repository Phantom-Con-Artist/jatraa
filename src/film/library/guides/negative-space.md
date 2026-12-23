# Negative space

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

Negative space is the deliberate absence of content: room around and between things, and in video also **time**: holds and silence. The aim is **signal over noise**. Every element earns its place, and every gap says something (these belong together; this is separate; look here).

## Principles
1. **One focal point per frame.** Give the hero the most room. Space around an element raises its importance more cheaply than size or colour. Two focal points need a stated reason.
2. **Every element pays rent.** For each: what question does it answer, what does it make clearer? If neither, remove it. Decoration stays only if it expresses a recorded product trait.
3. **Proximity before enclosure.** Group with space and alignment first; add a box, rule or card only when space cannot separate.
4. **Space follows hierarchy.** Gaps inside a group are smaller than gaps between groups (roughly 1.5 to 3 times).
5. **Reduce treatments, not content.** Noise comes more from many different sizes, colours, outlines and effects than from the amount of information. One consistent treatment is calmer than ten.
6. **Empty is not minimal.** Space must direct attention. A frame with little useful content is unfinished.
7. **Density is a choice per shot.** A dense spec screen and a single-object hero shot both obey 1 to 5.

## Time is space
- A **designed hold** gives the next beat room; the stillest moment sits right before the biggest. Declare holds; accidental stillness is dead air (motion tokens (library "motion-tokens")).
- **Silence** before an impact makes it bigger; if every move has a sound, none lands (sound (library "sound")).
- Do not start the next element before the hero has been seen: overlap moves, not meaning.

## Allowed
Generous margin around the hero and around key text; removing outlines, cards and icons once space separates; one accent use per region; secondary detail held back for a later shot; a shot with one word and one object.

## Banned (see bans (library "bans"))
Filling empty areas with blobs, particles, badge clusters or stock icons; every item boxed (card in a card, a shadow under everything); uniform gaps so grouping disappears; text shrunk to make a frame "breathe", or empty space covering for missing content; more than two focal points; ornamental labels, status dots and dividers on every beat; treatment sprawl; cramming the first frame with every message.

## Noise budget (it belongs into the film’s `plan`)
Starting values for a short piece; adjust with a reason, then measure.
| Measure | Starting budget |
|---|---|
| Distinct type sizes | no more than the named type roles (about 3 to 5) |
| Distinct text colours | no more than the palette's text roles (about 2 to 4) |
| Text blocks visible at once | 2, or 3 with a reason |
| Elements moving at once | one primary, up to two quiet secondaries |
| Focal candidates per frame | 1 (2 with a reason) |
| Decorative layers | 1 pattern bed at low contrast, or none |
| Radii, shadow styles | 1 to 2 each, named by role |

## Verify
1. **Squint test.** `look` and open `sheet-squint.png`: small, blurred, grayscale. The hero and groups must stand out; if everything is equally grey, hierarchy has failed.
2. **Removal pass.** List every decorative element in the key frame and the trait or task it serves; remove the ones with no answer and recapture.
3. **Phone check.** Judge at phone size: the hero and primary text must survive without crowding the safe area.
4. **Dead-air and pile-up curve.** `measure change` shows time with no declared hold and moments where too much moves at once.

Unmeasured items are `unverified`; a script cannot judge hierarchy.
