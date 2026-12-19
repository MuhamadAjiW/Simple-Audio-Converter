# Win Voice

A one-page tool that reads text aloud in a voice from a recording, and says a recording again in another voice. It runs on the machine, and ships for Windows as a folder with one executable.

- Text to speech is VoxCPM2, run by `voxcpm2-cli` from llama.cpp-omni on Vulkan, or on the CPU.
- Voice conversion is CosyVoice 3 in ONNX, run by ONNX Runtime on DirectML on Windows, or on the CPU.

## Develop

```sh
bun install
bun run models   # downloads the pinned weights into models/, 5.6 GB
bun run dev
```
