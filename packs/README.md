# Campus packs — adding a new campus

The engine knows nothing about IIT Kanpur. Everything campus-specific lives in a **pack**:
places, events, clubs, internships, companies, the 11-turn narrative, art and rule numbers.

## Make a new campus in 4 steps

1. Copy `packs/iitk/` to `packs/<campus-id>/` (e.g. `packs/iitb/`).
2. Edit the CSVs in `packs/<campus-id>/csv/`. They have the same columns as the thesis spreadsheets:
   | File | What it holds |
   |---|---|
   | `locations.csv` | Board locations: zone, unlock semester, cost, reward, flavour text |
   | `friction.csv` | Random life events and their semester range |
   | `social.csv` | Friends: trigger location + visits needed, recurring reward, one-time career bonus |
   | `POR.csv` | Club ladders. `Req_Prerequisite` names the previous rung (`secy_anc`), optionally `+ Social>=8` |
   | `projects.csv` | Projects |
   | `internships.csv` | `SPO` = interlude only, `Off-Campus` = normal opportunity phase |
   | `placement.csv` | Companies. Requirements look like `CPI:8.5 \| Algo:3 \| INT_001` or `Any Intern` |
   | `timeline.csv` | The narrative for each of the 11 turns (vibe, psychology, campus life, poem) |
3. Edit `meta.json`:
   - `campus`: the name, game title, what the placement office is called (`SPO`, `CDC`, `T&P Cell`…) and the narration language.
   - `rules`: Time Blocks per turn, starting stats, the SPI scale, the turn structure and the summer options. Change these here, not in the code.
   - `porTracks` / `porRoles`: your clubs and fests.
   - `art`: card ID → image path, relative to `artBase`. Cards without art get a coloured tile with an icon.
   - `media.turnVideos`: optional per-turn video (`.mp4`, played muted). (`media.turnAmbience` is ignored: the game has no sound.) These replace the generated visuals for that turn, e.g. `"turnVideos": { "1": "media/orientation.mp4" }`.
4. Build the pack and add one line to `index.html`:
   ```
   node tools/build-pack.mjs <campus-id>
   ```
   ```html
   <script src="packs/<campus-id>/pack.js"></script>
   ```
   The new campus then shows up in the setup screen's **Campus** picker.

The build script stops with a clear error if a prerequisite points to a card that doesn't exist, or if a friend is triggered by a location that doesn't exist.
