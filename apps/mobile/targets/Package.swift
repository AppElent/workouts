// swift-tools-version:5.10
// The watch app's Foundation-only core (`watch/Core/`), as a package so its
// unit tests run on the Mac with `pnpm --filter @foundry/mobile watch:test`
// (APP-1178). The watch target compiles the same files through
// `@bacons/apple-targets`; this package is only for tests and is not part of
// any build.
import PackageDescription

let package = Package(
  name: "FoundryWatchCore",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "FoundryWatchCore", path: "watch/Core"),
    .testTarget(
      name: "FoundryWatchCoreTests", dependencies: ["FoundryWatchCore"], path: "watch-core-tests"),
  ]
)
