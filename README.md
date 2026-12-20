# spicetify-playlist-columns

A [Spicetify](https://spicetify.app/) extension that adds **Genre**, **Popularity**, and **Plays** columns to Spotify playlist views, with column sorting and a multi-criteria view filter.

- **Sort** owned playlists in place (persists) or sort editorial/non-editable playlists **view-only**.
- **Filter** the playlist view by BPM range, Camelot key, popularity range, plays range, genre, and title/artist/album text.
- **Columns** settings to toggle custom and native columns and set a default sort.

## Features

- Extra columns: **Genre**, **Popularity**, **Plays** (configurable visibility)
- Sort columns ascending / descending / clear
- Sort **BPM** and **Key** columns (Key sorts by Camelot key then BPM; BPM sorts by BPM then key)
- Filter playlist view by any combination of:
  - BPM min / max
  - Camelot key(s) — select one or more keys, or any key
  - Popularity min / max (uncapped — Spotify values can exceed 100, up to ~160+)
  - Plays min / max (raw counts or `500K`, `1M`, `1.5B`)
  - Genre contains text
  - Title / artist / album contains text
- Filtered view is view-only and does not modify the playlist
- Sort pill shows the active sort — click to clear and restore the previous order
- `Filter (n)` button shows matched track count and reopens the filter criteria
- Settings modal for native column visibility, custom columns, and default sort

## Example

Playlist view with **Genre**, **Popularity**, **Plays**, and native **BPM / Key / Waveform** columns:

![Example: New Dance Pop playlist with custom columns](assets/example.png)

## Sort behavior

| Playlist type | Sort behavior |
|---|---|
| Playlists you own / can edit | Rewrites track order in place (persists). Uses clear + re-add; **Date added** timestamps are reset. Duplicate tracks are preserved in sort order. |
| Spotify editorial (`37i9dQZF1…`) / Spotify-owned / non-editable | Sorts the **view only** for every column (native and extension columns). Playlist is not modified. Pill shows `(view only)`. Native sortable headers (Title, Date added, etc.) pass through to Spotify’s view sort. |
| Native Spotify sortable headers | Pass through to Spotify’s own sort on non-editable playlists |

On editorial / non-editable playlists, **Make local copy** copies the tracks into your library as an owned copy. It respects the current view: with a filter active it copies only the matching tracks (button shows the count), and it keeps the current view sort order. **Restore source** / **Update from source** use the source playlist’s current view order and filter too.

## Filter behavior

Click **Filter** in the playlist action bar, set any criteria, and click **Apply filter**. All filled criteria are combined with AND; blank fields are ignored.

- **BPM range** uses Spotify’s native BPM when available.
- **Key** uses native Camelot key values (`1A`–`12B`).
- **Popularity** is uncapped. Values above 100 exist (some tracks reach ~160+).
- **Plays** accepts plain numbers or shorthand: `500K`, `1M`, `1.5B`.
- **Genre contains** matches any genre substring (e.g. `House` matches `Electro House`).
- **Text** matches title, artist, album, and featured artist names.

Filtering is view-only, works alongside sorting (including native sort), and persists per playlist for the current Spotify session (`sessionStorage`). Click **Filter (n)** to edit or **Clear filter** to show all tracks again. A zero-match filter shows `Filter (0)` and can be cleared the same way.

## Requirements

- [Spicetify](https://spicetify.app/docs/getting-started) 2.x
- `expose_apis = 1` in your Spicetify config
- Spotify desktop client (Windows, macOS, or Linux)
- On Spotify 1.3.12.x, use a current Spicetify CLI with an updated CSS map (Marketplace relies on Spicetify’s CSS mappings)

## Install

Not published in the Spicetify Marketplace; install manually from this repository.

The extension file is always named **`playlist-columns.js`** in Spicetify’s Extensions folder.

### Windows

1. Install [Spicetify](https://spicetify.app/docs/getting-started) if you have not already.
2. Download [`dist/playlist-columns.js`](dist/playlist-columns.js) from this repo  
   (GitHub: **Code → Download ZIP**, or clone the repository).
3. Copy `playlist-columns.js` into:

   ```
   %appdata%\spicetify\Extensions\
   ```

4. Open **PowerShell** or **Command Prompt** and run:

   ```powershell
   spicetify config extensions playlist-columns.js
   spicetify apply
   ```

5. **Fully quit Spotify** (check the system tray), then reopen it.
6. Open a playlist — you should see **Columns** and **Filter** buttons in the action bar.

### Linux

1. Install Spicetify.
2. Copy `dist/playlist-columns.js` to:

   ```
   ~/.config/spicetify/Extensions/
   ```

3. Run:

   ```bash
   spicetify config extensions playlist-columns.js
   spicetify apply
   ```

4. Restart Spotify.

**Arch / unpacked Spotify** (when `spicetify backup apply` fails): use `install-manual.sh` after building or copying `dist/playlist-columns.js`.

### macOS

1. Install Spicetify.
2. Copy `dist/playlist-columns.js` to:

   ```
   ~/.config/spicetify/Extensions/
   ```

   Or, if you use a custom config path: `$SPICETIFY_CONFIG/Extensions/`

3. Run:

   ```bash
   spicetify config extensions playlist-columns.js
   spicetify apply
   ```

4. Restart Spotify.

## Usage

1. Open a playlist.
2. Click **Columns** to choose visible custom columns, native columns, and default sort.
3. Click a column header to sort:
   - **BPM / Key** start ascending, then descending, then clear.
   - Other columns start descending, then ascending, then clear.
   - On owned playlists this rewrites playlist order; on editorial/non-editable playlists it sorts the view only.
4. The green **Sorted by …** pill shows the active sort; click it to clear.
5. Click **Filter** to open filter criteria. Set ranges/fields and click **Apply filter**.
6. Active filter shows **Filter (n)**. Click it to edit criteria or use **Clear filter** to remove it.
7. **Make local copy** on a non-editable playlist creates an owned copy from the current visible view (active filter applied; button shows matched count) and navigates to it. On a local copy, **Restore source** rewrites the copy from the source playlist’s current view order and filter.

## Data sources

| Column / data | Source |
|---|---|
| Genre | Spotify artist genres via Spicetify extended metadata / GraphQL helpers |
| Popularity | Spotify track metadata (GraphQL `getTrack` / extended metadata) |
| Plays | Spotify track playcount (GraphQL `getTrack`) |
| BPM / Key / Waveform | Spotify playlist track data; audio features fallback for BPM/Key sorting |
| Date added | Spotify playlist item metadata |

## Development

Requires Node.js 18+.

```bash
git clone https://github.com/dvize/spicetify-playlist-columns.git
cd spicetify-playlist-columns
npm install
npm run build-local    # minified bundle → dist/playlist-columns.js
npm test
```

```bash
npm run watch          # rebuild on save
spicetify watch -le    # reload Spotify when extension changes
```

## Compatibility

- Spicetify 2.x with `expose_apis = 1`
- Spotify 1.3.12.x tested (extension includes view-only sorting/filtering patches for Spotify’s playlist list API)
- May conflict with other extensions that add playlist columns (e.g. Sort Play) — disable overlapping column features if the grid looks wrong
- Spotify client updates can change internal list/column behavior; re-apply Spicetify and update the extension if a new Spotify version breaks it

## License

MIT
