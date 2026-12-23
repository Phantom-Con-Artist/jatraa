# Storyboard and score

The storyboard lives in the film itself, under `plan`, so that everyone who works on it finds it. Write it before the first layer.

## 1. From claim to shots
Write the claim in one sentence: what a viewer knows afterwards that they did not know before. Turn it into beats, what they learn and in which order, and the beats into shots. One shot, one job. Vary the lengths on purpose, and plan at least one still moment, right before the biggest beat.

Write down the order of grounds (`white, black, white, black, white`) and what each change means. Mark every shot dense or empty; two dense chapters in a row tire (library "craft-devices").
```json
{"film": {"plan": {"claim": "It folds flat", "grounds": ["paper", "ink", "paper"], "shots": [{"id": "s1", "from": 0, "to": 3500, "claim": "Everyone knows the big box", "layout": "object right, words left", "camera": "slow push", "join": "the lid becomes the next ground", "why": "the lid is how the product opens", "density": "empty"}, {"id": "s2", "from": 3500, "to": 7000, "claim": "This one folds", "layout": "object in the middle, no words", "camera": "still", "join": "end", "why": "the fold is the hero", "density": "dense"}]}}}
{"mark": "s1", "at": 0, "kind": "scene"}
{"mark": "s2", "at": 3500, "kind": "scene"}
{"mark": "fold", "at": 4200, "kind": "cue"}
{"mark": "read", "at": 5200, "kind": "hold", "length": 1400}
```
- `why`: how the motion of this shot comes from what the product does. A shot without a why belongs to any product.
- `join`: what is carried over to the next shot, not only the name of a move (library "transitions").
- Markers hold the times. Everything that has to meet lands on them by name, so moving the marker's time later is one edit.
- A marker of the kind `hold` says that nothing should move there; `check` then does not call it dead air.

## 2. For each shot, in words
Size, angle and the one picture that has to stay in the mind (library "shots-and-time"). The one thing one looks at, what is large against small, what was taken away (library "composition"). Which colour is carried or changes. How the words come and why so. The job of the sound: riser, whoosh, impact, none. The marker it lands on.

## 3. The score
List what moves, with its role and its ease: hero, support, texture, camera. The hero gets its own. What supports starts 60 to 120 ms after it. Nothing starts together unless that is the point. Then set the times in the film: `land` for arrivals, `stagger` for groups, `lands` for sounds.

## 4. What has to be there
Every picture, clip, sound and font a shot needs is among the media, with its origin and licence as `note`. If something is missing, say so and ask, or choose something real that you may use. Never draw a stand-in for evidence and never invent proof.

## 5. Stills first
Build the key moment in three looks, choose, then finish one frame completely (library "look-development"). It is the standard for all others.
