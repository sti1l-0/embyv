// swift-tools-version:5.3
import PackageDescription

let package = Package(
  name: "tauri-plugin-mobile-media",
  platforms: [
    .iOS(.v14),
  ],
  products: [
    .library(
      name: "tauri-plugin-mobile-media",
      type: .static,
      targets: ["tauri-plugin-mobile-media"]
    ),
  ],
  dependencies: [
    .package(name: "Tauri", path: "../.tauri/tauri-api")
  ],
  targets: [
    .target(
      name: "tauri-plugin-mobile-media",
      dependencies: [
        .byName(name: "Tauri")
      ],
      path: "Sources"
    )
  ]
)
