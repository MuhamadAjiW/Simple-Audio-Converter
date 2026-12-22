<p align="center">
  <img src="assets/icon.png" width="96" alt="" />
</p>

<h1 align="center">Simple Audio Converter</h1>

<p align="center">
  AI audio tools for everyone.<br />
  No studio experience required. No uploading your recordings. No subscriptions. No limits.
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

### Many files at once

Every page takes a list as well as one file. Choose or drop several recordings, a zip of them, or record one after another, and Convert or Clean runs each of them in turn. On Speak, **Add text files** takes `.txt` and `.md` files or a zip of them, and **Type another** adds what you type next. Each text becomes its own file, in the same voice and settings. Files with no sound or no text are skipped, and the app says which.

The files are made one at a time, and each appears as soon as it is ready. Skip one, cancel them all, or try a failed one again. Download each file on its own, or **Download all** in one zip; on Clean, the zip holds the speech and the background of every file.

![The Convert page, with three recordings converted in the same voice](docs/screenshots/many.png)

## Why use it

- **Private.** Everything runs on your computer or phone. Your text and your recordings never leave it.
- **Offline.** After the first start, the app needs no internet connection. It contacts GitHub only when you choose **Check for updates**.
- **Nothing to install.** Download one file and open it. On Android, the file is the app to install.
- **Your GPU, if you have one.** On Windows, every page uses an NVIDIA, AMD or Intel graphics card when it can. On macOS, Speak uses the Apple GPU, on Linux, any Vulkan graphics card, and on Android, when you choose **GPU**, a Qualcomm Adreno GPU runs Speak's language model through OpenCL. Everything else runs on the processor.
- **In your language.** The app is shown in 31 languages.
- **Free and open source,** under the Apache License 2.0.

## Use it responsibly

Speak and Convert can make a recording sound like a real person. Use only voices you have the right to use.

- Clone or convert a person's voice only with their permission, or use your own.
- Don't use the app to impersonate anyone, to deceive or defraud, to harass, or to make audio that passes for something a real person said.
- Say that audio is synthetic when you share it, and follow the laws where you live. Some of them require such audio to be labeled.

You are responsible for what you make with the app. It comes without warranty, and its authors accept no liability for how it is used, as the Apache License 2.0 states.

## Get started

Download the file for your system from the [latest release](https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases/latest):

| System  | File                                       |
| ------- | ------------------------------------------ |
| Windows | `simple-audio-converter.exe`               |
| macOS   | `simple-audio-converter-macos-arm64.zip`   |
| Linux   | `simple-audio-converter-linux-x64.tar.gz`  |
| Android | `simple-audio-converter-android-arm64.apk` |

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

### Android

1. Download the APK on your phone, and open it from the notification or the Files app.
2. Android asks to let your browser or Files app install apps. Allow it, then choose **Install**. The app is not from Google Play, so Play Protect may warn about it.
3. The app asks for the microphone only when you choose **Record**.

### Then, on every system

1. Read and accept the license.
2. The app downloads its voice models once, about 6.5 GB. You can close it at any time; it carries on where it stopped.

![The setup screen, downloading the voice models](docs/screenshots/setup.png)

Then pick a page from the bar on the left, or at the bottom on a phone, and go. The **?** button at the bottom left opens help, credits, a link to report a problem, and the app's version with **Check for updates**.

### Language

The globe button at the top right of the license and setup screens, and in the bar once the app starts, picks the language the app is shown in. It starts in your system's language when the app has it, and in English otherwise. There are 31 languages. Search them by a language's own name, its English name or its code. A language model made the translations, and no person has checked them yet, so some words may read oddly. The license and the notices stay in English, and so do error messages that come from a model or a download.

![The language list, open from the bar beside the Speak page](docs/screenshots/language.png)

### Updates

**Check for updates** asks GitHub for its releases. When a newer one exists, **What's new** lists the changes in every release since yours, and **Download** fetches it and checks it against GitHub's SHA-256 hash of the file. Then **Restart** swaps it in for the app you run and opens it again. On macOS the app must be in a folder you can write to, such as Applications. On Android, **Install** opens Android's update prompt; the first time, Android asks you to allow this app to install apps.

### What you need

- Windows 11, 64-bit; macOS 14 or later on Apple silicon; 64-bit Linux on an x86 processor with glibc 2.36 or later, such as Debian 12 or Ubuntu 24.04; or Android 10 or later on a 64-bit ARM phone.
- On a phone, enough memory for the models in use: Speak's models are 3.5 GB, and Convert used 2.9 GB on a computer.
- About 7 GB of free disk space for the app and its models.
- An internet connection for the first start, and to update.
- A graphics card is optional. Without one, everything still works on the processor, more slowly.

### Where it keeps its files

| What                                                     | Windows                                  | macOS                                                   | Linux                                    |
| -------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------- | ---------------------------------------- |
| Voice models, the app's libraries and downloaded updates | `%LOCALAPPDATA%\Simple Audio Converter\` | `~/Library/Application Support/Simple Audio Converter/` | `~/.local/share/simple-audio-converter/` |
| Your settings                                            | `%APPDATA%\Simple Audio Converter\`      | `~/Library/Application Support/Simple Audio Converter/` | `~/.config/simple-audio-converter/`      |

Earlier versions kept these files in `Win Voice` folders, or `win-voice` on Linux. On its first start the app moves them to the new names, so models and settings stay. To remove the app, delete it and these folders. On Android, the app keeps its models and settings in its own storage, and uninstalling it removes them. Results you download go to the Downloads folder.

## The models

| Page    | Model                                                                              | By          | License    |
| ------- | ---------------------------------------------------------------------------------- | ----------- | ---------- |
| Speak   | [VoxCPM2](https://huggingface.co/openbmb/VoxCPM2)                                  | OpenBMB     | Apache 2.0 |
| Convert | [Fun-CosyVoice3-0.5B](https://huggingface.co/FunAudioLLM/Fun-CosyVoice3-0.5B-2512) | FunAudioLLM | Apache 2.0 |
| Clean   | [Voice Isolator](https://huggingface.co/inworld/voice-isolator)                    | Inworld AI  | Apache 2.0 |

Every model and library the app uses is listed with its license in [`NOTICE`](NOTICE), which the app also shows.

## Build from source

The app is TypeScript on [Bun](https://bun.com). The window is the system's web view: WebView2 on Windows, WebKit on macOS and WebKitGTK on Linux. Speak runs VoxCPM2 through `voxcpm2-cli` from llama.cpp-omni, on Vulkan, Metal, OpenCL or the processor. Convert and Clean run on ONNX Runtime, on DirectML on Windows and on the processor elsewhere.

The Android app in `android/` shows the same page in a WebView, and answers the page's requests from a server inside the app. Its Convert and Clean are a Kotlin port of `src/jobs/convert/` and `src/jobs/clean/`, and its Speak runs `voxcpm2-cli` built with the Android NDK. Its OpenCL backend uses the phone's own `libOpenCL.so`. It runs only the language model's layers, because OpenCL lacks operations VoxCPM2's other parts use, so Speak uses it only when **Run on** is **GPU**.

### Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 6.5 GB
bun run voxcpm   # builds voxcpm2-cli for macOS, Windows, Linux and Android into vendor/; Linux builds in Docker
bun run dev      # opens the window; add --browser to use the browser instead
bun run check    # lint, types, pinned dependencies, the agent harness, the page's English list and the Android compile
bun run strings  # updates src/web/i18n/en.json, the English every translation starts from
bun run translate -- --url http://127.0.0.1:8080  # translates English that has no translation yet, with a local model behind an OpenAI-compatible API
bun run test:flows  # drives the page in Chrome, with GitHub and the model hosts faked
```

`bun install` points Git at the hooks in `.githooks/`, which run the checks before each commit. [`AGENTS.md`](AGENTS.md) is the guide for working on the code.

Inworld publishes the Voice Isolator only as PyTorch weights, so its ONNX file is exported once and attached to the `models-1` release. `scripts/export-voice-isolator.py` rebuilds the same file from `denoiser.safetensors` at the revision named in that release, with the `inworld-voice-isolation` package, torch and onnx installed.

### Ship

```sh
bun run bundle                         # dist/windows-x64/simple-audio-converter.exe
bun run bundle --target darwin-arm64   # dist/darwin-arm64/simple-audio-converter-macos-arm64.zip
bun run bundle --target linux-x64      # dist/linux-x64/simple-audio-converter-linux-x64.tar.gz
bun run bundle --target android-arm64  # dist/android-arm64/simple-audio-converter-android-arm64.apk
```

Each bundle is one file that carries VoxCPM2's command and ONNX Runtime inside it, and no models. Attach the four files to the GitHub release as they are. Start the release notes with a `## What's new` heading and a bullet list; the app shows those bullets as plain text, and shows no **What's new** link when no newer release has them.

- The Windows executable gets `assets/icon.ico`.
- The macOS executable goes into `Simple Audio Converter.app` with `assets/icon.icns`, signed ad hoc, since Apple silicon runs no unsigned code. It is built from Bun's release build, which runs on older macOS than a Bun built locally.
- The Linux executable is packed in a tar archive, so it stays executable after the download.
- The Android app needs the Android SDK and NDK, with `ANDROID_HOME` set when they are not in `~/Library/Android/sdk`. It is signed with the release key that `SIGNING_KEYSTORE` names, whose password is in the file `SIGNING_PASSWORD_FILE` names. Android installs an update only when it is signed with the same key. Without those two variables the app is signed with Android's debug key, as `simple-audio-converter-android-arm64-debug.apk`, for testing; it won't install over a release.

`bun run icon` draws the icons for every system again from `assets/icon.svg`.

On first start:

- A Windows PC without the Microsoft Visual C++ Runtime offers to download Microsoft's installer, which shows Microsoft's license terms. ONNX Runtime and the window need the runtime.
- The app shows its license and the third-party notices once, and runs only after they are accepted. A change to either text asks again.
- The app unpacks VoxCPM2's command and ONNX Runtime into the `runtime` folder of its local folder, which is `%LOCALAPPDATA%\Simple Audio Converter\` on Windows. A newer executable unpacks its own copy and removes the older one.
- The app downloads the pinned models into the `models` folder beside it, one file at a time, and checks each file's hash. A download that was closed or failed carries on from where it stopped.
- Settings and the license choice stay in the settings folder, which is `%APPDATA%\Simple Audio Converter\` on Windows. [Where it keeps its files](#where-it-keeps-its-files) lists both folders for each system.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how.

## License

Apache License 2.0, in [`LICENSE`](LICENSE). The models and the software the app ships with keep their own licenses, listed in [`NOTICE`](NOTICE).
