#!/bin/sh
# nn.c -> client/src/lib/scan/kernels.ts (both builds, as base64). Needs clang with wasm32 and wasm-ld.
set -e
cd "$(dirname "$0")"
F="--target=wasm32 -O3 -ffast-math -funroll-loops -nostdlib -Wl,--no-entry -Wl,--import-memory -Wl,-z,stack-size=4096 -Wl,--strip-all"
clang $F -msimd128 nn.c -o /tmp/nn-simd.wasm
clang $F nn.c -o /tmp/nn-plain.wasm
{
  echo "// made by tools/vision/wasm/build.sh from nn.c: don't edit"
  echo "export const SIMD = '$(base64 -w0 /tmp/nn-simd.wasm)';"
  echo "export const PLAIN = '$(base64 -w0 /tmp/nn-plain.wasm)';"
} > ../../../client/src/lib/scan/kernels.ts
ls -l /tmp/nn-simd.wasm /tmp/nn-plain.wasm
