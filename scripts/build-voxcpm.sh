#!/usr/bin/env bash
# Builds voxcpm2-cli from llama.cpp-omni into vendor/voxcpm/<target>/.
# Usage: scripts/build-voxcpm.sh [darwin-arm64] [windows-x64] [linux-x64] [android-arm64]   (all by default)
set -euo pipefail

commit=d999174973c6e35054779af91d7641c23f7dcfab
root=$(cd "$(dirname "$0")/.." && pwd)
work=$root/build/voxcpm
src=$work/llama.cpp-omni
patches=("$root"/patches/voxcpm/*.patch)
targets=("$@")
[ ${#targets[@]} -gt 0 ] || targets=(darwin-arm64 windows-x64 linux-x64 android-arm64)

common=(
  -G Ninja
  -DCMAKE_BUILD_TYPE=Release
  -DGGML_NATIVE=OFF
  -DLLAMA_BUILD_TESTS=OFF
  -DLLAMA_BUILD_EXAMPLES=OFF
  -DLLAMA_BUILD_SERVER=OFF
  -DLLAMA_BUILD_APP=OFF
  -DLLAMA_BUILD_UI=OFF
  -DLLAMA_OPENSSL=OFF
)

fetch() {
  local stamp
  stamp=$(printf '%s\n' "$commit" | cat - "${patches[@]}" | shasum -a 256 | cut -d' ' -f1)
  if [ "$(cat "$src/.stamp" 2>/dev/null)" = "$stamp" ]; then return; fi
  # A new source tree keeps its archive mtimes, so old objects would look current.
  rm -rf "$src" "$work"/llama.cpp-omni-* "$work"/darwin-arm64 "$work"/windows-x64 "$work"/linux-x64 "$work"/android-arm64
  mkdir -p "$work"
  curl -fsSL "https://github.com/tc-mb/llama.cpp-omni/archive/$commit.tar.gz" | tar -xz -C "$work"
  mv "$work/llama.cpp-omni-$commit" "$src"
  for patch in "${patches[@]}"; do patch -d "$src" -p1 --forward --quiet < "$patch"; done
  echo "$stamp" > "$src/.stamp"
}

install_to() {
  local out=$root/vendor/voxcpm/$1 bin=$2
  rm -rf "$out"
  mkdir -p "$out"
  cp "$bin"/voxcpm2-cli* "$out"/
  if compgen -G "$bin/*.dll" > /dev/null; then cp "$bin"/*.dll "$out"/; fi
  if compgen -G "$bin/*.so" > /dev/null; then cp "$bin"/*.so "$out"/; fi
  echo "built $out"
}

build_darwin() {
  local dir=$work/darwin-arm64
  cmake -S "$src" -B "$dir" "${common[@]}" \
    -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 \
    -DBUILD_SHARED_LIBS=OFF \
    -DGGML_METAL=ON \
    -DGGML_METAL_EMBED_LIBRARY=ON
  cmake --build "$dir" --target voxcpm2-cli
  install_to darwin-arm64 "$dir/bin"
}

# MinGW has no Vulkan import library, so one is made from the header's prototypes.
vulkan_import_lib() {
  local headers=$1 def=$work/vulkan-1.def lib=$work/libvulkan-1.dll.a
  { echo "LIBRARY vulkan-1.dll"; echo "EXPORTS"
    grep -h -A1 '^VKAPI_ATTR' "$headers/vulkan/vulkan_core.h" "$headers/vulkan/vulkan_win32.h" \
      | grep -o 'VKAPI_CALL vk[A-Za-z0-9]*' | sed 's/VKAPI_CALL //' | sort -u
  } > "$def"
  x86_64-w64-mingw32-dlltool -d "$def" -l "$lib" -D vulkan-1.dll
  echo "$lib"
}

build_windows() {
  local dir=$work/windows-x64 headers lib
  headers=$(brew --prefix vulkan-headers)/include
  lib=$(vulkan_import_lib "$headers")
  # -static keeps libstdc++, libgcc and winpthread inside each binary, so no MinGW DLL ships.
  # ggml-vulkan finds the SPIR-V headers but never adds their include path.
  # GCC 16 defaults to C++20, where llama's `requires` variable is a keyword.
  cmake -S "$src" -B "$dir" "${common[@]}" \
    -DCMAKE_SYSTEM_NAME=Windows \
    -DCMAKE_SYSTEM_PROCESSOR=x86_64 \
    -DCMAKE_CXX_STANDARD=17 \
    -DCMAKE_C_COMPILER=x86_64-w64-mingw32-gcc \
    -DCMAKE_CXX_COMPILER=x86_64-w64-mingw32-g++ \
    -DCMAKE_RC_COMPILER=x86_64-w64-mingw32-windres \
    -DCMAKE_EXE_LINKER_FLAGS="-static -s" \
    -DCMAKE_SHARED_LINKER_FLAGS="-static -s -Wl,--exclude-libs,ALL" \
    -DCMAKE_MODULE_LINKER_FLAGS="-static -s -Wl,--exclude-libs,ALL" \
    -DBUILD_SHARED_LIBS=ON \
    -DGGML_BACKEND_DL=ON \
    -DGGML_CPU=ON \
    -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON \
    -DGGML_VULKAN=ON \
    -DVulkan_INCLUDE_DIR="$headers" \
    -DVulkan_LIBRARY="$lib" \
    -DVulkan_GLSLC_EXECUTABLE="$(brew --prefix shaderc)/bin/glslc" \
    -DSPIRV-Headers_DIR="$(brew --prefix spirv-headers)/share/cmake/SPIRV-Headers" \
    -DCMAKE_CXX_FLAGS="-isystem $(brew --prefix spirv-headers)/include"
  cmake --build "$dir" --target voxcpm2-cli ggml-cpu ggml-vulkan
  install_to windows-x64 "$dir/bin"
}

# Debian 12's glibc 2.36 sets the oldest Linux it runs on; the Vulkan backend loads only where libvulkan exists.
build_linux() {
  local dir=build/voxcpm/linux-x64 headers=build/voxcpm/Vulkan-Headers-1.4.363
  # Debian's Vulkan headers predate VK_EXT_layer_settings, which ggml-vulkan uses; the loader stays Debian's.
  [ -d "$root/$headers" ] || curl -fsSL https://github.com/KhronosGroup/Vulkan-Headers/archive/refs/tags/v1.4.363.tar.gz | tar -xz -C "$root/build/voxcpm"
  docker run --rm --platform linux/amd64 -v "$root:/repo" -w /repo debian:12 bash -euc "
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cmake ninja-build g++ libvulkan-dev glslc spirv-headers > /dev/null
    cmake -S build/voxcpm/llama.cpp-omni -B $dir ${common[*]} \\
      -DBUILD_SHARED_LIBS=ON \\
      -DGGML_BACKEND_DL=ON \\
      -DGGML_CPU=ON \\
      -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON \\
      -DGGML_VULKAN=ON \\
      -DVulkan_INCLUDE_DIR=/repo/$headers/include \\
      -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON \\
      '-DCMAKE_INSTALL_RPATH=\$ORIGIN' \\
      '-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc -s' \\
      '-DCMAKE_SHARED_LINKER_FLAGS=-static-libstdc++ -static-libgcc -s' \\
      '-DCMAKE_MODULE_LINKER_FLAGS=-static-libstdc++ -static-libgcc -s'
    cmake --build $dir --target voxcpm2-cli ggml-cpu ggml-vulkan
  "
  install_to linux-x64 "$root/$dir/bin"
}

# The Khronos loader is built only to link against; the phone's own libOpenCL.so runs the GPU.
opencl_loader() {
  local ndk=$1 ver=2026.05.29 dir=$work/opencl
  mkdir -p "$dir"
  for repo in OpenCL-Headers OpenCL-ICD-Loader; do
    [ -d "$dir/$repo-$ver" ] || curl -fsSL "https://github.com/KhronosGroup/$repo/archive/refs/tags/v$ver.tar.gz" | tar -xz -C "$dir"
  done
  cmake -S "$dir/OpenCL-ICD-Loader-$ver" -B "$dir/loader" -G Ninja -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI=arm64-v8a \
    -DANDROID_PLATFORM=android-29 \
    -DOPENCL_ICD_LOADER_HEADERS_DIR="$dir/OpenCL-Headers-$ver" \
    -DBUILD_TESTING=OFF > /dev/null
  cmake --build "$dir/loader" -j 4 > /dev/null
  opencl_headers=$dir/OpenCL-Headers-$ver
  opencl_lib=$dir/loader/libOpenCL.so
}

# Each CPU variant is a library ggml picks from at start, by what the phone's processor supports.
# The OpenCL backend loads only where the phone has libOpenCL.so, and only Adreno GPUs pass its check.
build_android() {
  local dir=$work/android-arm64 ndk=${ANDROID_NDK_HOME:-$(ls -d "$HOME"/Library/Android/sdk/ndk/* | sort -V | tail -1)}
  local opencl_headers opencl_lib
  opencl_loader "$ndk"
  cmake -S "$src" -B "$dir" "${common[@]}" \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI=arm64-v8a \
    -DANDROID_PLATFORM=android-29 \
    -DANDROID_STL=c++_shared \
    -DBUILD_SHARED_LIBS=ON \
    -DGGML_BACKEND_DL=ON \
    -DGGML_CPU_ALL_VARIANTS=ON \
    -DGGML_OPENMP=OFF \
    -DGGML_OPENCL=ON \
    -DOpenCL_INCLUDE_DIR="$opencl_headers" \
    -DOpenCL_LIBRARY="$opencl_lib" \
    -DCMAKE_SHARED_LINKER_FLAGS=-s \
    -DCMAKE_MODULE_LINKER_FLAGS=-s \
    -DCMAKE_EXE_LINKER_FLAGS=-s
  local variants
  variants=$(ninja -C "$dir" -t targets all | grep -o '^ggml-cpu-android[^:]*' | sort -u)
  # Four jobs keep the compilers' memory in check.
  cmake --build "$dir" -j 4 --target voxcpm2-cli ggml-opencl $variants
  install_to android-arm64 "$dir/bin"
  cp "$ndk"/toolchains/llvm/prebuilt/*/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so "$root/vendor/voxcpm/android-arm64/"
}

for formula in cmake ninja mingw-w64 shaderc vulkan-headers spirv-headers; do
  brew list --versions "$formula" > /dev/null || brew install "$formula"
done
fetch
for target in "${targets[@]}"; do
  case $target in
    darwin-arm64) build_darwin ;;
    windows-x64) build_windows ;;
    linux-x64) build_linux ;;
    android-arm64) build_android ;;
    *) echo "unknown target $target" >&2; exit 1 ;;
  esac
done
