# Win Voice

A one-page tool that reads text aloud in a voice from a recording, and says a recording again in another voice. It runs on the machine, in its own window, and ships for Windows as a folder with one executable.

- Text to speech is VoxCPM2, run by `voxcpm2-cli` from llama.cpp-omni on Vulkan, or on the CPU.
- Voice conversion is CosyVoice 3 in ONNX, run by ONNX Runtime on DirectML on Windows, or on the CPU.
- The window is the system's web view: WebView2 on Windows, which Windows 11 includes.

## Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 5.6 GB
bun run voxcpm   # builds voxcpm2-cli for macOS and Windows into vendor/
bun run dev      # opens the window; add --browser to use the browser instead
```

## Ship

```sh
bun run bundle   # dist/windows-x64/WinVoice/
```

The folder holds `WinVoice.exe`, `bin/` with VoxCPM2's command, `ort/` with ONNX Runtime, `models/`, `LICENSE` and `NOTICE`. The bundle writes `assets/icon.ico` into the executable; `bun run icon` draws it again from `assets/icon.svg`.

On first start:

- A PC without the Microsoft Visual C++ Runtime offers to download Microsoft's installer, which shows Microsoft's license terms. ONNX Runtime and the window need the runtime.
- The app shows its license and the third-party notices once, and runs only after they are accepted. A change to either text asks again.

## License

Apache License 2.0, in `LICENSE`. The models and the software the app ships with keep their own licenses, listed in `NOTICE`.
