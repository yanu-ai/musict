# musict

**Learn songs by ear: loop a section, slow it down, and solo one instrument. Free, in your browser.**

**[Try it: musict.iyanu.workers.dev](https://musict.iyanu.workers.dev)**

I'm a musician who learns mostly by ear. I could never find a free tool that did everything I wanted
for transcribing, so I built one for myself, then decided to share it.

![musict playing a song, with its waveform and loop controls in the middle and the six-stem mixer on the right](docs/screenshot.png)

## What it does

- **Loop any section**, name it, and come back to it later.
- **Slow a song down** without changing its pitch, or change the pitch without changing the speed.
- **Split a song into six stems:** vocals, drums, bass, guitar, piano and everything else. Solo, mute or
  rebalance them while the song plays.
- **Try a sample song** that's already split into stems, with nothing to download first.
- **Open audio and video files** (MP3, WAV, M4A, FLAC, MP4) or **YouTube links**. Stems need a file,
  because YouTube doesn't share its audio.
- **Pick up where you left off.** Sections, loops and finished stems are saved in your browser.

Your files stay on your computer unless you agree to upload one.

## How it works

```mermaid
flowchart LR
  A[Song] --> B[7.8-second chunks,<br>your loop first]
  B --> C[AI model<br>in a background thread]
  C --> D[Six stems]
  D --> E[Speed, pitch<br>and looping]
  E --> F[Mixer:<br>solo, mute, volume]
  D --> G[(Saved in<br>your browser)]
```

The AI model is the six-stem version of [Demucs](https://github.com/facebookresearch/demucs). It runs on
your own processor through ONNX Runtime Web, so musict needs no server to separate a song.

**Built with** React, TypeScript, Vite, Tailwind, the Web Audio API, Signalsmith Stretch and ONNX Runtime Web.
Hosted on Cloudflare.

## Design decisions

**Separate in the browser, not on a server.** It costs nothing to run and keeps songs private. The price is
that it's only as fast as your computer, so on slow ones musict offers a free online GPU. It asks first,
because that means uploading the song.

**Use the processor, not the GPU.** A GPU is usually the faster choice for AI, so I measured both on my
MacBook Air. The GPU took 9–30 seconds per chunk and the processor about 4.4.

**Separate the loop first.** When you're learning a part, you need that part now. musict starts with the
chunks around your loop, so you can practise while the rest of the song finishes. Move the loop, and the
work moves with it.

**Play all the stems through one audio processor.** Six separate players could drift apart. Instead, the stems
go through speed, pitch and looping together, and volume is applied afterwards. They stay in time, and the
faders respond instantly.

**Give YouTube its own page.** Fast separation needs browser security settings that block the YouTube player.
So files and YouTube links open on separate pages, each with the settings it needs.

## Speed

How long a song takes to separate the first time. At 1× real time, a 4-minute song takes 4 minutes.

| Computer | Browser | Speed | 4-minute song |
|---|---|---|---|
| MacBook Air M3, 8 GB | Chrome | 1.36× | about 2 min 50 s |
| MacBook Air M3, 8 GB | Safari | 0.84–0.94× | 4 to 4½ min |
| HP, Ryzen 5 3550H, 8 GB | Chrome | 0.41× | about 9 min 20 s |
| HP, Ryzen 5 3550H, 8 GB | Edge | 0.38–0.48× | 8 to 10 min |
| Online GPU (optional) | any | about 8.5× | about 30 s |

Loading the model adds 10 seconds to a minute or so. The online figure comes from a single test and includes
uploading and downloading. You only wait once per song: saved stems reopen in about half a second.

Try your own computer with the [speed test](https://musict.iyanu.workers.dev/benchmark).

## Hard bugs

**Silence when moving the loop.** Each time new stems were ready, the music cut out, but the clock kept
counting. The player deleted the old audio, then copied in the whole song again, with nothing to play in
between. Handing the memory over instead of copying it cut the gap from 180–300 milliseconds to none.

**Downloads that failed only on the live site.** The AI model downloaded fine on my computer, but not once
musict was online. Browsers tell a server which page a request came from, and Hugging Face was refusing
requests from `workers.dev` addresses. Leaving that detail out fixed it.

**A model that ran out of memory before it started.** The AI model crashed while loading, before it had
touched any audio. The cause was the step meant to make it faster: the optimizer needed more memory than a
browser allows. Turning it off fixed the crash, and it still separates faster than real time on my Mac in Chrome.

## Known limits

- Piano is the weakest stem.
- Stems work on songs up to 10 minutes. Songs up to 20 minutes can be played.
- The online GPU allows only a few songs a day, shared by everyone who uses it.
- Tested in Chrome, Edge and Safari. Not yet in Firefox.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or later.

```
git clone https://github.com/yanu-ai/musict.git
cd musict/frontend
npm install
npm run dev
```

Then open http://localhost:5173.

### With Docker

No Node.js needed, only [Docker](https://docs.docker.com/get-started/get-docker/):

```
git clone https://github.com/yanu-ai/musict.git
cd musict
docker build -t musict frontend
docker run --rm -p 8080:8080 musict
```

Then open http://localhost:8080. Songs are still separated in your browser, as on the live site, and the
AI model is still downloaded the first time. To open it from another device, put it behind HTTPS: browsers
turn off fast separation on plain `http://` addresses other than localhost.

## Credits

- [Demucs](https://github.com/facebookresearch/demucs) by Meta Research, as
  [converted for ONNX by StemSplit](https://huggingface.co/StemSplitio/htdemucs-6s-onnx)
- [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) for speed and pitch
- [ONNX Runtime Web](https://onnxruntime.ai) for running the model in the browser
- [House of the Rising Sun](https://freemusicarchive.org/music/holiznacc0/house-of-the-rising-sun) by HoliznaCC0 (CC0), the sample song
- [stemsep](https://github.com/dario-loi/stemsep), which powers the optional online GPU

## Licence

[MIT](LICENSE)
