import Foundation

/// System-independent timing and callback identity for a Screen Time quiz.
public struct ShieldWindow: Codable {
    public let id: String
    public let due: Date
    public var pending = false

    public init(id: String, due: Date, pending: Bool = false) {
        self.id = id
        self.due = due
        self.pending = pending
    }

    public var expires: Date { due.addingTimeInterval(3600) }

    public func canStart(callback: String, at time: Date, calendar: Calendar = .current) -> Bool {
        let hour = calendar.component(.hour, from: time)
        return callback == id && !pending && time >= due && time < expires && (7..<20).contains(hour)
    }

    public func canEnd(callback: String, at time: Date) -> Bool {
        callback == id && time >= expires
    }
}
