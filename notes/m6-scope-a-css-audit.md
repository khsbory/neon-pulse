# M6 E scope A CSS unused-selector audit

## Scope and method

Audited all 24 `CssUnusedSymbol` entries in `evidence/inspect/m6-scope-a-fresh-candidate.json` against `leaderboard.html`, `leaderboard.js`, and the leaderboard app behavior. Report locations below are the original one-based CSS lines and offsets in the fresh-candidate snapshot, before the CSS edits documented here. No inspector profile, threshold, scope, or other application files were changed.

## Findings

| # | Report location | Highlight | Evidence and disposition |
|---:|---|---|---|
| 1 | `leaderboard.css:29:13` | `.operator-shortcut` | `leaderboard.js:39–44` creates a `<p>`, assigns `className = 'operator-shortcut'`, and inserts it after `.board-copy` only in `?operator=1`. This rule supplies shared text color/line-height to that operator-only node. **Retained; per-rule suppression added.** |
| 2 | `leaderboard.css:30:0` | `.operator-shortcut` | Same runtime producer (`leaderboard.js:39–44`); this rule supplies the shortcut panel spacing, padding, cyan border, and background. **Retained; per-rule suppression added.** |
| 3 | `leaderboard.css:68:20` | `.is-flashing` | `leaderboard.html:39` provides `#mirror-recent-flash`; `leaderboard.js:457–464` assigns/removes `is-flashing` on a new screen-off judgment to trigger the 420 ms judgment animation. **Retained; per-rule suppression added.** |
| 4 | `leaderboard.css:100:67` | `.operator-shortcut` | `leaderboard.js:39–44` dynamically creates the shortcut. This wide idle-board rule uses `:not(:has(.operator-shortcut))` to exclude operator view; its public idle-board layout remains active without the node. **Retained; per-rule suppression added.** |
| 5 | `leaderboard.css:101:67` | `.operator-shortcut` | Same producer and operator/public distinction as #4; the rule grows the idle public table-scroll area. **Retained; per-rule suppression added.** |
| 6 | `leaderboard.css:102:67` | `.operator-shortcut` | Same producer and operator/public distinction as #4; the rule sizes the idle public table. **Retained; per-rule suppression added.** |
| 7 | `leaderboard.css:103:67` | `.operator-shortcut` | Same producer and operator/public distinction as #4; the rule sizes idle-board rows. **Retained; per-rule suppression added.** |
| 8 | `leaderboard.css:104:67` | `.operator-shortcut` | Same producer and operator/public distinction as #4; the rule sets idle-board cell sizing and alignment. **Retained; per-rule suppression added.** |
| 9 | `leaderboard.css:105:67` | `.operator-shortcut` | Same producer and operator/public distinction as #4; the rule preserves the top-three score emphasis and contrast. **Retained; per-rule suppression added.** |
| 10 | `leaderboard.css:124:61` | `.operator-shortcut` | This table-layout rule also requires `.spectator-mirror:not([hidden])`. In `leaderboard.js:74–78`, operator mode hides the mirror; `connectMirrorChannel()` refuses operator mode (`:63–71`), so no update can show it there. Public mode does not create `.operator-shortcut` (`:32–45`). The mirror-visible condition therefore implies the shortcut is absent; the `:not(:has(.operator-shortcut))` clause was redundant. **Removed only that clause; table-layout rule retained.** |
| 11 | `leaderboard.css:125:61` | `.operator-shortcut` | Same mutually exclusive mode proof as #10. This is the first column-header width selector. **Removed only the redundant clause; width rule retained.** |
| 12 | `leaderboard.css:126:61` | `.operator-shortcut` | Same proof as #10. This is the first column-cell width selector. **Removed only the redundant clause; width rule retained.** |
| 13 | `leaderboard.css:127:61` | `.operator-shortcut` | Same proof as #10. This is the second column-header width selector. **Removed only the redundant clause; width rule retained.** |
| 14 | `leaderboard.css:128:61` | `.operator-shortcut` | Same proof as #10. This is the second column-cell width/nowrap selector. **Removed only the redundant clause; width rule retained.** |
| 15 | `leaderboard.css:129:61` | `.operator-shortcut` | Same proof as #10. This is the third column-header width selector. **Removed only the redundant clause; width rule retained.** |
| 16 | `leaderboard.css:130:61` | `.operator-shortcut` | Same proof as #10. This is the third column-cell width/nowrap selector. **Removed only the redundant clause; width rule retained.** |
| 17 | `leaderboard.css:131:61` | `.operator-shortcut` | Same proof as #10. This is the fourth column-header selector. **Removed only the redundant clause; hide rule retained.** |
| 18 | `leaderboard.css:132:61` | `.operator-shortcut` | Same proof as #10. This is the fourth column-cell selector. **Removed only the redundant clause; hide rule retained.** |
| 19 | `leaderboard.css:133:61` | `.operator-shortcut` | Same proof as #10. This is the compact header rule. **Removed only the redundant clause; declarations retained.** |
| 20 | `leaderboard.css:134:61` | `.operator-shortcut` | Same proof as #10. This is the compact cell rule. **Removed only the redundant clause; declarations retained.** |
| 21 | `leaderboard.css:135:61` | `.operator-shortcut` | Same proof as #10. This is the player-column font-size rule. **Removed only the redundant clause; declaration retained.** |
| 22 | `leaderboard.css:136:61` | `.operator-shortcut` | Same proof as #10. This is the score-column font-size rule. **Removed only the redundant clause; declaration retained.** |
| 23 | `leaderboard.css:137:61` | `.operator-shortcut` | Same proof as #10. This is the top-three score font-size rule. **Removed only the redundant clause; declaration retained.** |
| 24 | `leaderboard.css:164:22` | `.is-flashing` | Same dynamic producer/consumer as #3. Under `prefers-reduced-motion: reduce`, this rule intentionally disables the flash animation without removing its live-region text. **Retained; per-rule suppression added.** |

## Change summary and limits

- No reachable dynamic styling, visible contrast, or accessibility behavior was removed. The six `:not(:has(.operator-shortcut))` clauses in the wide idle-board rules remain because they distinguish public and operator layouts.
- The 14 redundant guard clauses in the visible-mirror rules were removed; all associated layout, sizing, hiding, and text declarations remain unchanged.
- Ten narrow `/*noinspection CssUnusedSymbol */` comments were added immediately before rules for the proven dynamic `.operator-shortcut` and `.is-flashing` cases. No global suppression was added.
- The CSS was not rescanned with the scoped inspector; this audit makes no zero-issue claim.