# Background music (optional)

The game ships with **procedural** sad atmospheric music — no files required.

## Use your own licensed track

If you have **rights** to use a melancholic/cinematic track (not ripped from YouTube/Spotify):

1. Convert it to **MP3** or **OGG**.
2. Name the file exactly **`sad-bg.mp3`** and place it in this folder (`public/music/sad-bg.mp3`).
3. In `client/ambientMusic.ts`, set:

   ```ts
   export const USE_CUSTOM_BGM = true;
   ```

4. Rebuild and restart the server (`npm run build && npm start`).

The game will loop your file at a reduced level and still duck it under gunshots and scares.

Do **not** commit copyrighted audio to the repo unless your team owns the license.