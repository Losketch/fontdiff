# FontDiff

A font comparison and inspection tool with a Rust CLI and a WebAssembly-powered web interface.

## Prerequisites

- Rust and Cargo (stable)
- Node.js and pnpm
- Git
- wasm-pack

```sh
rustup component add rustfmt clippy
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
pnpm install --frozen-lockfile
```

## Quality Checks

```sh
cargo test --release
cargo clippy --all-targets -- -D warnings
cargo fmt --check
pnpm test
```

## Dependency Updates

Install the dependency update tools if needed:

```sh
cargo install cargo-edit --locked
pnpm add -g npm-check-updates
```

### Rust

```sh
cargo upgrade -i --dry-run
cargo upgrade -i
cargo update
```

`cargo upgrade -i` updates dependency requirements in `Cargo.toml`, including incompatible versions. `cargo update` refreshes `Cargo.lock` within the declared requirements.

### JavaScript

```sh
ncu
ncu -u
pnpm install
```

Review dependency changes and rerun the quality checks after updating.

## Web Development

```sh
wasm-pack build --target web --release
pnpm start
```

Rebuild WebAssembly after changing Rust source files.

## Production Build

```sh
wasm-pack build --target web --release
pnpm run build
```

The web build is generated in `dist/`.

## GitHub Pages Deployment

```sh
npm run deploy:pages
```

The deployment script builds WebAssembly and the web application, then force-pushes a single deployment commit to `origin/gh-pages` by default.

To test the deployment without pushing:

```sh
npm run deploy:pages -- --no-push
```

## Native CLI Build

```sh
cargo build --release
```

The executable is generated in `target/release/` as `font-diff` (`font-diff.exe` on Windows).

Example usage:

```sh
cargo run --release -- old.ttf new.ttf -o diff.html
```
