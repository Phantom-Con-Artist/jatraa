# Cutting footage

Footage goes on tracks. A track is a group that holds clips: they lie on whole frames, follow one another and never overlap. `V1`, `V2` … are for pictures, and a higher one covers a lower one; `A1`, `A2` … are for sound. You need not make them, they come with the first clip.

A clip is an ordinary layer: a piece of a file, a picture, a title, a shape or a whole group. It takes effects, keys, moves and mattes like any other layer. Titles and finishing layers that lie beside the tracks stay beside them.

The picture and the sound of one file are two clips that belong together. What happens to one happens to the other, unless you add `"alone": true`.

`library "tracks"` lists every edit with all it can take. This page is the way from raw clips to a finished cut.

## 1. Know the footage
`media` lists the files, `media {"see": "interview"}` shows nine moments of one, `measure {"what": "sound", "layers": ["interview"]}` tells where it is loud and where it is quiet. Write down what is in each file and where the good parts are before you cut. The person reads and searches these notes, and `media` lists them:
```json
{"file": "interview", "about": "Anna at the window. 12-16 s how it began, 30-36 s what changed"}
{"file": "street", "about": "2-5 s crossing, steady; before that the camera shakes"}
```

## 2. Put the story in order
Voice first. Send the whole assembly in one call: `from` and `to` count in the file, and each clip goes after the one before.
```json
{"clip": "interview", "from": "12s", "to": "16s"}
{"clip": "street", "from": 2000, "length": 3000}
{"clip": "interview", "from": "30s", "to": "36s", "as": "answer"}
{"clip": {"type": "text", "text": "One year later", "size": 150}, "length": 2000, "as": "later"}
```
The answer shows how the clips lie now: `V1  interview 0–4000 | street 4000–7000 | answer 7000–13000 | later 13000–15000`.

With `at`, a clip goes to a time of the film, and `how` says what becomes of what is there: `insert` makes room, `overwrite` cuts it away, `top` uses the track above.
```json
{"clip": "hands", "to": 1500, "at": "13s", "how": "insert"}
{"clip": "photo", "length": 1500, "at": "9s", "how": "top"}
{"clip": "street", "from": 8000, "instead": "hands"}
```
`"sound": false` leaves the sound out, `"sound": "only"` takes nothing else. Another file `instead` of a clip keeps its place, length and effects.

## 3. Trim
Start each shot on the action, and leave it as the meaning lands. Times of `trim` are times of the film.
```json
{"trim": "interview", "to": 3600, "ripple": true}
{"trim": "answer", "from": 7200, "ripple": true}
{"cut": [10500, 10900]}
```
With `ripple` everything later keeps close, titles and markers included. Without it a gap stays, or a neighbour has to be there to fill it. `cut` takes a stretch out of all tracks, such as a cough or a pause.

Four edits that change no other clip in time:
```json
{"roll": "street", "by": -200}
{"slip": "street", "by": 300}
{"slide": "photo", "by": 500}
{"split": "interview", "T": 2000}
```
`roll` moves the cut before a clip, so that one gets longer and the other shorter. `slip` shows another part of the file in the same place. `slide` moves a clip between its neighbours. `split` cuts in two and changes nothing by itself.

## 4. Take out and rearrange
```json
{"remove": "interview2", "ripple": true}
{"order": "street", "before": "interview"}
{"shift": "photo", "by": -300}
{"close": true}
```
`remove` without `ripple` leaves a gap, `close` closes gaps, all of them or the one at `at`. `order` lets clips change places, so there is no need to work out new times.

## 5. Let the sound lead
A cut is least noticed when picture and sound do not change together. Move the cut of the sound alone:
```json
{"roll": "answer_sound", "by": -400, "alone": true}
```
Now the answer is heard while the picture before it is still there (a J-cut). With `400` the sound before goes on under the new picture (an L-cut). Do it at most changes of speaker, by 200 to 800 ms.

## 6. Cover what jumps
Two parts of one shot side by side jump. Lay something over the cut with `"how": "top"`, for a second or more and beginning a little before it; or show the second part larger, which reads as another camera. The cut above left two parts of the answer:
```json
{"set": "answer2", "scale": 1.25, "y": 60}
```

## 7. Music and rhythm
Music gets a track of its own that is `steady`: time put in or taken out elsewhere leaves it alone. Let `measure` find the beats, set markers for them, and move cuts onto them.
```json
{"clip": "song", "gain": -18}
{"mark": "turn", "at": 6000, "kind": "beat"}
{"roll": "answer", "to": "turn"}
```
Not every cut wants a beat: the big changes do.

## 8. Many clips as one
```json
{"group": ["street", "interview"], "as": "opening"}
{"set": "opening", "grade": {"exposure": 0.15}}
{"ungroup": "opening"}
```
A group of clips is one clip with tracks of its own inside. It can be trimmed, moved and graded as one, and opened again.

## 9. Look and check
- `look {"from": 0, "to": "10s", "count": 12}` is the sheet of the cut; `look {"at": [3960, 4000]}` shows both sides of one cut.
- `measure {"what": "change"}` draws the pace: cuts are its peaks.
- `check` finds holes of a few frames, pieces of one or two frames, cuts within one shot, sound that has slipped from its picture, and clips that go on after their file has ended.
- You cannot hear the film. Say so, and ask the person to listen to the joins of a voice.

## What goes wrong most often
- **A cut inside a word.** Look at the sound around it first: `measure {"what": "sound", "from": 8800, "to": 9600}`.
- **Everything has the same length.** Lay out the lengths of the shots and vary them on purpose. `library "editing"` says how.
- **Repairs with `"alone": true`** that leave sound out of step. The answer tells by how much; `slip` puts it right.
- **New times worked out by hand.** `ripple`, `order`, `roll` and `close` do that.
