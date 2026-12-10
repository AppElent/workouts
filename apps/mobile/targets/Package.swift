// swift-tools-version:5.10
// The watch app's Foundation-only core (`watch-core/`), as a package so its
// unit tests run on the Mac with `pnpm --filter @foundry/mobile watch:test`
// (APP-1178). The watch app and its widgets compile the same files through
// `plugins/with-watch-core.js`; this package is only for tests and is not part of
// any build.
import PackageDescription

let package = Package(
  name: "FoundryWatchCore",
  platforms: [.macOS(.v14)],
  targets: [
    .target(name: "FoundryWatchCore", path: "watch-core"),
    .testTarget(
      name: "FoundryWatchCoreTests", dependencies: ["FoundryWatchCore"], path: "watch-core-tests"),
  ]
)
