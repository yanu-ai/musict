# Muscit (music transcriber)

A web app that helps musicians learn songs by ear: load a song, loop a section,
slow it down without changing pitch, and isolate instrument stems (vocals,
drums, bass, guitar, piano, other) to hear parts clearly.

## Stack
- Frontend: React 19 + TypeScript + Vite + Tailwind, in `frontend/`.
  Hosted on Cloudflare Workers (static assets) at https://musict.iyanu.workers.dev,
  built and deployed by Cloudflare on every push to `main` (`frontend/wrangler.jsonc`).
- Audio: Web Audio API + signalsmith-stretch (time-stretch, pitch shift and
  gapless looping on the audio thread). Per-song work saved in IndexedDB (idb-keyval).
- Stem separation: HT-Demucs 6-stem (ONNX) in the browser with `onnxruntime-web`,
  in a Web Worker, with our own chunking (`frontend/src/separation/`). See design below.
- Docker for self-hosting: `frontend/Dockerfile` (Node build, then nginx on port 8080).

## Current state
- Player v1 works: open a file or YouTube link, waveform, sections and markers,
  A–B loop, speed and pitch with pitch preservation, recents, projects saved per song.
- Stems work for uploaded files (build plan steps 1–3 done): "Separate stems" with a
  one-time OK for the model download, then optional auto-start for new songs. The
  current loop is separated first and playable early; moving the loop moves the work.
  `StemMixer` faders, mute and solo drive per-stem volumes in the engine.
- Stem reloads (each time a moved loop becomes ready) are gapless: `engine.setStems` sends
  `dropBuffers` and `addBuffers` together with a transfer list. Copying, or awaiting the
  drop first, left 180–300 ms of silence on a 5:21 song; now 0 ms (also at 9:30). Measure with
  `window.musictEngine` (dev only) and a worklet counting silent samples on `stemGains`.
- Mixer settings only apply where the song is separated. Elsewhere the whole mix sits in
  Other, so solo would be silent and mute would do nothing; `engine.applyGains` plays the
  original there instead, and the Stems panel says so ("Not separated here yet").
- Finished stems are saved per song in IndexedDB (`lib/stemStorage.ts`) and reload in about
  half a second, without the model. 16-bit, five stems (Other is rebuilt from the mix):
  up to ~53 MB per minute of music. They're kept while the song is in Recent (8 songs).
  Only complete separations are saved: a "complete" record (model, length) is written last.
  Bump `BrowserSeparator.model` when changing models, so old stems are separated again.
- Speed test at `/benchmark` (`Benchmark.tsx`, not linked from the app): times the real
  separator on 60 s of generated audio (11 chunks) with a "Copy results" button. Same
  test everywhere, so results compare directly. M3 MacBook Air (8 GB), Chrome: 1.36x real
  time, 4.0 s per chunk, 10.9 s model load. Safari 17.6, two runs: 0.94x then 0.84x,
  5.8 then 6.5 s per chunk, 15.5 then 17.3 s load.
- Safari 17.6 tested on the live site: separating, moving the loop, soloing and reopening
  saved stems all work. Still to confirm in a normal window: that Safari keeps the
  downloaded model after a reload (automated Safari drops all Cache Storage).
  HP desktop, Ryzen 5 3550H (4 cores / 8 threads), 8 GB (5.92 usable), Edge 159, two runs:
  0.38x then 0.48x real time, 14.3 then 11.4 s per chunk, 71 then 35 s model load.
  Chrome 158 on the same HP: 0.41x, 13.3 s per chunk, so the browser isn't the limit.
- Speed-ups measured on the M3 (Dec 2026), per 7.8 s chunk; today's setup is ~4.4 s:
  - WebGPU: 9-30 s and erratic, with both ORT GPU builds, optimizer on or off. Stems match.
    Needs a converted 285 MB model (`kramp/htdemucs-6s-webgpu-onnx`). Not worth it here.
  - 8 threads instead of 4: 4.6-4.9 s, slower. Not tried on the HP.
  - That pre-optimized model on the CPU: loads in 0.6 s instead of 10.7 s, but 5.2 s per chunk
    and twice the download. Only wins on jobs under ~15 chunks, such as a single loop.
  - Chunk overlap 10% instead of 25%: 18% fewer chunks. Stems differ a bit more from a 50%
    reference (piano 12.6 vs 14.8 dB, bass 19.6 vs 24.3). Needs a listening check.
- Deciding: the 10% overlap (listening check) and keeping the model loaded between songs.
- `README.md` (with `docs/screenshot.png`) and an MIT `LICENSE` are in place.
- Docker level 1 works: 91.5 MB image. `.github/workflows/docker.yml` builds it on every push and checks
  headers, file types and that each page starts in Chrome. Also tested on the Mac with Colima (since
  removed): separating, saved stems, solo, YouTube. The build leaves out the Cloudflare visitor counter.
- The download prompts don't give the model's size, only "Best on Wi-Fi" (the user's choice).
- Ready to share: privacy page at `/privacy` (`Privacy.tsx`; update it whenever musict talks to a new service or
  the online GPU moves), "Give feedback" (a Google Form, nothing required) and "Privacy" links in the footer, and
  a link preview (`og:` tags in `index.html`, `public/preview.png`). Not tested in Firefox.
- Phones: the layout fits, and touch devices see "Stems work best on a computer". Separating on a real phone is untested.
- "Try a sample song" (`lib/sample.ts`): 38 s of "House of the Rising Sun" by HoliznaCC0 (CC0), 4:00.85 to 4:39.25.
  Four AAC parts in `src/assets/sample` (3.1 MB), separated ahead of time and saved as that song's stems, so there's
  no model download. The song is the parts added up, so they line up in every browser. Bass and piano barely play
  there, so they sit in Other and their faders start hidden. Remake the parts if the model changes (`SEPARATION_MODEL`).
- **Next up:** deciding how to use a visitor's own GPU (WebGPU), then our own Space in January.
  GPU plan: test on a gaming PC in January with `/benchmark` before building the automatic choice (details to agree).
- YouTube mode can't use stems (YouTube doesn't share raw audio):
  `YouTubePlayer.capabilities.stems` is false. Stems are for uploaded files only.
- TypeScript pinned to ~6.0 because typescript-eslint doesn't support TS 7 yet.
- Pushed to github.com/yanu-ai/musict.

## Cross-origin isolation (decided)
Multi-threaded WASM needs the page to be cross-origin isolated (COOP `same-origin` +
COEP `require-corp`), but those headers block the YouTube embed (Chrome and Safari).
So the app is two addresses:
- `/`: home and file mode, **isolated** (fast separation).
- `/youtube/?v=<id>`: YouTube mode, **not isolated**.
Headers are set per path by `frontend/public/_headers` (Cloudflare) and a plugin in
`frontend/vite.config.ts` (dev/preview). Docker does it in `frontend/nginx.conf`.
Moving between modes is a page load; a file opened from YouTube mode is handed to
`/` through IndexedDB (`saveHandoff`/`takeHandoff` in `lib/storage.ts`, routes in
`lib/routes.ts`).

## Stem separation design (decided)
One **Separator** interface (audio in, stems out, progress reported) with three
implementations. The rest of the app never cares which one ran.

Order of preference:
1. **Local server**: used when the app is self-hosted and the server responds.
   Preferred because the user chose to self-host: no quotas, bigger models
   (htdemucs_ft, maybe a RoFormer "HQ mode"), fast on NVIDIA GPUs (Linux/Windows).
   Docker on a Mac can't reach the GPU, so it's CPU-only there (better quality, slower).
   The server reports its device and models so the UI can say what it's using.
2. **Browser** (built: `BrowserSeparator`): HT-Demucs 6-stem exported to ONNX, run with
   onnxruntime-web (WASM, CPU) in a Web Worker. Default on the public site. Costs $0 at
   any scale and the audio never leaves the device. How it works:
   - `chunks.ts` cuts the song into 7.8 s chunks overlapping by 1/4, crossfaded so the
     overlaps sum to 1; chunks touching the loop go first (`nextChunk`).
   - The page sends one chunk at a time to the worker (`browser.worker.ts`), so the
     worker never holds the whole song; one worker per job, freed at the end.
   - ORT's graph optimizer runs out of memory on this model (`std::bad_alloc`), so
     `graphOptimizationLevel: 'disabled'`. ORT's 29.5 MB `.wasm` loads from jsDelivr
     (Cloudflare's 25 MiB file limit); its small `.mjs` must stay same-origin.
   - Speed on the M3 MacBook Air (8 GB), foreground tab, 4 threads: model load ~10 s,
     ~3.8 s per 7.8 s chunk (~2x real time). Auto-started jobs use 2 threads.
   - **Speed depends on Chrome treating the tab as foreground.** Background tabs get
     low OS priority (efficiency cores, ~6x slower). Timings from Claude's automated
     tab are unreliable; earlier "production build is 7x slower" was this artifact.
   - Without cross-origin isolation it's single-threaded and much slower.
   - Separation is capped at 10 minutes of audio (memory).
3. **ZeroGPU** (built: `OnlineSeparator`): offered only on slow computers, next to the browser
   job, and used only if the person says yes to uploading. How it works:
   - **Slow** means a 4-minute song would take over 7 minutes (`speed.ts`), judged by timing
     two chunks (the faster one counts), not specs (the HP and Mac both report 8 cores), and kept in
     IndexedDB. Skips chunks timed in hidden tabs; allows 1.7x for automatic 2-thread jobs
     (measured ~1.55x). No offer if less than 2 minutes are left.
   - The browser keeps separating meanwhile. Whichever finishes first wins, so if online
     fails nothing is lost. Asks at most once per song.
   - Sends the decoded audio as 16-bit WAV named `song.wav`, not the original file, so stems
     line up (checked: 0 samples off). Scaled to a 0.5 peak and scaled back, because the Space
     turns down anything above 0.9, which would break "Other". Only accepts files from the Space.
   - Uses the public Space `Neervana/stemsep` for now (Apache 2.0, code at dario-loi/stemsep,
     same model). **It isn't ours:** it can vanish, runs one song at a time for everyone, and
     keeps uploads for an hour or more. The notice in `SeparationPanel` says so.
   - Measured: 4 minutes in ~28 s, 30 seconds in ~10 s, including transfers. Worked on the HP.
   - **The free runs are one shared pool** for everyone not signed in to Hugging Face, on every
     copy of musict, local ones included: about 3 a day as seen so far, refused from two different
     networks. The refusal only comes after the upload, so the offer is then hidden for 3 hours.
     The panel says why online failed (`OnlineFailure`), in our words, not the Space's.
   - For people to use their own allowance (5 min a day): "Sign in with Hugging Face". Needs our
     own Space, since a stranger's shouldn't receive anyone's login. Alternative to consider:
     separate on the Space's own page, then load the stems into musict from files.
   - TODO from about 2027-01-20, once the user's Hugging Face account (made 2026-12-20, email
     verified) is over 30 days old, which free ZeroGPU hosting requires: our own copy that
     deletes files right after use. Then change `SPACE`/`SPACE_NAME` and the notice.

Model (decided): `htdemucs_6s` (vocals, drums, bass, other, guitar, piano), the MIT
ONNX export by StemSplitio (`htdemucs_6s_fp16weights.onnx`, 136 MB). Piano is the
weakest stem. RoFormer models are better quality but large and some weights are
non-commercial: server-only, later.

Playback (decided): one 12-channel signalsmith-stretch node (6 stems × L/R) with a
GainNode per stem after stretching, so stems never drift and faders are instant.
"Other" is rebuilt as mix minus the other five, so stems sum exactly to the original
("stems off" = all gains 1). The engine runs at 44.1 kHz, the model's rate.

Rules:
- Ask before downloading the model (136 MB). Download on first "Separate", not on
  page load. It loads from our own copy, `yanu-ai/htdemucs-6s-onnx` on Hugging Face, pinned to a
  commit; StemSplitio's original (same bytes) is the backup, and copies saved from it still count.
- Save stems per song so nothing is separated twice.
- Servers delete uploaded audio right after processing and never store or re-serve it.
- One Python separation app (Gradio) serves both ZeroGPU and the Docker backend.
- No Kubernetes: there are no servers of our own to orchestrate.

Open questions (decide when we get there):
- Smaller saved stems: Opus would be ~9x smaller, but Safari can't encode audio before 26.
- Keep the worker (and loaded model) alive between songs to skip the ~10 s load?
- Pre-optimize the ONNX model offline (e.g. Colab) to win back the graph optimizer.

## Build plan
1. ~~Browser separator behind the Separator interface.~~ Done.
2. ~~Stem playback in the engine, `StemMixer` enabled.~~ Done.
3. ~~Try `htdemucs_6s` and pick the default stem set.~~ Done: 6-stem.
4. ~~UX: download consent, progress, cancel, saving stems per song.~~ Done.
5. Measure on a few devices; write up the tradeoffs in the README.
6. ~~Docker level 1: frontend served by nginx, same per-path isolation headers.~~ Done.
7. Gradio separation app, tested locally on the Mac.
8. Online option for slow computers: built, using someone else's Space. Move it to our own.
9. Docker level 2: docker compose with frontend + separation server for self-hosters.

## How I want to work
- I'm learning as I build. Go one step at a time and explain new concepts briefly.
- Don't run ahead: ask before creating files, installing packages, or running
  multi-step changes. Let me type commands myself when it helps me learn.
- Plan the player screen's features and design before writing UI code.
- Commit to Git after each small thing works.
