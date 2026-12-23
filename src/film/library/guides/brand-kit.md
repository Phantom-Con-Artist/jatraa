# A real brand, for real

For any film about a real product, company or person, before the direction. A look that is only close to a brand is generic at best and an imitation at worst: every value needs a source.

## 1. Learn the product
Write down the facts the film may use: what it is, who it is for, what it does (as verbs), the exact words it uses about itself, and what you may not claim. Sources are the owner's words, their documents, the official site. Nothing is invented.

## 2. Find the sources, in this order
1. **Files from the owner:** logo, mascot, typefaces, colours. If the person is there, ask for them first, once.
2. **The product itself.** Apps and packages bring their own logos and style sheets. Read colours from the fills of the SVG logo and from style variables, and note the file.
3. **The official brand or press page.** Text of a page often comes without its styles: say plainly what you could not see. Slogans are voice, not rules.
4. **Nothing found:** words only, in neutral colours, and say that it is unofficial. Do not rebuild a real brand's colours, logo or mascot from memory.

## 3. Put it into the film
```json
{"film": {"brand": {"colors": ["#e2472b", "#101014", "#f6f0e6"], "fonts": ["Archivo"], "notes": "Red from the fill of logo.svg, ink from the site's --ink. Keep the logo 48 px clear on all sides, never below 120 px wide. Say: folds flat. Never say: foldable"}, "values": {"accent": "#e2472b", "ink": "#101014", "paper": "#f6f0e6"}}}
```
`check` then tells which colours and typefaces are not among them. Add logo, mascot and fonts with `media`, with their source as `note`. Only the person can lock parts of the brand; what is locked stays as it is.

## 4. Rules
- **Logo and mascot as they came.** Never redraw, recolour, stretch or outline them. Move, scale and turn a mascot only as a whole, unless it came in parts. Keep its clear space and least size.
- **Typefaces are part of the brand.** Without a licence for one, choose a relative and say so.
- **Voice.** Use the product's own words. No new slogans, no made-up numbers, no made-up customers.
- **Motion comes from the product:** a caret that blinks, a hinge that turns, a page that flips. Not from a preset.
- **More colours** than the brand has are made to serve it: `library {"palette": {"colors": [...]}}` fills the missing roles without touching the given ones.
- Trademarks of others stay in this film's folder. Publishing them needs their owner's permission, and that is for the person to decide.

## 5. Before you call it done
Look at the logo in full size: whole, straight, clear of everything else. Say which values you could not confirm.
