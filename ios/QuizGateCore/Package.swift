// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "QuizGateCore",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [.library(name: "QuizGateCore", targets: ["QuizGateCore"])],
    targets: [
        .target(name: "QuizGateCore"),
        .testTarget(name: "QuizGateCoreTests", dependencies: ["QuizGateCore"]),
    ]
)
