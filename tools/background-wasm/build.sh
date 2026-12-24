#!/usr/bin/env bash
# Builds public/background/person.wasm from the desktop app's own code (modnite/hearth-live-messenger, desktop/hearth-call).
# Usage: tools/background-wasm/build.sh <path to hearth-live-messenger>     Needs: rustup target add wasm32-wasip1
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
from=${1:?the path to hearth-live-messenger}/desktop/hearth-call
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/src" "$work/res"
cp "$here/lib.rs" "$from/src/background.rs" "$from/src/person.rs" "$work/src/"
cp "$from/res/person.bin" "$work/res/"
cat > "$work/Cargo.toml" <<'T'
[package]
name = "person"
version = "0.1.0"
edition = "2021"
[lib]
crate-type = ["cdylib"]
[profile.release]
opt-level = 3
lto = true
codegen-units = 1
panic = "abort"
strip = true
T
RUSTFLAGS="-C target-feature=+simd128" cargo build --quiet --release --target wasm32-wasip1 --manifest-path "$work/Cargo.toml"
cp "$work/target/wasm32-wasip1/release/person.wasm" "$here/../../public/background/person.wasm"
ls -l "$here/../../public/background/person.wasm"
