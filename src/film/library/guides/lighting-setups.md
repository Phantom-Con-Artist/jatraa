# Lighting setups

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

## 1. Position decides what light says
Angles go around the subject from the camera (`az`: 0 at the camera, 90 to camera left, 180 behind) and above its centre (`el`).
| Key from | Does | Use |
|---|---|---|
| the camera (az 0, el low) | flattens; shows colour, hides form | catalogue, high key |
| 30 to 45 degrees, a little above | soft modelling of shape | the default start (three-point) |
| 90 degrees, the side | splits light and dark; shows form | drama, duality |
| 80 to 90 degrees, grazing (el 5 to 15) | every grain and fibre throws a shadow | wood, paper, fabric, stone |
| behind (az 135 to 180) | rim or silhouette; separation | reveals, glass, outlines |
| above (el 80 to 90) | calm tabletop; dark undersides | products on a table, food |
| below (el under 0) | unnatural, eerie | horror; a product glowing from below |

[B: B&H, xo3d, StudioBinder]

## 2. Ratios
Key to fill: high key 1:1 to 1.5:1, flattering 2:1, drama 4:1, low key 8:1 or more. Corporate work often sits near 1.5:1. [B: Adobe, Videomaker] Judge the ratio on a rendered frame, not in the scene file: the dark side must still read where the story needs it.

## 3. Size and distance
A large or close source is soft, with soft shadows and broad highlights; a small or far one is hard. Move the light, not only its power: a close light falls off fast across the set, which is what makes a wall interesting. [B]

## 4. Named setups
library "lights" lists 21 set-ups, and each by its name tells its lights and what it is good for.
- People, mascots, sculpted things: three-point, high-key, low-key, rembrandt, loop, butterfly, split.
- Shape first: rim-silhouette, silhouette-on-bright.
- Mood and place: raking-texture, window-light, hard-sun, motivated-practical, colour-contrast, under-light.
- Products: top-light-tabletop, gradient-strip, white-line-glass, black-line-glass, backlit-liquid, light-sweep-reveal.

## 5. Glass
Glass shows what it reflects and what is behind it, never the light that hits it. [B: Sekonic, from Glenn Rand]
- **White line** (bright edges on black): a black ground; tall, thin cards lit behind and to each side; no light on the glass face; flags in front, angled away from the camera. Cards further back and nearer the tangent put the line nearer the edge; narrower, more distant cards give thinner lines. Black acrylic under the base wraps the line around it.
- **Black line** (dark edges on bright): one diffuse panel behind, narrower than the frame, with black flags closing in around the glass. A panel that is too wide makes white edges and flare.
- The two can be composited. A liquid's colour comes from light passing back through it: put a reflector cut to the bottle's shape behind it, and light the label from the front on its own.

## 6. Metal and gloss
Shiny surfaces show the room, so design what they reflect: a dark room, two to four bright cards, and black cards for contrast lines. [B]
- **Gradients:** light a scrim at an angle. A steep angle gives a short, abrupt gradient; a shallow one a long, soft one. A softbox blocked down to a strip gives a visible gradient. [B: Lightmap, DIYPhotography]
- Side light suits metal; hang a large scrim close and low over chrome. Round sources show as dots.

## 7. Light over time
Light is an actor. Plan what changes and on which beat: a sweep travels the body (`light-sweep-reveal`), a practical switches on (`practical-switch`), slats cross the frame (`blind-shadow-wipe`), the scene falls to dark (`lights-out-cut`). Motivated light comes from something in the world (a lamp, a screen, the product): put the hidden key on the line from that source to the subject.

## 8. Flat styles
2D and 2.5D fake light by the same rules: a pool of light behind the subject, a thin rim on the side away from the key, cast shadows that agree on one direction, texture that darkens in its grooves under raking light. Keep one key direction per scene.

## Check
On the squint sheet: does the subject part from the ground by light alone? Do all the shadows agree on where the key is? Glass: are the edges drawn and the face clean? Metal: are the highlights long and clean, not dots? Low key: is anything important lost in the dark? Does the ratio measured on a frame match the setup's?
