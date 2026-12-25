import { CURVES } from '../ease.ts';
import { FUNCTION_NOTES } from '../expr.ts';
import { FONTS } from '../fonts.ts';
import { COMMON, COPIES, EFFECTS, effectSpecs, MARKS, PART, PASSAGE_NOTES, SOUND_EFFECTS, TRANSITION, TYPES, type LayerType, type Passage, type Spec } from '../format.ts';
import { HARMONIES } from '../palette.ts';
import { LOOKS } from './looks.ts';
import { MOVES, type Move } from './moves.ts';
import { PIXEL_KINDS, PIXELS } from './pixels.ts';
import { TREATMENT_KINDS, TREATMENTS } from './treatments.ts';

/** The reference, written from the same tables that check every edit, so that it is never wrong. */
export const TYPE_NOTES: Record<LayerType, string> = {
  text: 'words: variable fonts, letters that move one after another, numbers that count',
  shape: 'rectangles, ellipses, polygons, stars and free paths; lines that draw themselves, outlines that morph',
  image: 'a picture or an SVG; with split an SVG arrives as named parts',
  video: 'a clip from the media',
  cels: 'drawings one after another: animation frame by frame',
  shader: 'a picture worked out for every pixel by GLSL code',
  web: 'a live web page or a piece of one: HTML, CSS and JavaScript, a React component, a project of files, or a website',
  element: 'a part of the page it lies in, found by a selector: moved, lifted out, restyled or rewritten by the film',
  act: 'what a person does in the page it lies in: click, hover, type, press, scroll, drag, choose. The page answers as it would to anybody',
  pointer: 'the mouse pointer of the page it lies in, or a finger: it goes from act to act by itself',
  group: 'layers that move, fade and play together; with a camera inside, a scene of its own',
  adjust: 'its effects change everything behind it',
  camera: 'looks at the film, or at the group it is in: pans, zooms, depth, focus',
  sound: 'a sound from the media, or one made here: whoosh, riser, impact, click, tick, swell, drone',
};

const plain = (value: unknown) => (value === null || value === '' || (typeof value === 'number' && Number.isNaN(value)) ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));

export function writeSpec(name: string, { kind, rest, unit, min, max, options, still, about }: Spec): string {
  const range = min !== undefined && max !== undefined ? `, ${min} to ${max}` : min !== undefined ? `, from ${min}` : max !== undefined ? `, up to ${max}` : '';
  const what = kind === 'choice' ? options!.filter(Boolean).join(' | ') : kind === 'number' ? '' : kind === 'flag' ? 'true or false' : kind === 'object' ? '' : kind;
  const usual = plain(rest);
  return `  ${name}  ${[what, usual && `${usual}${unit ? ` ${unit}` : ''}`, kind === 'number' && !usual && unit].filter(Boolean).join(', ')}${range}${still ? ', fixed' : ''}  ${about}`;
}
const table = (specs: Record<string, Spec>) => Object.entries(specs).map(([name, spec]) => writeSpec(name, spec)).join('\n');
const KEYS = 'Everything can move unless it says "fixed": give it keys [[time, value, ease], …] or {"expr": "…"}.';

function typePage(type: LayerType): string {
  const own = TYPES[type] as Record<string, Spec>;
  const shown = !['sound', 'camera', 'adjust', 'act', 'pointer'].includes(type);
  const more: Partial<Record<LayerType, string>> = {
    text: 'Fonts: library "fonts". Letters, words and lines one after another: library "units". A line of text is only wrapped when width is set.\nx and y place its middle. To keep its left edge where it is, however long the words get: "pin": "left", "x": 120 puts that edge 120 px from the left side of the frame; "top-left", "right" and the others work the same way.\nA number that counts: "text": "{comma(round(value))}" with keys on value, or {"move": "count", "on": id}.',
    shape: 'A path is drawn around its own 0,0. Keys on path morph it: keep the number and order of the points. A path of several parts (M … M …) morphs part by part, in their order. "morph": "bend" lets a line keep its length while it curls up, as when a chart becomes a ring.\nNumbers in a path can be rules: "M {a.cx} {a.cy} L {b.cx} {b.cy}" on a shape at 0,0 always joins a and b, "M 0 0 Q 100 {sin(t * 3) * 40} 200 0" swings.\nTo draw a line on: {"move": "draw", "on": id}. trimStart and trimEnd run through all parts one after the other, as if they were one line.',
    image: 'Give width or height to size it. {"add": {"type": "image", "svg": "<svg …>", "split": true, …}} brings an SVG in as a group whose parts are layers with the names they have in the SVG.',
    group: 'With track it holds clips that follow one another: library "tracks". Otherwise at and length count within the parent. When a camera is inside, the group is filmed on its own and shown as a flat picture of its width and height, or of the whole frame.',
    adjust: 'Put it on top. With a matte it changes only a part of the picture; opacity says how much.',
    camera: 'x, y and zoom frame the picture; z, rotationX and rotationY need layers at different z to show. One camera for the film, one for each group.',
    video: 'To cut footage, put it on tracks with {"clip": …}: library "cutting". skip is where in the file it begins.',
    cels: 'Add drawings with {"draw": id, "at": time, "svg": "<svg …>"}. library "drawing" shows how.',
    sound: 'A made sound lands with its loudest moment on lands, so {"add": {"type": "sound", "make": "impact", "lands": "drop"}} sits exactly on the marker. role decides who gives way: music ducks under voice.',
    shader: 'Write vec4 paint(vec2 p, vec2 uv, float t). p is film pixels from the middle, uv 0 to 1 from the top left, t seconds. Return linear light and alpha; the colour is not multiplied by alpha. Entries of values arrive as uniforms of the same name: numbers as float, colours as vec3. Helpers: rand(p), noise(p) and fbm(p), 0 to 1, for vec2 or vec3; fbm(vec3, octaves); turn(angle) is a mat2; mixColor(a, b, share) mixes as the eye sees; edge(d) is 1 inside and 0 outside of a distance in pixels, with a smooth border; uScale is output pixels per film pixel.',
    web: 'All of it runs by the film’s time. measure "page" lists what is in it. Its layers are parts of the page (element), what a person does there (act), and a pointer: {"add": {…}, "in": id}. library "web-pages" tells how.',
    element: 'Goes into a web layer: {"add": {"type": "element", "select": ".cta"}, "in": "page"}. x, y, scale and the rest count from where the page has it. library "web-pages" tells how.',
    act: 'Goes into a web layer, times counting in the page. library "web-pages" tells how.',
    pointer: 'Goes into a web layer, one for each. It needs nothing but the acts beside it.',
  };
  return [`${type}: ${TYPE_NOTES[type]}`, more[type] ?? '', shown || type !== 'adjust' ? KEYS : '', '', table(own), ...(shown ? ['', 'It also has everything in library "common": place, size, rotation, opacity, blur, blend, matte, path, clock, copies, effects.'] : type === 'camera' ? ['  x, y, z, rotation, rotationX, rotationY  as other layers have them'] : [])].filter((line, i, all) => line || all[i - 1]).join('\n');
}

const params = (move: Move) => Object.entries(move.params).map(([name, spec]) => writeSpec(name, spec)).join('\n');
const moveLine = ([name, move]: [string, Move]) => `  ${name}  ${move.about}${move.on ? ` (${move.on.join(', ')})` : ''}`;

export const DECORATED: Record<string, string> = {
  settle: 'arrives fast and comes to rest slowly: the usual one for entrances', travel: 'starts and stops with weight, for what crosses the frame', drive: 'pushes off quickly and brakes long, for heavy things', fall: 'gathers speed as if dropped',
};

const PAGES: Record<string, { about: string; text(): string }> = {
  layers: { about: 'the layer types', text: () => `Layer types\n${Object.entries(TYPE_NOTES).map(([type, about]) => `  ${type}  ${about}`).join('\n')}\n\nlibrary "text", "shape" and so on list what each can do; library "common" what all of them share.` },
  common: { about: 'what every layer that can be seen has', text: () => `Every layer that can be seen has:\n${table(COMMON)}\n\nand at and length (when it starts and how long it stays, in ms, within its parent), effects, units.\n${KEYS}` },
  tracks: {
    about: 'clips on tracks: every edit for cutting footage',
    text: () => `Tracks: groups that hold clips, which lie on whole frames, follow one another and never overlap
A track is {"type": "group", "track": "picture"} or "sound". V1, V2 … and A1, A2 … are made when they are named or needed. A clip is any layer; its at counts in the film, or in the group the tracks are in.
Picture and sound of one file have the same link and are edited together, unless "alone": true. Times are times of the film, except from and to of a new clip, which count in the file.

{"clip": …}  puts something on the tracks: a file by its media id, a new layer {"type": "text", …}, or a list of them
    from, to or length  the part of the file      at  where, in the film; without it after what is there
    how  append | insert (makes room) | overwrite (cuts away what is there) | top (on a track above)      on  "V2" or ["V2", "A3"]
    sound  false or "only"      as  its name      in  a group with tracks of its own      other properties go to the clip
    instead  a clip whose place, length and effects it takes; ripple when the new file is shorter
{"trim": id, "from": 1200, "to": 4000}  new start or end      ripple  what comes later keeps close      alone
{"roll": id, "by": 200}  moves the cut before it, or with "edge": "end" the one after it; also "to": time      alone
{"slip": id, "by": 300}  shows a later part of the file in the same place      alone
{"slide": id, "by": -400}  moves it between its neighbours, which get longer and shorter      alone
{"speed": id, "by": 2}  twice as fast, 0.5 half, -1 backwards, 1 as it was made: it shows the same and gets shorter or longer      length  or how long it shall last      reverse  true or false
    keys  a ramp, [[0, 1], [800, 3, "smooth"]]      ripple      alone      Layers beside the tracks take it too: videos, sounds, groups, shaders
{"freeze": id, "T": 5000, "length": 1000}  holds the picture of that moment, and what comes after moves on      without length the rest of the clip stands still      as
{"transition": id, "type": "dissolve", "length": 500}  how it takes over from the clip before it: library "transitions"
{"split": id, "T": 5000}  cuts in two; a track or a list works too      as  name of the second part      alone
{"remove": id}  leaves a gap; ripple closes it      alone
{"cut": [from, to]}  takes a stretch of time out of all tracks      gap: true leaves it empty      on  only these tracks      in
{"close": true}  closes gaps where nothing else is; "V1" those of one track, with "at" the one there
{"shift": id, "by": 500}  moves clips, where there is room      on  another track      how: "overwrite"      ripple  moves all that comes later as well      alone
{"order": id, "before": other}  or after: clips on one track change places
{"copy": id}  another one right after it; or at a time with "at" and "how", on another track with "on"
{"group": [ids], "as": "opening"}  makes one clip of several, with tracks inside; {"ungroup": "opening"} opens it
{"land": id, "on": "drop"}  its cut, or what moves in it, arrives there
{"file": id, "about": "12-16 s how it began"}  what is in a file, for everyone who works with it      name  what people call it      note  its origin and licence      remove: true  takes it out when nothing uses it

Of a track: {"set": "A2", "steady": true} lets it stay as it is when time is put in or taken out elsewhere, as music does by itself; locked keeps everyone away from it; hidden switches it off.
With a ripple, layers beside the tracks and markers follow too; beats stay with the music. The film ends with its clips and grows with them; a length that is set in the same step holds. Clips lie on whole frames, so for cuts on a beat give each its at, or roll the cuts there afterwards.`,
  },
  transitions: {
    about: 'how one clip of a track becomes the next: dissolve, dip, wipe, push and more',
    text: () => `Transitions: the clips stay where they are, and for its length both are seen, and heard
{"transition": id, "type": "wipe", "length": 600, "angle": 90}  where this clip meets the one before it. With nothing before it, it comes out of what lies behind
    for a list of clips at once, or for "V1": every cut of that track      "edge": "end"  where the clip goes
    "type": "cut"  makes a plain cut of it again      "alone": true  leaves the sound that is cut with it as it is
{"clip": "street", "transition": "dissolve"}  comes with a new clip; {"set": id, "transition": {…}} works too

Kinds, and the fields that say more about each
${Object.entries(PASSAGE_NOTES).map(([name, { about, uses }]) => `  ${name}  ${about}${uses.length ? `: ${uses.join(', ')}` : ''}`).join('\n')}

Fields, none of which can move
${table(TRANSITION)}
  ease  how it gets from one to the other: library "eases". Pushes and slides start and stop with weight, the others go evenly

Each clip plays on for its half of the time, so its file needs that much more: before its start, or after its end. Where there is nothing more, its picture stands still, and the answer says so.
Sound that is cut at the same place fades across along with it. On a sound track {"transition": id, "length": 400} is a crossfade.
A clip that is cut anew keeps its transition with the end it belongs to. For layers beside the tracks, library "moves" has joins from one scene to the next.`,
  },
  values: {
    about: 'named colours and numbers that many layers share, and one animated number that drives them all',
    text: () => `Values of the film: {"film": {"values": {"accent": "#ffcf6b", "open": [[0, 0], [900, 1, "settle"]]}}}
"$accent" stands for it wherever a colour or a number can be: changing the value changes all of them. null takes one out.
A path can be one too: {"film": {"values": {"route": "M0 0 L 400 90"}}}, then "path": "$route" for the line and "along": "$route" for what travels on it.
A number can have keys, its times counting in the film. Then it is one lever for many layers, such as all bars of a chart:
{"set": "bar", "scaleX": "$open"}   {"set": "bar", "width": {"expr": "open * 640"}}   {"set": "label", "text": "{round(open * 100)} %", "x": {"expr": "bar.right + 40"}}
{"key": "$open", "at": 2400, "v": 0.5}  one key more      {"film": {"values": {"open": {"expr": "smooth(0, 1, T / 3)"}}}}  or a rule
Shaders and web pages have values of their own, which can follow one of the film: library "shader", "web". Rigs for characters: library "rigs".`,
  },
  copies: { about: 'one layer many times', text: () => `copies: {…} repeats a layer\n${table(COPIES)}\n\nunits with "by": "copy" move the copies one after another. In rules, i is the number of a copy and n the count.` },
  units: {
    about: 'letters, words, lines, copies and children that move one after another',
    text: () => `units: a list, each entry moves the parts of a layer
  by  glyph | word | line on text, child on a group, copy on a layer with copies
  from  {…} where parts come from     to  {…} where they leave to     add  {…} how they differ while in range
      each has any of x, y, z, rotation, rotationX, rotationY, scale, scaleX, scaleY, skew, opacity, blur, color; numbers, or rules with i (its number) and n (the count)
  at  ms, when the first part starts; parts with only to start so that they are gone at the end of the layer, unless at says when      step  ms from one part to the next      within  instead of step: all have started by then
  length  ms each part takes      ease  how      order  forward | backward | center | edges | random      seed  for random
  clip  true hides a part until it is over its line: lines that rise from an unseen edge
  only  [0, 3] only these parts      range  {start, end, feather} from 0 to 1 along the text, can move: a wave that runs through it
Example: {"set": "title", "units": [{"by": "glyph", "step": 24, "length": 600, "ease": "settle", "from": {"y": 60, "opacity": 0}}, {"by": "word", "only": [1], "add": {"color": "$accent"}}]}`,
  },
  effects: { about: 'what can be done to the picture of a layer', text: () => `Effects, in the order they are listed on the layer\n${Object.entries(EFFECTS).map(([name, { about, params: p }]) => `  ${name}  ${about}: ${Object.entries(p).slice(0, 8).map(([key, spec]) => `${key} ${plain(spec.rest)}`).join(', ')}${Object.keys(p).length > 8 ? ', …' : ''}`).join('\n')}\n\nSet one by its name: {"set": id, "glow": {"radius": 60}}. Move one of its numbers: {"key": "id.glow.radius", …}. Take it off: {"remove": "id.glow"}. Two of a kind need ids: {"type": "glow", "id": "rim"}.\nOnly on a part of the picture, or on one colour: library "masks". How much of it counts: "mix".` },
  masks: {
    about: 'an effect on a part of the picture: inside a shape, or on one colour',
    text: () => `Masks: every effect, a grade as well as a blur, can work on a part of the picture only
{"set": "shot", "grade": {"exposure": -0.6, "mask": "line", "maskY": -120, "maskSoftness": 300}}  a darker sky
{"set": "shot", "blur": {"radius": 30, "mask": "ellipse", "maskX": 210, "maskY": -80, "maskWidth": 180, "maskHeight": 240}}  a face nobody is to know
{"set": "shot", "grade": {"saturation": 1.3, "pick": "#2f7f9d", "pickHue": 20}}  only the blue-green of the water

${table(PART)}

A shape and a colour together mean this colour inside this shape. Pixels are those of the layer itself, from its middle; on an adjust layer those of the frame.
Two parts that change in different ways are two effects with ids: {"type": "grade", "id": "face", …}. Keys on maskX, maskY, maskScale and maskRotation let a shape go along with what moves.
See what it works on: look {"reveal": "shot.grade"} leaves that part in colour and turns the rest grey. The colour to pick: palette {"from": …} here, or measure color.`,
  },
  mixing: {
    about: 'effects on sounds and sound tracks, treatments, loudness of the film',
    text: () => `Sounds, sound tracks and groups of sounds have gain (dB), pan and effects; fades and duck belong to them too. What is on a track is heard through the effects of its clips first, then through those of the track.
{"treatment": "clear voice", "on": "A1"}  a ready-made chain of ordinary effects      amount  0 to 1      null takes it off. Noise reduction stays
{"set": "A1", "eq": {"cutLow": 80, "highMid": 3}}  one effect by its name      {"key": "A1.eq.cutHigh", …}  moves one of its numbers      {"remove": "A1.eq"}
{"key": "music.gain", "at": 4000, "v": -18}  loudness that moves      {"film": {"loudness": -16}}  what finished files are brought to, in LUFS: -14 unless said, null leaves it as mixed

Effects, in the order they are listed on the sound
${Object.entries(SOUND_EFFECTS).map(([name, { about, params: p }]) => `  ${name}  ${about}: ${Object.entries(p).slice(0, 6).map(([key, spec]) => `${key} ${plain(spec.rest)}`).join(', ')}${Object.keys(p).length > 6 ? ', …' : ''}`).join('\n')}
mix, 0 to 1, says how much of an effect counts.

Treatments
${TREATMENT_KINDS.map(([kind, title]) => `${title}\n${Object.entries(TREATMENTS).filter(([, t]) => t.kind === kind).map(([name, t]) => `  ${name}  ${t.about}. For ${t.for}`).join('\n')}`).join('\n')}

You cannot hear it, so measure sound: it tells the loudness, peak, gain and effects of every sound track, and by how much a file is turned up or down.`,
  },
  moves: { about: 'ready-made movements', text: () => `${([['in and out', 'In, or out with "out": true'], ['accent', 'Accents, at a moment'], ['loop', 'For as long as the layer is there'], ['camera', 'The camera (without "on" the film’s own, added when there is none)'], ['join', 'From one scene to the next: {"move": …, "on": scene, "to": next scene}']] as const).map(([kind, title]) => `${title}\n${Object.entries(MOVES).filter(([, m]) => m.kind === kind).map(moveLine).join('\n')}`).join('\n\n')}\n\nAll take "at" (from the layer’s start) or "T" (film time), and "length". Several layers in "on" start one after another, "step" apart. library "rise" lists the settings of a move.\n\nA move leaves nothing but ordinary keys, rules, units and effects on the layer. To take it off, give those properties a plain value again, after a shake {"set": "title", "x": 0, "y": -40, "rotation": 0}, or take back its step: history {"do": "undo", "step": 12}.` },
  eases: {
    about: 'how a value gets from one key to the next',
    text: () => `Eases\n${Object.entries(DECORATED).map(([name, about]) => `  ${name}  ${about} [${CURVES[name]!.join(', ')}]`).join('\n')}
  linear  even speed: only for what runs at a constant rate
  hold  stays, then jumps at the key
  smooth  runs through a key without stopping, for paths over several keys
  spring(0.6)  overshoots and swings out; the number is the damping: 1 never overshoots, 0.3 swings for long. It settles by its key; spring(3, 0.4) has a pitch of its own, 3 swings a second, and may take longer
  bounce.out  elastic.out  steps(4)
  [x1, y1, x2, y2]  any cubic bezier
  GSAP names: ${Object.keys(CURVES).filter((name) => name.includes('.')).join(', ')}
An ease belongs to the key it arrives at. Without one it is power2.inOut.`,
  },
  rules: { about: 'values that follow a rule instead of keys', text: () => `Rules: {"expr": "…"} for a number or a colour; {…} inside a text, and for the numbers of a path: "M 0 0 L {ball.cx} {ball.cy}"\nNames: t seconds since the layer began, T since the film began, value what the keys say or the plain value that was there before, i and n number and count of a part or copy, id.property of another layer (parent.x, self.x), its edges and its middle as they are drawn (title.right, title.w, train.cx: what travels along a path has its place there, not in x), the edges of the frame (film.left, film.width), a film value by its name.\nSigns: + - * / % ^ < > <= >= == != && || ! and a ? b : c\nFunctions: sin cos tan atan2 abs floor ceil round sqrt pow exp log sign hypot mod mix(a, b, share) pingpong(x, top) min max\n${FUNCTION_NOTES.map((note) => `  ${note}`).join('\n')}\nExamples: {"expr": "value + wiggle(1.5, 8)"}   {"expr": "follow(ball.x, 2, 0.5)"}   text "{comma(value)} people"` },
  fonts: { about: 'the typefaces that come along', text: () => `Fonts\n${FONTS.map((f) => `  ${f.family}  ${f.about}`).join('\n')}\nAny other font: add its file with media, then use its family name.` },
  looks: { about: 'colour gradings for the whole film', text: () => `Looks: {"look": "warm print", "amount": 0.7}\n${(['natural', 'film', 'mood', 'one colour', 'graphic'] as const).map((kind) => `${kind[0]!.toUpperCase()}${kind.slice(1)}\n${Object.entries(LOOKS).filter(([, l]) => l.kind === kind).map(([name, l]) => `  ${name}  ${l.about}. For ${l.for}`).join('\n')}`).join('\n\n')}\n\nEach becomes an adjust layer over the whole film with ordinary effects (grade, grain, glow, …) that you can change one by one; its opacity is the amount. {"look": null} takes it off. One look for the whole film, at partial strength: if you notice it, take a third off. library "grade" is the guide to colour over time, library "lut" is for .cube files.` },
  cycles: {
    about: 'pictures and halftones that move because their colours run: water, fire, rain, signs, surfaces for titles',
    text: () => `Pixel motion: every pixel or halftone dot stays where it is, and the colours run through it
{"pixel": "waterfall"}  a layer of its own      as, in, at, length  as for any layer
{"pixel": "molten", "on": "title"}  on layers that are there      {"pixel": null, "on": "title"}  takes it off
{"pixel": "sea", "mark": "dot"}  any of them printed as a halftone: ${MARKS.filter((m) => m !== 'square').join(', ')}
size  of a pixel or dot      speed  colours a second, below 0 backwards      colors  a gradient of your own, best with one end like the other

${PIXEL_KINDS.map(([kind, title]) => `${title}${kind === 'surface' || kind === 'halftone' ? ', on a layer or filling the frame' : ', layers of their own'}\n${Object.entries(PIXELS).filter(([, p]) => p.kind === kind).map(([name, p]) => `  ${name}  ${p.about}. For ${p.for}`).join('\n')}`).join('\n')}

Each is an ordinary effect, so everything in it can be changed: library "cycle". Your own drawings, night and day, beats and loops: library "pixel-motion".`,
  },
  harmonies: { about: 'how a palette spreads around the colour circle', text: () => `Harmonies for library {"palette": {"base": "#e2472b", "harmony": "triad", "ground": "dark"}}\n${Object.entries(HARMONIES).map(([name, { about }]) => `  ${name}  ${about}`).join('\n')}\nground: dark, light or colour. strength: 1 as strong as the base, 0.5 half. The answer has the roles bg, surface, text, soft, accent, second, third and onAccent, ready to put into film.values. Also: {"palette": {"from": "photo"}} takes the colours of a picture, {"palette": {"wada": 214}} one of Sanzo Wada’s 348 combinations, {"palette": {"near": "#e2472b"}} finds those that hold a colour like it.` },
};

/** The page for a word, or null when there is none. */
export function page(word: string): string | null {
  const own = PAGES[word];
  if (own) return own.text();
  if (word in TYPES) return typePage(word as LayerType);
  const look = LOOKS[word];
  if (look) return `${word}: ${look.about}. For ${look.for}.\n{"look": "${word}", "amount": ${look.amount ?? 1}} sets these effects on an adjust layer:\n${look.effects.map((e) => `  ${JSON.stringify(e)}`).join('\n')}`;
  // Some words are also a way from one clip to the next.
  const passage = PASSAGE_NOTES[word as Passage];
  const between = passage ? `\n\nBetween clips on a track {"transition": id, "type": "${word}"} does it: ${passage.about}. See library "transitions".` : '';
  const effect = EFFECTS[word];
  if (effect) return `${word}: ${effect.about}\n${table(effect.params)}\n\n{"set": id, "${word}": {…}} puts it on a layer. mix, mask, pick and what belongs to them, for a part of the picture: library "masks".${between}`;
  const heard = SOUND_EFFECTS[word];
  if (heard) return `${word}: ${heard.about}\n${table(effectSpecs(word))}\n\n{"set": id, "${word}": {…}} puts it on a sound or a sound track. See library "mixing".`;
  const treatment = TREATMENTS[word];
  if (treatment) return `${word}: ${treatment.about}. For ${treatment.for}.\n{"treatment": "${word}", "on": id} sets these effects on a sound or a sound track:\n${treatment.effects.map((e) => `  ${JSON.stringify(e)}`).join('\n')}`;
  const pixel = Object.hasOwn(PIXELS, word) ? PIXELS[word] : undefined;
  if (pixel) return `${word}: ${pixel.about}. For ${pixel.for}.\n{"pixel": "${word}"${pixel.code ? '' : ', "on": id'}} ${pixel.code ? 'makes a layer with a drawing and' : 'sets, or without "on" makes a full frame with,'} this effect:\n  ${JSON.stringify({ type: 'cycle', ...pixel.cycle })}`;
  const move = MOVES[word];
  if (move) return `${word}: ${move.about}\nA ${move.kind === 'join' ? 'join from one scene to the next' : move.kind === 'in and out' ? 'way in or out' : move.kind === 'camera' ? 'camera move' : move.kind}${move.on ? ` for ${move.on.join(' and ')} layers` : ''}${move.length > 1 ? `, usually ${move.length} ms` : ''}.\n${params(move)}\n\n{"move": "${word}"${move.kind === 'camera' ? '' : ', "on": id'}${move.kind === 'join' ? ', "to": next' : move.kind === 'accent' ? ', "at": 1000' : ''}}${between}`;
  if (passage) return `${word}: ${passage.about}\nA transition from one clip of a track to the next: {"transition": id, "type": "${word}"}\n${table(Object.fromEntries(['length', 'align', ...passage.uses].map((name) => [name, TRANSITION[name]!])))}\n\nlibrary "transitions" tells more.`;
  return null;
}

/** Other words for a page, and words of the edit language that a page explains. */
const ALSO: Record<string, string> = { pixel: 'cycles', cycling: 'cycles', particles: 'copies', repeat: 'copies', expr: 'rules', expression: 'rules', expressions: 'rules', keyframes: 'eases', easing: 'eases', variables: 'values', letters: 'units', stagger: 'units', typography: 'fonts', shake: 'shake', depth: 'camera', parallax: 'camera', route: 'values' };
export const otherwise = (word: string): string | null => ALSO[word] ?? (Object.hasOwn(PAGES, `${word}s`) ? `${word}s` : null);

/** A property of layers by its name, such as trimEnd, whichever layers have it. */
export function property(word: string): string | null {
  const tables: Array<[who: string, page: string, specs: Record<string, Spec>]> = [['every layer that can be seen', 'common', COMMON], ...Object.entries(TYPES).map(([type, specs]): [string, string, Record<string, Spec>] => [`${type} layers`, type, specs])];
  const found = tables.flatMap(([who, from, specs]) => Object.entries(specs).filter(([name]) => name.toLowerCase() === word.toLowerCase()).map(([name, spec]) => ({ who, from, line: writeSpec(name, spec) })));
  return found.length ? `${found.map(({ who, line }) => `Of ${who}\n${line}`).join('\n')}\n\n${found.slice(0, 4).map(({ from }) => `library "${from}"`).join(', ')} ${found.length > 1 ? 'have' : 'has'} what goes with it.` : null;
}

export const PAGE_NOTES: Array<[string, string]> = Object.entries(PAGES).map(([name, { about }]) => [name, about]);

/** Every word there is a page for, with a line about it. */
export function words(): Array<[string, string]> {
  return [...PAGE_NOTES, ...Object.entries(TYPE_NOTES), ...Object.entries(EFFECTS).map(([name, { about }]): [string, string] => [name, `effect: ${about}`]), ...Object.entries(SOUND_EFFECTS).map(([name, { about }]): [string, string] => [name, `effect on sounds: ${about}`]), ...Object.entries(TREATMENTS).map(([name, t]): [string, string] => [name, `treatment of sounds: ${t.about}. For ${t.for}`]), ...Object.entries(LOOKS).map(([name, l]): [string, string] => [name, `look: ${l.about}. For ${l.for}`]), ...Object.entries(PIXELS).map(([name, p]): [string, string] => [name, `pixel motion: ${p.about}. For ${p.for}`]), ...Object.entries(PASSAGE_NOTES).map(([name, { about }]): [string, string] => [name, `transition between clips: ${about}`]), ...Object.entries(MOVES).map(([name, m]): [string, string] => [name, `${m.kind === 'join' ? 'join' : 'move'}: ${m.about}`])];
}
