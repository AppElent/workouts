import Foundation

/// Sends one request. URLSession on the watch; a fake in tests.
public protocol HTTPTransport: Sendable {
  func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

extension URLSession: HTTPTransport {
  public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response) = try await data(for: request)
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    return (data, http)
  }
}

/// Why a call to `/watch/v1/*` did not answer.
public enum WatchAPIError: Error, Equatable, Sendable {
  /// 401 or 403: the key is revoked. Final: wipe key, copy and outbox.
  case keyRevoked
  /// 429: try again after this many seconds.
  case rateLimited(retryAfter: TimeInterval)
  /// No answer at all: no network, a timeout, the host unreachable.
  case offline
  /// Any other status, or an answer this build cannot read.
  case failed(status: Int)
}

/// The watch's HTTP client for `/watch/v1/*` (`docs/contracts/watch-api.md`).
/// Ported from Gather Watch (APP-646).
public struct WatchClient: Sendable {
  public let pairing: Pairing
  let transport: HTTPTransport
  let now: @Sendable () -> Date

  public init(pairing: Pairing, transport: HTTPTransport, now: @escaping @Sendable () -> Date = { Date() }) {
    self.pairing = pairing
    self.transport = transport
    self.now = now
  }

  public func session() async throws -> (data: Data, session: WatchSession?) {
    let data = try await get("session")
    return (data, try decode(SessionAnswer.self, from: data).session)
  }

  public func routines() async throws -> (data: Data, routines: RoutineList) {
    let data = try await get("routines")
    return (data, try decode(RoutineList.self, from: data))
  }

  public func home() async throws -> (data: Data, home: WatchHome) {
    let data = try await get("home")
    return (data, try decode(WatchHome.self, from: data))
  }

  /// `POST /watch/v1/changes`, the results in the order sent.
  public func send(_ changes: [Change]) async throws -> [ChangeResult] {
    var request = request("changes", method: "POST", query: [])
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONEncoder().encode(["changes": changes])
    return try decode(ChangeResults.self, from: await call(request)).results
  }

  /// `GET /watch/v1/<path>` with the watch's local day, so "today" and
  /// "this week" are the person's.
  func get(_ path: String) async throws -> Data {
    try await call(request(path, method: "GET", query: Self.dayQuery(now(), TimeZone.current)))
  }

  static func dayQuery(_ date: Date, _ zone: TimeZone) -> [URLQueryItem] {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = zone
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    let day = String(format: "%04d-%02d-%02d", parts.year ?? 1970, parts.month ?? 1, parts.day ?? 1)
    return [
      URLQueryItem(name: "date", value: day),
      URLQueryItem(name: "utcOffsetMinutes", value: String(zone.secondsFromGMT(for: date) / 60)),
    ]
  }

  private func request(_ path: String, method: String, query: [URLQueryItem]) -> URLRequest {
    var components = URLComponents(string: "\(pairing.siteUrl)/watch/v1/\(path)")!
    if !query.isEmpty { components.queryItems = query }
    var request = URLRequest(url: components.url!)
    request.httpMethod = method
    request.timeoutInterval = 20
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.setValue("Bearer \(pairing.deviceKey)", forHTTPHeaderField: "Authorization")
    return request
  }

  private func call(_ request: URLRequest) async throws -> Data {
    let data: Data
    let response: HTTPURLResponse
    do {
      (data, response) = try await transport.send(request)
    } catch is CancellationError {
      throw CancellationError()
    } catch let error as URLError where error.code == .cancelled {
      throw CancellationError()
    } catch {
      throw WatchAPIError.offline
    }
    switch response.statusCode {
    case 200: return data
    case 401, 403: throw WatchAPIError.keyRevoked
    case 429:
      let seconds = response.value(forHTTPHeaderField: "Retry-After").flatMap(TimeInterval.init) ?? 60
      throw WatchAPIError.rateLimited(retryAfter: max(1, seconds))
    default: throw WatchAPIError.failed(status: response.statusCode)
    }
  }

  func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
    do {
      return try JSONDecoder().decode(type, from: data)
    } catch {
      throw WatchAPIError.failed(status: 200)
    }
  }
}

struct SessionAnswer: Decodable {
  let session: WatchSession?
}

private struct ChangeResults: Decodable {
  let results: [ChangeResult]
}
