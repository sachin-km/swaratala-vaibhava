# Swaratāla Vaibhava · ಸ್ವರತಾಳ ವೈಭವ · स्वरताल वैभव

A sadhana / riyaz companion that runs in your browser, built for the phone: a **tanpura**, a **metronome** and a **tabla**, which can all play together, even in the background.

Live at **https://swaratalavaibhava.sachinkothamasa.com**

## What it does

- **Tanpura**: all 12 pitches, with a Sa Pa / Sa Ma pattern switch and ±50¢ fine tuning. Uses real tanpura recordings, crossfaded when you change key.
- **Metronome**: 20–300 BPM, tap tempo, 1–24 beats with a per-beat accent (strong, medium, soft, mute), time signatures, Indian taal presets, subdivisions, five click sounds and an optional speed trainer (off by default).
- **Tabla**: plays real thekas (Keherwa, Dadra, Teentaal, Jhaptaal, Rupak, Ektaal, Chautal) at your tempo, tuned to the Sa you pick on the tanpura.
- **Locked together**: when the tabla and metronome both play, the metronome clicks in time with the tabla's matras, with the strong click on sam. You can click on every matra, every 2 or 4, or once per vibhag.
- **Background play**: the audio is routed through an `<audio>` element with Media Session controls, so it keeps playing with the screen off or while you use another app. Pause from the lock screen, tap **Stop all**, or set a sleep timer.
- **Kannada and Hindi interface**: a ಕನ್ನಡ | हिन्दी switch at the top changes the native-script labels instantly, without interrupting anything that is playing. The choice is remembered, and the first visit follows the browser language. The app name always shows both scripts. See `js/i18n.js` to add or edit strings.
- **Installable and offline**: it is a PWA, so it can be added to the home screen and works offline once loaded.

There is no backend and no build step. It is plain HTML, CSS and ES modules, using the Web Audio API.

## Run it locally

```sh
npm start        # serves the folder on http://localhost:3000
```

Or use any static file server. The service worker is skipped on `localhost` unless you add `?sw` to the URL.

## Deploy

It is a static site. Point Vercel, Netlify, GitHub Pages or any static host at the repository root. `vercel.json` already sets the headers the service worker and manifest need.

## Layout

```
index.html            the three tabs, settings and About dialog
css/styles.css        saree-inspired theme
js/i18n.js            Kannada / Hindi strings and the language switch
js/app.js             UI wiring, state, sync between tabla and metronome
js/engine.js          shared AudioContext, background playback, scheduler clock
js/tanpura.js         loop player with crossfades
js/tabla.js           synthesised dayan and bayan strokes, theka definitions
js/metronome.js       metronome, accents, subdivisions, speed trainer
audio/tanpura/        tanpura recordings (see Credits)
img/, icons/          saree border tiles and app icons
sw.js                 offline cache
```

## Notes on background playback

Browsers decide what happens when a page is not visible, so behaviour differs a little between devices.

- **Android (Chrome):** designed to keep playing with the screen off or while you switch apps. Another app that starts playing its own audio (a video or music app, say) will pause it. Real-device reports are welcome, since browsers differ.
- **iPhone:** works best after **Share → Add to Home Screen**.
- If something else pauses the audio, the app stops everything so the screen never shows "playing" when nothing is. Tap **Start all** to resume.

## Credits

- Built by [Sachin Kothamasa](https://sachinkothamasa.com/).
- Tanpura recordings courtesy of [Spardha School of Music](https://www.spardhaschoolofmusic.com/tools/tanpura). They are © Spardha and are **not** covered by this project's licence. See [`audio/tanpura/spardha/CREDITS.md`](audio/tanpura/spardha/CREDITS.md).
- The saree-inspired backgrounds are original SVG tiles, drawn in the spirit of traditional South Indian saree borders.

## Licence

The code is released under the [MIT licence](LICENSE). The tanpura recordings are excluded; see [NOTICE.md](NOTICE.md).
