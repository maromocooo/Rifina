import SwiftUI

struct GoalEditorSheet: View {
    @Binding var goal: Int
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Stepper("年間 \(goal) 冊", value: $goal, in: 1...365)
                Text("月に \(goal / 12) 冊ペースです")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .navigationTitle("年間目標")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完了") { dismiss() }
                }
            }
        }
    }
}
