# Repository layout

Build and packaging entry points are in [package.json](../package.json). The [packaging regression](../desktop/update-packaging.verify.ts) verifies configuration paths.

## Source directories

| Directory | Purpose |
|---|---|
| `src/` | Browser/editor UI, agent, media, persistence (renderer) |
| `server/` | Dev/production server plugins, storage, external-agent bridges |
| `desktop/` | Electron main process, native workers, packaging |
| `shared/` | Contracts shared across renderer, server, and desktop |
| `remotion/` | Headless render entry for Remotion-based export |
| `scripts/` | Dev profile launcher, test runners, binary sync, i18n check |
| `skills/` | Agent skills distributed to external MCP agents |
| `public/` | Runtime user media (uploads, on-device models); never shipped in `dist/` |
| `.github/` | CI workflows and issue templates |

## Planned architecture (TS UI + plugin system, C++ backend)

The proposed direction splits the codebase into a TypeScript UI/plugin layer and
a C++ performance backend. The authoritative design document will define the
backend directory layout (e.g. a native/ tree with CMake), the FFI/WASM
contract, and the CI native-build stages. Until that document lands, this
reorganization stays design-agnostic: no source directories moved, no native
tree created. When the backend lands, keep this index in sync and add the
native toolchain steps to `.github/workflows`.