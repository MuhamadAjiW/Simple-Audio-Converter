<p align="center">
  <img src="assets/icon.png" width="96" alt="" />
</p>

<h1 align="center">Simple Audio Converter</h1>

<p align="center">
  Read text aloud in any voice, give a recording a new voice, and pull speech out of noise.<br />
  On your own PC, offline, in one free app.
</p>

<p align="center">
  <a href="https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases/latest"><b>Download for Windows</b></a>
  ·
  <a href="https://github.com/MuhamadAjiW/Simple-Audio-Converter/issues/new">Report a problem</a>
</p>

<p align="center">
  <img src="docs/screenshots/clean-dark.png" alt="The Clean page, with a video split into its original audio, speech and background" />
</p>

## What it does

### Speak

Type or paste text and hear it read aloud. Give it a few seconds of someone's voice and it reads in that voice, or describe the voice you want, such as "warm and calm". A long script is read paragraph by paragraph, with a pause between them that you choose. The language is taken from the text, so there is nothing to pick.

![The Speak page, with two paragraphs read in a cloned voice](docs/screenshots/speak.png)

### Convert

Say a recording again in another voice. The words and the timing stay as they were; only the voice changes. Switch between the original and the result at the same moment to compare them.

![The Convert page, with a recording and its converted version](docs/screenshots/convert.png)

### Clean

Drop in a recording or a video and get three tracks back: the original audio, the speech alone, and the background alone. Use it to rescue an interview recorded in a café, to take the music bed out from under a voice, or simply to save the sound of a video as a WAV file.

![The Clean page, with a video split into three tracks](docs/screenshots/clean.png)

## Why use it

- **Private.** Everything runs on your PC. Your text and your recordings never leave it.
- **Offline.** After the first start, the app needs no internet connection.
- **One file.** Download `Simple Audio Converter.exe` and open it. There is nothing to install.
- **Your GPU, if you have one.** It uses an NVIDIA, AMD or Intel graphics card when it can, and the processor when it cannot.
- **Free and open source,** under the Apache License 2.0.

## Get started

1. Download `Simple Audio Converter.exe` from the [latest release](https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases/latest).
2. Open it. The file is not code-signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.
3. If your PC lacks the Microsoft Visual C++ Runtime, the app offers to download Microsoft's installer. Accept, and approve the installer.
4. Read and accept the license.
5. The app downloads its voice models once, about 6.5 GB. You can close it at any time; it carries on where it stopped.

![The setup screen, downloading the voice models](docs/screenshots/setup.png)

Then pick a page from the bar on the left and go. The **?** button at the bottom left opens help, credits and a link to report a problem.

### What you need

- Windows 11, 64-bit.
- About 7 GB of free disk space for the app and its models.
- An internet connection for the first start only.
- A graphics card is optional. Without one, everything still works on the processor, more slowly.

### Where it keeps its files

| What | Where |
|---|---|
| The app | Wherever you saved `Simple Audio Converter.exe` |
| Voice models and the app's libraries | `%LOCALAPPDATA%\Win Voice\` |
| Your settings | `%APPDATA%\Win Voice\` |

To remove the app, delete `Simple Audio Converter.exe` and both `Win Voice` folders.

## The models

| Page | Model | By | License |
|---|---|---|---|
| Speak | [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) | OpenBMB | Apache 2.0 |
| Convert | [Fun-CosyVoice3-0.5B](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) | FunAudioLLM | Apache 2.0 |
| Clean | [Voice Isolator](https://huggingface.co/inworld/voice-isolator) | Inworld AI | Apache 2.0 |

Every model and library the app uses is listed with its license in [`NOTICE`](NOTICE), which the app also shows.

## Build from source

The app is TypeScript on [Bun](https://bun.com). The window is the system's web view, WebView2 on Windows. Speak runs VoxCPM2 through `voxcpm2-cli` from llama.cpp-omni, on Vulkan or the processor. Convert and Clean run on ONNX Runtime, on DirectML or the processor.

### Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 6.5 GB
bun run voxcpm   # builds voxcpm2-cli for macOS and Windows into vendor/
bun run dev      # opens the window; add --browser to use the browser instead
```

Inworld publishes the Voice Isolator only as PyTorch weights, so its ONNX file is exported once and attached to the `models-1` release. `scripts/export-voice-isolator.py` rebuilds the same file from `denoiser.safetensors` at the revision named in that release, with the `inworld-voice-isolation` package, torch and onnx installed.

### Ship

```sh
bun run bundle   # dist/windows-x64/Simple Audio Converter.exe
```

The bundle is one file, `Simple Audio Converter.exe`, about 260 MB. It carries VoxCPM2's command and ONNX Runtime inside it, and no models. Attach it to the GitHub release as it is. The bundle writes `assets/icon.ico` into the executable; `bun run icon` draws it again from `assets/icon.svg`.

On first start:

- A PC without the Microsoft Visual C++ Runtime offers to download Microsoft's installer, which shows Microsoft's license terms. ONNX Runtime and the window need the runtime.
- The app shows its license and the third-party notices once, and runs only after they are accepted. A change to either text asks again.
- The app unpacks VoxCPM2's command and ONNX Runtime into `%LOCALAPPDATA%\Win Voice\runtime\`. A newer executable unpacks its own copy and removes the older one.
- The app downloads the pinned models into `%LOCALAPPDATA%\Win Voice\models\`, one file at a time, and checks each file's hash. A download that was closed or failed carries on from where it stopped.
- Settings and the license choice stay in `%APPDATA%\Win Voice\`. Removing the app means deleting the executable and both `Win Voice` folders.

## License

Apache License 2.0, in [`LICENSE`](LICENSE). The models and the software the app ships with keep their own licenses, listed in [`NOTICE`](NOTICE).
