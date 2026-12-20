<p align="center">
  <img src="assets/icon.png" width="96" alt="" />
</p>

<h1 align="center">Simple Audio Converter</h1>

<p align="center">
  Read text aloud in any voice, give a recording a new voice, and pull speech out of noise.<br />
  On your own computer, offline, in one free app for Windows, macOS and Linux.
</p>

<p align="center">
  <a href="https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases/latest"><b>Download</b></a>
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

- **Private.** Everything runs on your computer. Your text and your recordings never leave it.
- **Offline.** After the first start, the app needs no internet connection.
- **Nothing to install.** Download one file and open it.
- **Your GPU, if you have one.** On Windows, every page uses an NVIDIA, AMD or Intel graphics card when it can. On macOS, Speak uses the Apple GPU, and on Linux, any Vulkan graphics card. Everything else runs on the processor.
- **Free and open source,** under the Apache License 2.0.

## Get started

Download the file for your system from the [latest release](https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases/latest):

| System | File |
|---|---|
| Windows | `simple-audio-converter.exe` |
| macOS | `simple-audio-converter-macos-arm64.zip` |
| Linux | `simple-audio-converter-linux-x64.tar.gz` |

### Windows

1. Open `simple-audio-converter.exe`. The file is not code-signed, so Windows may show "Windows protected your PC". Choose **More info**, then **Run anyway**.
2. If your PC lacks the Microsoft Visual C++ Runtime, the app offers to download Microsoft's installer. Accept, and approve the installer.

### macOS

1. Open the zip, and move **Simple Audio Converter** to your Applications folder.
2. Open it. The app is not notarized by Apple, so macOS says it cannot verify it. Choose **Done**.
3. Open **System Settings › Privacy & Security**, scroll to Security, and choose **Open Anyway** beside Simple Audio Converter. Confirm with your password. macOS asks this once.

### Linux

1. Unpack the archive and run the app:

   ```sh
   tar -xzf simple-audio-converter-linux-x64.tar.gz
   ./simple-audio-converter
   ```

2. The app opens in its own window when GTK 4 and WebKitGTK 6.0 are installed, and in your browser when they are not. On Debian and Ubuntu, `sudo apt install libgtk-4-1 libwebkitgtk-6.0-4` adds them.

### Then, on every system

1. Read and accept the license.
2. The app downloads its voice models once, about 6.5 GB. You can close it at any time; it carries on where it stopped.

![The setup screen, downloading the voice models](docs/screenshots/setup.png)

Then pick a page from the bar on the left and go. The **?** button at the bottom left opens help, credits and a link to report a problem.

### What you need

- Windows 11, 64-bit; macOS 14 or later on Apple silicon; or 64-bit Linux on an x86 processor with glibc 2.36 or later, such as Debian 12 or Ubuntu 24.04.
- About 7 GB of free disk space for the app and its models.
- An internet connection for the first start only.
- A graphics card is optional. Without one, everything still works on the processor, more slowly.

### Where it keeps its files

| What | Windows | macOS | Linux |
|---|---|---|---|
| Voice models and the app's libraries | `%LOCALAPPDATA%\Win Voice\` | `~/Library/Application Support/Win Voice/` | `~/.local/share/win-voice/` |
| Your settings | `%APPDATA%\Win Voice\` | `~/Library/Application Support/Win Voice/` | `~/.config/win-voice/` |

To remove the app, delete it and these folders.

## The models

| Page | Model | By | License |
|---|---|---|---|
| Speak | [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2) | OpenBMB | Apache 2.0 |
| Convert | [Fun-CosyVoice3-0.5B](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) | FunAudioLLM | Apache 2.0 |
| Clean | [Voice Isolator](https://huggingface.co/inworld/voice-isolator) | Inworld AI | Apache 2.0 |

Every model and library the app uses is listed with its license in [`NOTICE`](NOTICE), which the app also shows.

## Build from source

The app is TypeScript on [Bun](https://bun.com). The window is the system's web view: WebView2 on Windows, WebKit on macOS and WebKitGTK on Linux. Speak runs VoxCPM2 through `voxcpm2-cli` from llama.cpp-omni, on Vulkan, Metal or the processor. Convert and Clean run on ONNX Runtime, on DirectML on Windows and on the processor elsewhere.

### Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 6.5 GB
bun run voxcpm   # builds voxcpm2-cli for macOS, Windows and Linux into vendor/; Linux builds in Docker
bun run dev      # opens the window; add --browser to use the browser instead
```

Inworld publishes the Voice Isolator only as PyTorch weights, so its ONNX file is exported once and attached to the `models-1` release. `scripts/export-voice-isolator.py` rebuilds the same file from `denoiser.safetensors` at the revision named in that release, with the `inworld-voice-isolation` package, torch and onnx installed.

### Ship

```sh
bun run bundle                         # dist/windows-x64/simple-audio-converter.exe
bun run bundle --target darwin-arm64   # dist/darwin-arm64/simple-audio-converter-macos-arm64.zip
bun run bundle --target linux-x64      # dist/linux-x64/simple-audio-converter-linux-x64.tar.gz
```

Each bundle is one executable that carries VoxCPM2's command and ONNX Runtime inside it, and no models. Attach the three files to the GitHub release as they are.

- The Windows executable gets `assets/icon.ico`.
- The macOS executable goes into `Simple Audio Converter.app` with `assets/icon.icns`, signed ad hoc, since Apple silicon runs no unsigned code. It is built from Bun's release build, which runs on older macOS than a Bun built locally.
- The Linux executable is packed in a tar archive, so it stays executable after the download.

`bun run icon` draws all three icon files again from `assets/icon.svg`.

On first start:

- A Windows PC without the Microsoft Visual C++ Runtime offers to download Microsoft's installer, which shows Microsoft's license terms. ONNX Runtime and the window need the runtime.
- The app shows its license and the third-party notices once, and runs only after they are accepted. A change to either text asks again.
- The app unpacks VoxCPM2's command and ONNX Runtime into the `runtime` folder of its local folder, which is `%LOCALAPPDATA%\Win Voice\` on Windows. A newer executable unpacks its own copy and removes the older one.
- The app downloads the pinned models into the `models` folder beside it, one file at a time, and checks each file's hash. A download that was closed or failed carries on from where it stopped.
- Settings and the license choice stay in the settings folder, which is `%APPDATA%\Win Voice\` on Windows. [Where it keeps its files](#where-it-keeps-its-files) lists both folders for each system.

## License

Apache License 2.0, in [`LICENSE`](LICENSE). The models and the software the app ships with keep their own licenses, listed in [`NOTICE`](NOTICE).
