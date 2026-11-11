import SwiftUI

struct NotificationSettingsView: View {
    @AppStorage("reminderEnabled") private var reminderEnabled = false
    @AppStorage("reminderHour") private var reminderHour = 21
    @AppStorage("reminderMinute") private var reminderMinute = 30
    @AppStorage("streakWarning") private var streakWarning = true

    private var reminderTime: Binding<Date> {
        Binding(
            get: { Calendar.current.date(from: DateComponents(hour: reminderHour, minute: reminderMinute)) ?? .now },
            set: { newValue in
                let parts = Calendar.current.dateComponents([.hour, .minute], from: newValue)
                reminderHour = parts.hour ?? 21
                reminderMinute = parts.minute ?? 30
            }
        )
    }

    var body: some View {
        Form {
            Toggle("毎日リマインドする", isOn: $reminderEnabled)
            if reminderEnabled {
                DatePicker("時刻", selection: reminderTime, displayedComponents: .hourAndMinute)
                Toggle("連続記録が途切れそうなとき", isOn: $streakWarning)
            }
        }
        .navigationTitle("読書リマインダー")
        .onChange(of: reminderEnabled) { _, enabled in
            Task { await ReminderScheduler.shared.update(enabled: enabled, hour: reminderHour, minute: reminderMinute) }
        }
    }
}
