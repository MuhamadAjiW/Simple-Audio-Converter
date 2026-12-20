# Win Voice

A one-page tool that reads text aloud in a voice from a recording, and says a recording again in another voice. It runs on the machine, in its own window, and ships for Windows as a folder with one executable.

- Text to speech is VoxCPM2, run by `voxcpm2-cli` from llama.cpp-omni on Vulkan, or on the CPU.
- Voice conversion is CosyVoice 3 in ONNX, run by ONNX Runtime on DirectML on Windows, or on the CPU.
- The window is the system's web view: WebView2 on Windows, which Windows 11 includes.

## Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 6.5 GB
bun run voxcpm   # builds voxcpm2-cli for macOS and Windows into vendor/
bun run dev      # opens the window; add --browser to use the browser instead
```

Inworld publishes the Voice Isolator only as PyTorch weights, so its ONNX file is exported once and attached to the `models-1` release. `scripts/export-voice-isolator.py` rebuilds the same file from `denoiser.safetensors` at the revision named in that release, with the `inworld-voice-isolation` package, torch and onnx installed.

## Ship

```sh
bun run bundle   # dist/windows-x64/WinVoice.exe
```

The bundle is one file, `WinVoice.exe`, about 260 MB. It carries VoxCPM2's command and ONNX Runtime inside it, and no models. Attach it to the GitHub release as it is. The bundle writes `assets/icon.ico` into the executable; `bun run icon` draws it again from `assets/icon.svg`.

On first start:

- A PC without the Microsoft Visual C++ Runtime offers to download Microsoft's installer, which shows Microsoft's license terms. ONNX Runtime and the window need the runtime.
- The app shows its license and the third-party notices once, and runs only after they are accepted. A change to either text asks again.
- The app unpacks VoxCPM2's command and ONNX Runtime into `%LOCALAPPDATA%\Win Voice\runtime\`. A newer executable unpacks its own copy and removes the older one.
- The app downloads the pinned models into `%LOCALAPPDATA%\Win Voice\models\`, one file at a time, and checks each file's hash. A download that was closed or failed carries on from where it stopped.
- Settings and the license choice stay in `%APPDATA%\Win Voice\`. Removing the app means deleting the executable and both `Win Voice` folders.

## License

Apache License 2.0, in `LICENSE`. The models and the software the app ships with keep their own licenses, listed in `NOTICE`.
