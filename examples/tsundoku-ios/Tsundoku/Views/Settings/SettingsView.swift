import SwiftUI
import SwiftData

struct SettingsView: View {
    @Query private var books: [Book]
    @AppStorage("appearance") private var appearance = "system"
    @AppStorage("iCloudSync") private var iCloudSync = true
    @State private var exportURL: URL?

    var body: some View {
        Form {
            Section("通知") {
                NavigationLink {
                    NotificationSettingsView()
                } label: {
                    Label("読書リマインダー", systemImage: "bell")
                }
            }

            Section("表示") {
                Picker("外観", selection: $appearance) {
                    Text("システムに合わせる").tag("system")
                    Text("ライト").tag("light")
                    Text("ダーク").tag("dark")
                }
            }

            Section("データ") {
                Toggle("iCloud で同期", isOn: $iCloudSync)
                Button("CSV でエクスポート", systemImage: "square.and.arrow.up") {
                    exportURL = ExportService.writeCSV(books)
                }
                if let exportURL {
                    ShareLink("書き出したファイルを共有", item: exportURL)
                }
            }

            Section {
                LabeledContent("バージョン", value: "1.4.0")
            }
        }
        .navigationTitle("設定")
    }
}
