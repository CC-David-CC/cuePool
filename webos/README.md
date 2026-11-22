# CuePool for WebOS

Use the CuePool entry in Audio Tools to create or open a native `.qproj`
show. Add text cues and markers, edit show and cue fields, and select a text
cue to preview its contents. Save or Save as uses the active WebOS Files
workspace and its revision checks. Show format 11 supports editing. Older
formats supported by the native migrator open for inspection.

The browser runs the CuePool show-file model. Use the native application for
sequencing, audio and video, and show-device output.

Build from this checkout with Rust 1.97 or newer, the
`wasm32-unknown-unknown` target, and wasm-bindgen CLI 0.2.129.

```sh
CARGO_TARGET_DIR=/absolute/path/build cargo build --locked --manifest-path webos/engine/Cargo.toml --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir /absolute/path/wasm --out-name cuepool --no-typescript /absolute/path/build/wasm32-unknown-unknown/release/cuepool_webos.wasm
python3 webos/package.py /absolute/path/wasm /absolute/path/cuepool-site
```

Build the WebOS parent with the CuePool pin checked out and pass
`--cuepool-site /absolute/path/cuepool-site` to `scripts/build_viewer.mjs`.
