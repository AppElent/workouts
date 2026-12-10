import Foundation

/// One change made on the watch, as `POST /watch/v1/changes` takes it: its
/// own idempotency `key`, a `kind`, and that kind's fields
/// (`docs/contracts/watch-api.md`). Ported from Gather Watch (APP-646).
public struct Change: Codable, Equatable, Sendable {
  /// A fresh UUID per change: the server counts a key once, so a resend after
  /// a lost answer changes nothing. For `set.log` it is the set's
  /// `operationId` (`strengthLogReceipts`).
  public let key: String
  public let kind: String
  public let fields: [String: JSONValue]

  public init(key: String = UUID().uuidString.lowercased(), kind: String, fields: [String: JSONValue]) {
    self.key = key
    self.kind = kind
    self.fields = fields
  }

  private struct Key: CodingKey {
    let stringValue: String
    init(stringValue: String) { self.stringValue = stringValue }
    var intValue: Int? { nil }
    init?(intValue: Int) { nil }
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    key = try container.decode(String.self, forKey: Key(stringValue: "key"))
    kind = try container.decode(String.self, forKey: Key(stringValue: "kind"))
    var fields: [String: JSONValue] = [:]
    for each in container.allKeys where each.stringValue != "key" && each.stringValue != "kind" {
      fields[each.stringValue] = try container.decode(JSONValue.self, forKey: each)
    }
    self.fields = fields
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(key, forKey: Key(stringValue: "key"))
    try container.encode(kind, forKey: Key(stringValue: "kind"))
    for (name, value) in fields where name != "key" && name != "kind" {
      try container.encode(value, forKey: Key(stringValue: name))
    }
  }
}

/// The server's answer to one change.
public struct ChangeResult: Codable, Equatable, Sendable {
  public let key: String?
  public let ok: Bool
  /// `watch:…` when refused.
  public let kind: String?
  /// A short reason for a refusal, for the "Set niet opgeslagen" banner.
  public let message: String?
  /// `session.start`: the new session.
  public let sessionId: String?

  public init(key: String?, ok: Bool, kind: String? = nil, message: String? = nil, sessionId: String? = nil) {
    self.key = key
    self.ok = ok
    self.kind = kind
    self.message = message
    self.sessionId = sessionId
  }

  /// Only `watch:failed` is worth sending again; every other refusal is final.
  public var isRetryable: Bool { !ok && kind == "watch:failed" }
}
