# Artifact brief

Private working document. Artoo keeps this file outside `site/`; it is not deployed.

## Reader decision

A person who taps a SnowCraft link on X (phone in-app browser, mostly) should
be playing the 1999 snowball fight within one tap — no install, no controls
manual. The page decides for them: big Play button over a live demo game,
touch drag/hold/release as the only required gesture.

## Headline claim

SnowCraft (Nicholson NY, 1999; Macromedia Director 8 projector, preserved at
Internet Archive `snowcraft_201912`) is faithfully playable in a modern
browser as a small self-contained page.

## Supported claims

- Original mechanics (Internet Archive description): 3 red kids vs computer
  greens (3, 5, 7, 9, then 12 per level); grab a red kid, hold and move them,
  release to throw; longer hold = farther throw; one kid at a time.
- Level table `#gd/#level: 3/1, 5/2, 7/3, 9/4, 12/5…12/10` and cast-member
  names (R/G ready/walk/cock/toss/hit/daze/dead, power 0–8, sb 0–9, drop,
  splat, melt) extracted from `SnowCraft.exe` strings.
- The Director projector cannot run in a browser (Win32 PE, no WASM path of
  reasonable size); a Canvas reimplementation is the playable route.

## Unsupported claims and counter-reading

- Exact original throw direction (auto-aim at nearest green vs facing) is not
  recoverable from the description alone; the bytecode was read at string
  level only, not decompiled. This build auto-aims at the nearest green with
  a dotted trajectory + required-power tick as the modern, playable reading
  of "longer hold = farther". Flagged in README, not hidden.
- Exact HP per kid is inferred (3 hits) from hit→hit2→daze→dead cast frames.
- `summary_large_image` Twitter card is used; true X *player* cards require
  X partner whitelisting and an embeddable player endpoint, so the card
  links to the game page rather than playing inline in the timeline.

## Data vintages and denominators

- Source: archive.org/metadata/snowcraft_201912 (SnowCraft.exe, 1999,
  Nicholson NY), fetched 2026-12-25; screenshot `snowcraft.png` 594×322.
- No user data, no accounts, no tracking. Sound on/off only in localStorage.

## Selected forms

- Raw-site game page (no article chrome): the artifact IS the game.
- Live attract-mode demo behind the start panel proves the game on load,
  including on slow first paint from X.

## Presentation intent

- Desktop: mouse hover shows bullseye (as the original), drag/hold/release.
- Phone (X in-app browser): 56px-grab touch target, finger-offset following,
  hold-to-charge ring with required-power tick, no scroll hijack.
- Keyboard: 1/2/3 or Tab selects a red kid, WASD/arrows move, hold Space.

## Anti-reference

- Launcher pages, "download the .exe", emulator bundles (multiple MB, slow
  cold start), or a re-skin that changes the hold-to-throw core loop.

## Proof required

- Factual: level table + mechanics traced to archive description / exe strings.
- Visual: headless Chromium screenshots at phone (390×844) and desktop widths,
  attract mode and gameplay moments (charging, snowball flight, KO).
- Offline/firewall: `artoo build` + `artoo verify`; only `site/` ships;
  no CDN, runs from file:// and https alike.
