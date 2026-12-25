# Web pages in the film

A `web` layer is a live page. It runs by the film's clock: CSS animations, transitions, timers, `requestAnimationFrame`, GSAP and React all stand where the playhead stands, and every export is the same. It is drawn again at each size, so a camera can go close and letters stay sharp.

**Take it for** real interfaces and websites, charts, maps, code, anything that lays itself out. **Do not take it for** titles, plain shapes and logos: text and shape layers move their letters and points one by one.

## 1. Where a page comes from
- `html`: the whole page as text, with its styles and scripts.
- `code`: a React component in TSX, `export default function Card({ title }) { … }`. Entries of `values` are its props.
- `src`: a file in the film's folder (such as `code/site/index.html`, or a React component in a `.tsx` file; it may import others), or the address of a website. A website is fetched once and kept in the film's folder, so the film works without the network and looks the same next year. Cookie banners, trackers and chats stay away.

`width` and `height` are the page's own pixels, as in a browser window. Lay an interface out at its real size, 1280 × 720 or 390 × 844, and make it larger with `scale`.

```json
{"add": {"id": "app", "type": "web", "width": 1280, "height": 720, "scale": 1.2, "radius": 16, "html": "<style>body{margin:0;font:16px Inter;padding:40px}.cta{background:#111;color:#fff;border:0;border-radius:10px;padding:14px 22px;font:inherit}.card{display:inline-block;width:220px;height:140px;margin:24px 24px 0 0;border-radius:14px;background:#f1efe9}.menu{display:none}.open .menu{display:block}</style><h1>Good morning</h1><input placeholder='Search'> <button class='cta' onclick='document.body.classList.toggle(\"open\")'>Get started</button><div class='menu'>Welcome</div><div class='grid'><div class='card'>One</div><div class='card'>Two</div><div class='card'>Three</div></div>"}}
{"add": {"id": "sales", "type": "web", "width": 640, "height": 360, "x": 500, "at": 9000, "code": "export default function Sales({ share }) { return <div style={{ height: 40, width: `${share * 100}%`, background: '#e2472b' }} />; }", "values": {"share": [[0, 0], [900, 0.8, "settle"]]}}}
```

## 2. See what is in it
You cannot guess the inside of a page. `measure {"what": "page", "at": 500}` lists its parts with **a selector for each**, their words, their places in the frame, and what can be clicked or typed into; `"within": ".grid"` tells one part in full. `look {"at": 500, "show": ["elements"]}` puts numbers on the same list. Take selectors from there.

## 3. Take parts out and move them
An `element` in the page is a layer like any other: it has a place, depth, effects, blending, motion blur and keys. `select` is CSS, `text=Get started`, or `role=button[name=Save]`. Values count from where the page has it, so `"y": [[0, 60], [500, 0]]` brings it in from below.

```json
{"add": {"id": "cta", "type": "element", "select": ".cta", "scale": [[1500, 1], [1900, 1.15, "settle"]]}, "in": "app"}
{"add": {"id": "cards", "type": "element", "select": ".card", "units": [{"by": "match", "from": {"y": 80, "opacity": 0}, "step": 90, "length": 600, "ease": "settle"}]}, "in": "app"}
{"add": {"id": "hello", "type": "element", "select": "h1", "text": "Good evening", "units": [{"by": "word", "from": {"y": 30, "opacity": 0}, "step": 80, "length": 500}]}, "in": "app"}
{"set": "cta", "z": 120, "rotationY": -12}
```

- `units` by `match` goes through all that the selector finds; by glyph, word or line through its letters.
- `text` changes the words and `style` the CSS; the page makes room around them. For a loading button: `"style": {"width": [[0, 150], [300, 48]]}`.
- Rules of other layers may read `cta.x`, `cta.left`, `cta.top`, `cta.w`: a line, a label or a camera stays on it even when the page moves it.

## 4. Use the page
`act` layers do what a person would: `click`, `hover`, `type`, `press`, `scroll`, `drag`, `choose`. The page answers with its own hover states, focus, menus and checks. A `pointer` goes from act to act by itself, at the speed of a hand. Times count in the page.

```json
{"add": {"id": "cursor", "type": "pointer", "size": 34, "ring": "#e2472b80"}, "in": "app"}
{"add": {"id": "search", "type": "act", "do": "type", "on": "input", "text": "Invoices", "at": 2200}, "in": "app"}
{"add": {"id": "press-cta", "type": "act", "do": "click", "on": "cta", "at": 3800}, "in": "app"}
```

The act happens at its `at`; the pointer arrives there before. Typing into the field that was just clicked leaves the pointer where it is. The answer lists when each key is struck, for the sound of the keys. Leave 600 to 900 ms between two acts far apart. When something cannot be found, the answer says WENT WRONG IN A PAGE and what there is instead.

**Order that reads well:** the pointer sets off, the camera follows; press; the page answers within 100 ms; hold 600 ms or more on the result. One action, one answer, one thing to look at. `{"frame": ".cta", "in": "app", "at": 3600, "length": 700, "fill": 0.4}` takes the camera there.

## 5. Scripts of your own
Everything a page does by itself already follows the film. For a drawing of your own (canvas, WebGL, charts) say what a moment looks like; then the film can go to any moment at once:

`jatraa.onFrame(({ t, seconds, width, height, values }) => { … })`, `t` in ms. `jatraa.values` and `var(--name)` hold what the film says in `values`. In React the props change with them.

Never let a frame depend on how often it was called. `Math.random` and `Date` are the same in every run.

## 6. Limits
- Movement that the page makes itself has no motion blur. What an `element` layer moves has.
- What a scrolling or clipping box cuts off stays cut when it is taken out.
- A part that is taken out lies above what covered it; `"lift": false` keeps it in the page.
- Pages behind a login cannot be fetched. Rebuild that screen as HTML: it is sharper, and nothing private gets into the film.
- Only show websites and brands the person may show.
