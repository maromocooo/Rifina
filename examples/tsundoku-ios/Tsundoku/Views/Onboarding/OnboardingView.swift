import SwiftUI

struct OnboardingView: View {
    var onFinish: () -> Void
    @State private var page = 0

    var body: some View {
        VStack {
            TabView(selection: $page) {
                OnboardingPage(symbol: "books.vertical", title: "積読を見える化", message: "買った本をぜんぶ登録して、読む順番を決めましょう。")
                    .tag(0)
                OnboardingPage(symbol: "timer", title: "読んだ分だけ記録", message: "タイマーやログで、読書の積み重ねが残ります。")
                    .tag(1)
                OnboardingPage(symbol: "chart.bar", title: "続けるほど楽しい", message: "年間目標と連続日数で、読書を習慣に。")
                    .tag(2)
            }
            .tabViewStyle(.page)

            Button(page < 2 ? "次へ" : "はじめる") {
                if page < 2 { page += 1 } else { onFinish() }
            }
            .buttonStyle(.borderedProminent)
            .padding(.bottom, 32)
        }
    }
}

private struct OnboardingPage: View {
    let symbol: String
    let title: String
    let message: String

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: symbol).font(.system(size: 64))
            Text(title).font(.title.bold())
            Text(message).multilineTextAlignment(.center).foregroundStyle(.secondary)
        }
        .padding(32)
    }
}
