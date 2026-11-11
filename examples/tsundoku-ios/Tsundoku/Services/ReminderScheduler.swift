import Foundation
import UserNotifications

/// Schedules the daily "time to read" local notification.
actor ReminderScheduler {
    static let shared = ReminderScheduler()
    private let identifier = "daily-reading-reminder"

    func update(enabled: Bool, hour: Int, minute: Int) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        guard enabled else { return }
        guard (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }

        let content = UNMutableNotificationContent()
        content.title = "そろそろ読書の時間です"
        content.body = "今日も 1 ページから始めましょう。"

        let trigger = UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: hour, minute: minute), repeats: true)
        try? await center.add(UNNotificationRequest(identifier: identifier, content: content, trigger: trigger))
    }
}
