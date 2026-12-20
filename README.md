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

The folder holds `WinVoice.exe`, `bin/` with VoxCPM2's command, `ort/` with ONNX Runtime and `models/`. On first start, a PC without the Microsoft Visual C++ Runtime offers to install it from Microsoft. ONNX Runtime and the window need it.
