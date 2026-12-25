# SnowCraft — for modern browsers

A faithful, playable-in-the-browser remake of **SnowCraft** (Nicholson NY,
1999), rebuilt so a link posted on X/Twitter opens straight into the game:
one tap on **Play** (a live demo game is already running behind the panel),
no download, no install.

The original is a Macromedia Director 8 Win32 projector (`SnowCraft.exe`,
3.7 MB), preserved at the Internet Archive:
<https://archive.org/details/snowcraft_201912>. It cannot run in a browser,
so this is a clean Canvas reimplementation of its rules rather than an
emulated binary. Not affiliated with the original authors; all credit for
the game design belongs to them.

## How to play

You have the **three red kids**. The computer plays the green team.

1. **Grab a red kid** — touch or mouse down on one (a bullseye appears,
   just like the original). A larger invisible target is used on touch.
2. **Drag & hold** — move the kid around the field while the charge ring
   fills. The longer you hold, the farther the throw.
3. **Release to throw** — a dotted arc shows where the snowball will land;
   the green kid in the **gold ring** is your target, and the **gold tick**
   on the charge ring is the exact power that hits them. If they're out of
   range, drag closer. A tap-and-release just drops the snowball at your feet.
   To target a specific green (not just the nearest): tap them with a second
   finger while holding, point past your kid at them with the mouse, or use
   `Q`/`E`. Greens who see a weak throw coming may sidestep — full-power
   throws are harder to dodge. Consecutive hits build a combo bonus;
   getting hit resets it. Your accuracy and best combo show at the end.

Three hits puts any kid down (they get dazed on their last legs). Clear all
the greens to advance. If all three reds go down, the greens win.

| Level | 1 | 2 | 3 | 4 | 5–10 | 11+ |
|-------|---|---|---|---|------|-----|
| Green kids | 3 | 5 | 7 | 9 | 12 | 12, faster & more accurate |

That table is the original's, recovered from the level data embedded in
`SnowCraft.exe` (`[#gd: 3, #level: 1]`, `[#gd: 5, #level: 2]`, … `[#gd: 12,
#level: 10]`).

### Controls

- **Touch / mouse:** drag a red kid, hold to charge, release to throw.
  The kid rides slightly above your finger on touch so you can see them.
  Second-finger tap on a green (or mouse-point past your kid) locks that
  green as your target.
- **Keyboard:** `1` `2` `3` or `Tab` select a kid, `WASD`/arrows move,
  hold `Space` to charge, release to throw, `Q`/`E` cycle target,
  `Esc` cancels, `P` pauses.
- HUD buttons: sound on/off, pause, full screen, restart.
- Deep links: `?level=5` starts at level 5 (12 greens). `?seed=N` fixes the
  field layout + kid personalities for a shared challenge, and the
  game-over panel's **Post score on X** shares level+seed+score so friends
  play the identical field. A friend's challenge score shows on the start
  panel.
- **Portrait phones:** the whole battlefield rotates upright — greens at
  the top, reds at the bottom — so kids render ~1.7× bigger than in the
  letterboxed landscape view. Sprites, mounds, and text stay upright while
  the ground plane turns.

## Built for links from X/Twitter

- `summary_large_image` Twitter/X card (`og.jpg`, 1200×630 generated from
  the game itself) so the shared link unfurls as a big playable-looking card.
  True X *player* cards (inline playable in the timeline) require an X
  partner-whitelisted embed endpoint, which isn't available for a static
  page — the card links here and the game starts in one tap over a live demo.
- Single static page: HTML + one JS file + inline CSS, no frameworks, no
  CDN, no fonts, no tracking. Cold load is a few tens of KB.
- Works in X's in-app webviews: `touch-action: none` on the field (no
  scroll/zoom hijack), safe-area padding, audio unlocked on first gesture,
  auto-pause when the tab is hidden, device-pixel-ratio capped at 2.
- Plays identically from `file://`, any static host, or the Artoo deploy.

## Run / deploy

```bash
# play it locally (any static server of site/, or just open the file)
python3 -m http.server 8000 --directory site   # http://localhost:8000

# the estate path (only site/ ships):
artoo build .        # verify links/assets/browser rendering
artoo deploy .       # publish — see `artoo docs quickstart`
```

Layout: this repo root is the Artoo artifact (`artifact.toml`); the game
itself is `site/index.html` + `site/game.js` (+ `og.jpg`, `favicon.svg`).
Everything else (`work/`, notes) never publishes.

## Fidelity notes — observed vs inferred

**Observed** (archive.org description + strings extracted from the original
executable): 3 reds vs computer greens; grab/hold/move/release throwing;
longer hold = farther throw; one kid at a time; game over when the reds are
crushed; level table above; cast names `R/G walk, ready, cock, toss, hit,
hit2, daze, dead…`, `power 0–8`, `sb 0–9`, `drop`, `splat`, `melt`, sounds
`Whoosh`, `splat`, `hit1/hit2`, `Ahhhh!`; snow mounds and the top-down
snowfield look from the preserved screenshot.

**Inferred** (the Lingo bytecode was not decompiled): exact throw aiming —
this build auto-aims at the nearest green (lockable to a specific green)
and makes hold-time the skill, with a trajectory preview and
required-power tick as the modern, playable reading of the original rule;
3 hits per kid (from hit→daze→dead frames); score values (+100 hit, +500
KO, +1000 level, combo bonuses); green AI state machine (walk →
windup/cock → toss → recover) named after the cast frames, with
accuracy/speed scaling per level, per-kid personalities, sidestep dodges,
and spread targeting; all art and sound are original procedural
Canvas/WebAudio (kids carry shape emblems — reds a circle, greens a
diamond — for colour-blind clarity), drawn to resemble the screenshot, not
ripped sprites. Portrait rotation, seeds, and stats are modern additions,
flagged as such here rather than presented as original features.

## Tech

Canvas 2D, virtual stage 960×600 scaled to any screen, `requestAnimationFrame`
with clamped dt, synthesized WebAudio SFX (no audio assets), `localStorage`
only for mute + best score. `window.__snowcraft` exposes game state for tests.
