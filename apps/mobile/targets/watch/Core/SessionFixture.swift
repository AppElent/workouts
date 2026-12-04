import Foundation

/// The spike's stand-in for `GET /watch/v1/session` (APP-1178): a Push A
/// session two sets into the bench press, as in the approved design's
/// "Next set (Now)". Replaced by the watch API in APP-1179 and APP-1181.
public enum SessionFixture {
  public static let json = """
    {
      "name": "Push A",
      "exercises": [
        {
          "name": "Bench press",
          "sets": [
            { "kg": 80, "reps": 8, "done": true },
            { "kg": 80, "reps": 8, "done": true },
            { "kg": 80, "reps": 8, "done": false },
            { "kg": 80, "reps": 8, "done": false }
          ]
        },
        {
          "name": "Overhead press",
          "sets": [
            { "kg": 42.5, "reps": 10, "done": false },
            { "kg": 42.5, "reps": 10, "done": false },
            { "kg": 42.5, "reps": 10, "done": false }
          ]
        }
      ]
    }
    """

  public static func session() throws -> WatchSession {
    try JSONDecoder().decode(WatchSession.self, from: Data(json.utf8))
  }
}
