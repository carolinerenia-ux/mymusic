# CLAUDE.md - MyMusic Project Instructions

## Project Overview
**MyMusic** is a private, mobile-first music library web app for two people, with a dark Deezer-inspired design. It is free, hosted on **GitHub Pages**. MyMusic manages search, favorites, playlists and discoveries; **playback happens inside MyMusic with the official YouTube IFrame player**. Never send the user to youtube.com to listen. MyMusic extracts and downloads no audio.

## Tech Stack & Architecture
* **Frontend:** Vanilla HTML, CSS (+ Tailwind CDN) and ES Modules. No framework, no bundler, relative paths only (GitHub Pages).
* **Playback:** `player.js` drives the queue and one official IFrame player (play, pause, seek, next, shuffle, repeat, auto-advance). `player-view.js` + `css/player.css` only reposition `#videoHost`; never move it in the DOM (it would reload and stop the music). YouTube blocks many "Artist - Topic" uploads in embeds (error 150): search excludes them and the player skips blocked tracks.
* **Search:** YouTube Data API v3. The key belongs to the signed-in account: `key-store.js` keeps one per account on the device, `cloud.js` syncs it with the private `user_settings` table (never in `libraries` or backups). Without an account it stays on the device. Use one Google Cloud project only (YouTube rule): the search quota is per project, not per key. Pasting a YouTube link works without a key (oEmbed).
* **Mon Flow (`discover.js`):** 20 tracks, 30% favorites / 70% discoveries. Favorites → similar artists (Wikidata + ListenBrainz, no key) → YouTube search. Excludes the user's library and discoveries already proposed on this device. Discoveries are kept in a local reserve per account.
* **Accounts & sync:** Supabase email/password login, sign-ups disabled. One private row per user in `libraries` (`supabase/schema.sql`, RLS). `library.js` does a three-way merge (base, local, remote); `cloud.js` writes with a version check. The app also works without an account.
* **Home screen icon:** `manifest.json` uses `"display": "browser"` on purpose, so the shortcut can open in the user's browser. Do not change it to `standalone`.

## Files
`js/ui.js` (display, actions, startup) · `js/store.js` (device library) · `js/key-store.js` (YouTube key per account) · `js/library.js` (data format, merge) · `js/cloud.js` (accounts, sync) · `js/youtube-api.js` · `js/discover.js` · `js/genres.js` (genre tiles; each one is a YouTube search) · `js/player.js` · `js/session.js` (resume after a reload: queue, track and position, per account, this device only, never auto-starts; asks for confirmation before leaving or reloading while music plays, because Android shortcuts reload the open tab) · `js/player-view.js` · `css/player.css` · `js/config.js` (public Supabase URL and publishable key) · `sw.js` (bump `CACHE` and update `FILES` when app files change) · `mymusic.html` (original design, **never edit**).

## Development Rules & Guidelines
1. **Design Integrity:** `mymusic.html` is the visual reference. Keep its colors (`#0B0B0F`, `#A238FF`, `#FF2E93`), layout and components in `index.html`. Add only what is missing, inside the existing style. Larger screens and landscape phones are handled only in `css/responsive.css` (tablet from 700px, sidebar from 1024px); portrait phones keep the original layout.
2. **YouTube Rules:** The video must stay visible during playback, at least 200x200px, with nothing over it; closing it stops playback. No audio extraction, download, hidden player, ad blocking or background playback code. Do not prompt users to install a browser. Keep YouTube data 30 days at most without refreshing it, and never send it to Supabase (IDs and playlist names only).
3. **Search Quota:** `search.list` is limited to 100 calls per day by default, shared by both users. Never search while typing; keep the 24-hour cache and the discovery reserve.
4. **Secrets:** The repository is public. Never commit the Supabase secret key, the YouTube key, passwords or library backups. Only the Supabase publishable key goes in `js/config.js`.
5. **Safe Display:** Escape all external text with `esc()` before adding it to HTML. Use `data-action`, not inline handlers.
6. **Data Safety:** Never treat a failed or invalid cloud read as a deletion. Never mix two accounts' libraries.
7. **Token & Context Efficiency:** Keep modifications concise. Do not regenerate unchanged files.
