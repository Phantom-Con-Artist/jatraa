# Sound

Marks: [D] from documentation, [P] from a paper, [O] seen in finished films, [B] common practice, [V] a vendor says so, [I] a value to start from and to try.

Evidence here is practitioner craft [B]; no controlled study of what reads as premium was found. Treat the rules as defaults to test by ear.

## Three jobs
Every sound has one job. If two sounds do the same job at the same moment, one is wrong.
1. **Riser** predicts something; it must end exactly at the payoff.
2. **Whoosh** moves attention from one place to another.
3. **Impact** lands the thing that was moving.
Ticks, pops and textures come after those three.

## Making it
A sound layer with `make` builds effects: `whoosh`, `riser`, `impact`, `click`, `tick`, `swell`, `drone`, each with `lands` (the moment it is loudest), `gain`, `weight` (0 light, 1 heavy), `length`, `pan`. `duck` on the music lets it dip under voice and hits, and `export` sets the final loudness. Give the landing as a marker, `"lands": "drop"`. Made sounds are a start: layer or replace them with recordings the user may use, and have someone listen.

## Mixing
Put sounds that belong together on one track, and work on the track. library "mixing" lists effects and treatments.
```json
{"treatment": "clear voice", "on": "A1"}
{"set": "A1", "denoise": {"amount": 12}}
{"treatment": "under a voice", "on": "A2"}
```
Clean first (denoise, dehum), then tone (eq), then evenness (compressor), then space (reverb). Take away before you add. One room for all that is in the same place.
You cannot hear the result: `measure sound` before and after, and ask the person to listen.

## Character
- **Low reads expensive, bright reads cheap.** Pitch down for weight; pitch up too far and it reads as a toy.
- **Humanise repeats:** small variation in timing, pitch and weight per hit; a perfect repeat reads fake. The same object always makes the same family of sound.
- **Few accents:** about 3 to 5 accent effects in a short piece. Match ambience: a dry whoosh with a long-echo hit sounds stitched together.
- **Silence is a tool:** the quietest beat sits right before the biggest. If everything makes noise, nothing does.
- Define a small **sound system** before choosing files: how things enter, land, succeed, fail and move.

## Sync
- Say which of the two moves. A **picture** a little ahead of its sound feels right, as with a door seen closing across a street; a sound ahead of its picture feels wrong. People notice sound that is 45 ms early but only 125 ms late [P: ITU-R BT.1359-1].
- Start with no offset. If a hit feels late, bring the picture forward by 10 to 20 ms, one frame at most, and check again.
- Align the start of a hard hit (`t` in the cue map) with the keyframe where the motion ends. Align a swell at its `peak`.
- Judges and checks cannot hear sync errors (offsets of 0.5 s and 1.5 s went unnoticed in one benchmark [P]). A human listens; the cue map and the contact sheet only narrow where to listen.

## Music
Cut on chosen cues, not every cue (beat sync (library "beat-sync")). Music must not mask any voice; duck it under speech. Duck depth and mix levels were not found in a reliable source: set by ear and measure the result.

## Loudness (unverified starting values)
About -14 LUFS integrated is the commonly cited web target, with true peak at or below -1 dBTP. No authoritative Instagram target was found, and platforms normalise playback rather than rewriting your file. Check the platform's current documentation, then measure the finished file with `the report of export`.

## Rights
Authorised audio only. A streaming link is not an asset, and using a song does not license reproducing its lyrics. Record source, excerpt and rights as the `note` of the file, with `media`.
