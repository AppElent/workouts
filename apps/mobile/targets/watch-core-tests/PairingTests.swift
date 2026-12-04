import XCTest

@testable import FoundryWatchCore

final class PairingTests: XCTestCase {
  private let key = "fw_" + String(repeating: "a1", count: 32)

  private func context(_ overrides: [String: Any] = [:]) -> [String: Any] {
    var context: [String: Any] = [
      "deviceKey": key,
      "siteUrl": "https://example.convex.site",
      "units": "kg",
      "defaultRestSeconds": 120,
      "locale": "nl",
      "sentAt": 1_700_000_000.0,
    ]
    for (name, value) in overrides { context[name] = value }
    return context
  }

  func testReadsTheDesignedContext() {
    XCTAssertEqual(
      PhoneContext.read(context()),
      .paired(
        Pairing(
          deviceKey: key, siteUrl: "https://example.convex.site", units: .kg, defaultRestSeconds: 120,
          locale: "nl")))
  }

  func testUnpairedWinsOverAnyKey() {
    XCTAssertEqual(PhoneContext.read(context(["unpaired": true])), .unpaired)
  }

  func testRefusesAMalformedKey() {
    for bad in ["", "fw_123", "gw_" + String(repeating: "a", count: 64), "fw_" + String(repeating: "A", count: 64)] {
      XCTAssertEqual(PhoneContext.read(context(["deviceKey": bad])), .ignored(reason: "deviceKey"), bad)
    }
  }

  func testRefusesASiteItWouldNotCall() {
    for bad in ["http://example.convex.site", "https://example.convex.site/api", "https://x.site?a=1", "nonsense"] {
      XCTAssertEqual(PhoneContext.read(context(["siteUrl": bad])), .ignored(reason: "siteUrl"), bad)
    }
  }

  func testTrimsTheSiteToItsOrigin() {
    guard case let .paired(pairing) = PhoneContext.read(context(["siteUrl": "https://example.convex.site/"])) else {
      return XCTFail("not paired")
    }
    XCTAssertEqual(pairing.siteUrl, "https://example.convex.site")
  }

  func testDefaultsTheOptionalFields() {
    guard
      case let .paired(pairing) = PhoneContext.read([
        "deviceKey": key, "siteUrl": "https://example.convex.site",
      ])
    else { return XCTFail("not paired") }
    XCTAssertEqual(pairing.units, .kg)
    XCTAssertEqual(pairing.defaultRestSeconds, 90)
    XCTAssertEqual(pairing.locale, "en")
  }

  func testPairingSurvivesTheKeychainEncoding() throws {
    let pairing = Pairing(
      deviceKey: key, siteUrl: "https://example.convex.site", units: .lb, defaultRestSeconds: 60, locale: "en")
    let data = try JSONEncoder().encode(pairing)
    XCTAssertEqual(try JSONDecoder().decode(Pairing.self, from: data), pairing)
  }
}
