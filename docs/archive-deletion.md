# Archive deletion: DONE 2026-12-04

Sections 1-3 were carried out, with the `__archiveGlassDrawnAt` hook in
`scene/warm.ts` from section 4. `test:archive` became `test:projects`. The
rest of section 4 (optional trims) was not done. The plan below is kept as
the record.

Prepared 2026-11-30. Nothing here has been run. This is the whole list: what
goes, what must change so nothing breaks, and what stays even though it is
called "archive".

## 1. Delete: `src/components/archive/` except `ArchiveSlot.tsx` (15 files)

| File | What it was |
| --- | --- |
| `Archive.tsx` | The 3D Archive shell (HUD, warm-up, ending) |
| `ArchiveScene.tsx` | The R3F scene, flight camera, `archiveat` / `archiveaim` hooks |
| `Play.tsx` | Fight input and charges, `archivecharge` hook |
| `Seal.tsx` | Seal bodies and orbiting shards, `archivefreeze` hook |
| `Reassembly.tsx` | The ending's crystal reforming |
| `archiveState.ts` | The Archive's runtime store |
| `archiveAudio.ts` | The Archive's sounds |
| `game.ts`, `game.test.ts` | Seal fight rules and tests |
| `flight.ts`, `flight.test.ts` | Flight model and tests |
| `fightSim.ts`, `fight.test.ts` | Fight timing simulator and tests |
| `input.ts` | Flight input |
| `layout.ts` | Seal positions (`SEALS`) |

No npm dependency becomes unused: three, R3F and drei all stay for the hero.
No public asset is Archive-only (the covers are shared with the game).

## 2. Delete: Archive-only scripts (10 files)

- `scripts/verify/archive.mjs`, `archive-audio.mjs`, `freeing.mjs`, `ending.mjs`
- `scripts/perf/archive.mjs`, `archive-frame.mjs`
- `scripts/shot/archive.mjs`, `fight.mjs`, `pulse.mjs`
- `scripts/sim/fight-timing.mjs` (imports `archive/game.ts` and `fightSim.ts`; `scripts/sim/` is then empty and goes too)

None of these has passed `?dream=archive` since 2026-11-26, so they already
can't reach the Archive.

## 3. Edit: what would break if only 1 and 2 were done

| Where | Breaks how | Change |
| --- | --- | --- |
| `src/components/archive/ArchiveSlot.tsx` | imports `./Archive` | Remove the `Archive` dynamic import, `USE_ARCHIVE` (the `?dream=archive` branch), `skipWarm` (always false without it), the TEMPORARY comment, the "it once held THE ARCHIVE" line, and the `__archiveOpenedAt` hook (only `verify/archive.mjs` read it) |
| `package.json` | `test:archive` runs deleted files | Remove the script |
| `src/content/projects.test.ts` | imports `SEALS` from `archive/layout.ts` | Assert against the game instead: `archiveProjects.length === ROOMS.length` from `void/engine.ts` (the game's three rooms are the seals now) |
| `scripts/perf/ab.mjs`, `perf/headed.mjs`, `perf/jank.mjs` | their `archive-spawn` / `archive-seal` scenes wait for `__archiveFrames`, which nothing sets: 60 s timeouts (true since 11-26) | Remove those scenes and the `--no-archive` flag; the page scenes stay |
| `scripts/perf/slow.mjs` | reads `__archiveFirstFrameAt` / `__archiveGlassDrawnAt`: always `undefined` now | Drop both fields (or point "void" at a game first-frame hook if one is wanted) |
| `src/app/globals.css` (from line 816) | nothing breaks; dead rules | Delete `.archive-hud-item`, `[data-ending]` and `.archive-chrome` rules. **Keep** the `html.archive-open` / `.archive-root` cursor rules (the game uses them) |
| `docs/test-switches.md` | stale | Remove the `dream=archive` row, the "Archive (retired)" section and the `__archive*` hook notes |
| `docs/HANDOVER.md` | stale | Remove the escape-hatch paragraph and the "Archive test scripts" open item |
| `docs/direction-audit.md` item 26 | points at `Archive.tsx:356` | Mark resolved (the file is gone) |

## 4. Optional trims (dead after deletion, harmless if left)

Each is its own commit, if wanted at all:

- `scene/warm.ts`: the `"archive"` phase and the `__archiveGlassDrawnAt` hook (lines ~108, 720-722).
- `scene/programHook.ts`: the `"archive"` canvas name.
- `crystalAudio.ts` `setPadOpen` / `getPadOpen` (the flight-speed filter). **Keep `setPadHarmonics`**: the game's pad uses it.
- `crystalMaterial.ts`: the `seal` glass variant and the far-seal stand-in. Touches the crystal's look path, so it needs the crystal checks (`glass-tone`, `logo-contrast`, `crystal-values`) if trimmed.
- Comments that mention the Archive in `motion.ts`, `crystalState.ts`, `SoundLayer.tsx`, `ogCard.tsx`, `Works.tsx`, `motion.test.ts` (its two stale `EXEMPT` keys are harmless).

## 5. Stays, although it says "archive"

- `?noarchive=1` in `ArchiveSlot.tsx`: about 20 page checks use it (crystal, header, pill, reveals and others).
- `.archive-root` / `html.archive-open`: the game's root and the page suspension.
- `useArchiveStore`, `useArchiveProgress` and the storage key `archive-progress-v1`: renaming the key would forget every visitor's freed projects.
- `archiveProjects` and `archive: false` in `content/projects.ts`: the game reads them.
- `ArchiveSlot.tsx` itself (a rename to `DreamSlot` would be a separate commit).

## 6. Checks after the deletion

`tsc --noEmit`, `npm run lint`, `next build`; `npm run test:void`,
`test:crystal`, `test:motion`, the projects test; `verify/void-run.mjs`,
`void-end`, `void-boons`; two `noarchive=1` page checks
(`crystal-clear`, `pill-cover`); then confirm `/?dream=archive` simply opens the game.
