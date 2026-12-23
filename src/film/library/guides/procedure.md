# From an idea to a finished film

Eleven steps. Each ends with something that can be checked; go on when it holds. The bigger the film, the more they matter. For a small change to an existing film, start at step 6.

1. **Brief.** Quote the words you were given. Fix the length, the size, the frame rate, who watches it and where, the words that must appear, and what must not. Write it into the film's `plan.brief`. Ask the person only what you cannot decide well yourself.
2. **Direction.** Have `library` deal three directions with `deal`, and add one of your own. Choose the one that only this subject could have. Write into `plan.idea`: the one thing a viewer should remember, the look in numbers (typefaces, colours, three or four eases), and one risk you take on purpose.
3. **Colours and type.** Make a palette with `library` (`palette`), put it into `film.values`, and use `$names` from then on. Two typefaces at most.
4. **Storyboard.** One line for each shot in `plan.shots`: from, to, what it says, what one looks at, how it joins the next. Then set the markers: scenes, beats, cues. With music, let `measure` listen first (`what: "sound"`) and take the markers from what it hears.
5. **Stills.** Build each shot as it looks when it has arrived, without any motion. Look at every one in full size. Fix composition, contrast and reading size now: motion never saves a weak still.
6. **Blocking.** Give every shot its start and length, and let things simply appear. Watch the order: `look` with a range. Does the film tell its story like this?
7. **Motion.** Add the entrances, the main action, then the exits. Start with ready-made moves and shape them. Everything overlaps a little; nothing starts together unless it means to. Each shot has one hero, and the hero moves differently from the rest.
8. **Joins.** Make each cut carry something: a shape, a direction, a colour, a sound. `library "joins"`.
9. **Sound.** Music or a bed, then hits exactly on the arrivals (`lands`), then quiet where the picture should breathe. `library "sound"`.
10. **Finish.** One `adjust` layer on top for the grade, grain last. `library "looks"`.
11. **Check.** Run `check` over the whole film, with claims for what must be true. Look at a sheet of the moments. Listen to the numbers of the sound. Repair, at most three rounds for one fault; then think again about the shot instead of polishing it. Say what you have not checked.

## What makes motion look made by hand
- **Ease and length belong together.** Small things 200 to 400 ms, large ones 500 to 900, a camera 1200 and more. An arrival covers most of its way early and settles for long.
- **Leave earlier than you arrive.** Exits take about two thirds of the time of entrances.
- **Follow through.** What hangs on something else arrives 2 to 5 frames after it: a shadow, a label, a handle. `follow()` and `at()` do it by rule.
- **Weight shows in the landing.** Heavy things stop without bounce and make something else move; light things overshoot a little.
- **Hold with intent.** While words are read, only slow drift in one direction moves, and it hands its speed to the exit.
- **Vary.** If more than half of the film uses one ease, one length or one entrance, it looks generated. `check` says so.

## Numbers worth keeping
| | |
|---|---|
| Reading time | the longer of 1.2 s, words ÷ 2.5, letters ÷ 17, plus 0.25 s, counted from when all of it has arrived |
| Smallest type at 1080 lines | 36 px for what matters, 24 px for the rest |
| Contrast | 4.5 to 1; 3 to 1 for large type |
| Margins | 5 % on each side for words, 3.5 % for anything that matters |
| Flashing | never more than three times in any second |
| Cuts on beats | the big changes on phrases and drops; at most half of the cuts on a beat |
| Frames and sound | a hit may come up to 45 ms early or 125 ms late before people notice; aim for the exact frame |
