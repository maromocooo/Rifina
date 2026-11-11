# redesign

いま使っているコーディングエージェントで、既存アプリを「機能から」リデザインするためのツールです。

アプリのリポジトリ（iOS・Android・Web）で Claude Code か Codex を開き、`/redesign` を実行します。エージェントがコードを読んで、いまのアプリにある機能と画面をすべて洗い出し、構造の違うリデザイン案を複数つくります。案は localhost のビューアで、クリックできるモックアップをつないだ画面遷移図として、現状のアプリと並べて確認できます。

![リデザイン案の画面遷移図。13 画面のモックアップが遷移の線でつながり、左に案の考え方・引き換えになるもの・指標が並ぶ](docs/flow.ja.png)

[English README](README.md)

## ほかと違うところ

- **見た目ではなく機能から始めます。** 最初の成果物は棚卸しです。ユーザーに何ができるか、それがどこにあるか、どこが使いにくいかを、ソースファイルへの参照つきで書き出します。各案は、その同じ機能を組み替えたものです。
- **機能が黙って消えません。** モックアップ上の要素に印がついてはじめて、その機能は「配置済み」と数えられます。案から外す機能は、理由をつけて「廃止」に書く必要があります。すべての案がすべての機能を説明するまで `redesign check` は通りません。
- **成果物は画面遷移です。** 案はどれも、画面と遷移（プッシュ・シート・全画面・ダイアログ・タブ）の地図で、各機能が起動から何タップ先にあるかも出ます。現状のアプリも同じ地図になるので、前後を比べられます。
- **手元のエージェントとサブスクリプションで動きます。** API キーもホストされたサービスもありません。`redesign` は小さなローカル CLI（Node.js、依存パッケージなし）で、状態を持ち、次にやることをエージェントに伝え、書かれたものを検証します。読むのと設計するのはエージェントです。

## まず結果を見る

エージェントは不要です。同梱のサンプル（架空の SwiftUI 読書記録アプリと 3 つの案）でビューアが開きます。

```sh
git clone https://github.com/maromocooo/redesign
cd redesign
node bin/redesign demo
```

## インストール

Node.js 20 以上が必要です。npm にはまだ公開していないので、GitHub かチェックアウトから入れます。

### Claude Code（プラグイン）

```sh
claude plugin marketplace add maromocooo/redesign
claude plugin install redesign@maromocooo
```

CLI はプラグインに同梱されています。スキルは `/redesign:start`、`/redesign:iterate`、`/redesign:apply` です。

### Claude Code / Codex（CLI とスキル）

```sh
npm install -g github:maromocooo/redesign   # チェックアウトからなら: npm install -g .
redesign install claude                     # Claude Code に /redesign を追加
redesign install codex                      # Codex に $redesign を追加
```

`--project` をつけると、ホームディレクトリではなく、いまのリポジトリ（`.claude/skills/` または `.agents/skills/`）に入ります。

### MCP クライアント

シェルやスキルを使えないエージェント向けに、同じコマンドを MCP ツールとしても使えます。

```sh
claude mcp add redesign -- redesign mcp
codex mcp add redesign -- redesign mcp
```

## 使い方

アプリのリポジトリでエージェントを起動し、やりたいことを伝えます。

```
/redesign 読書を記録するまでのタップ数を減らしたい。データモデルは変えない
```

エージェントは次の 4 段階で進めます。全画面のソースを読み、現状と各案について画面ごとに小さな HTML を 1 つずつ書くので、実行は長めです。

1. **スキャン。** `redesign scan` が、コードから読み取れる画面の候補・遷移・システム機能を一覧にします。
2. **棚卸し。** エージェントがコードを読み、`.redesign/inventory.json` と現状の各画面のワイヤーフレームを書きます。質問は多くて 2 つです。
3. **案づくり。** 既定では 3 案（手堅い案・構造から変える案・大胆な案）。ナビゲーションも画面構成も見た目も案ごとに違います。
4. **レビュー。** `redesign open` でビューアが開き、エージェントが各案を要約します。

ビューアでは、案をプロトタイプのようにクリックしてたどる、機能がどこへ行ったかを見る、現状と各案を 1 つの表で比べる、画面にコメントを残す、案を選ぶ、ができます。そのあとは次のとおりです。

```
/redesign iterate        # コメントを読んで案を直す
/redesign apply b        # 頼んだときだけ: 案 B を実際のコードに実装する
```

プラグインの場合は `/redesign:iterate` と `/redesign:apply b` です。`apply` を頼むまで、`.redesign/` の外は変更されません。

![比較表。画面数、コア機能までの平均タップ数、解決する課題、各機能の置き場所を、現状と 3 案で比べる](docs/compare.png)

![選んだ画面を、遷移図の横でクリックできるプロトタイプとして開いたところ](docs/detail.png)

## 書き出されるもの

すべてリポジトリの `.redesign/` に入ります。ふつうの JSON と HTML なので、読めますし、差分も取れますし、コミットもできます。

```
.redesign/
  scan.json                      スキャン結果（コミット対象外）
  inventory.json                 機能、現状の画面、遷移、見つかった課題、依頼内容
  current/screens/<id>.html      現状の各画面のワイヤーフレーム
  proposals/<id>/proposal.json   案 1 つ分: 考え方、引き換えになるもの、テーマ、ナビゲーション、画面
  proposals/<id>/screens/*.html  その案のモックアップ
  feedback.json                  コメントと、選んだ案
```

モックアップは、テーマを差し替えられる小さなキット（`redesign kit`）で組んだ HTML の断片です。意味を持つ属性は 2 つで、`data-feature="<id>"` が「ここでこの機能を使う」、`data-goto="<画面>"` が「ここからこの画面へ進む」を表します。画面遷移図、クリックできるプロトタイプ、機能の抜け漏れチェック、タップ数は、すべてこの 2 つから導かれます。

## `redesign check` が確かめること

- スキャンが「画面らしい」と判定した候補が、画面・部品・理由つきの除外のどれかとして扱われている。
- すべての UI 機能が、現状のどこかの画面に印づけされている。
- すべての案で、すべての UI 機能がモックアップに印づけされているか、理由つきで `dropped` に書かれている。コア機能の廃止は警告になる。
- 案のすべての画面に、起点の画面からたどり着ける。
- `data-goto` と `data-feature` が実在するものを指している。書き間違いには候補を出す。
- 現状と画面も遷移も同じで、見た目だけ変えた案は警告になる。
- テーマの文字のコントラスト比（WCAG）を測る。

エラーにはファイル名・行番号・直し方がつき、エージェントがそのまま対応できる書き方になっています。

## コマンド

| コマンド | 内容 |
| --- | --- |
| `redesign status` | いまの段階と、次にやること |
| `redesign scan` | コードから読み取った画面の候補・遷移・ヒント |
| `redesign guide [topic]` | エージェント向けの手順書: `start`、`inventory`、`proposal`、`iterate`、`apply`、`format` |
| `redesign kit` | モックアップ用キットのクラスとアイコン名 |
| `redesign scaffold [id]` | 既存のデザインを写して案の下書きをつくる（`--from current` または案の id） |
| `redesign check [inventory\|<id>]` | 検証。エラーがあれば終了コード 1 |
| `redesign open` / `redesign stop` | バックグラウンドのビューアを起動・停止 |
| `redesign feedback` | ビューアに残したコメント。`redesign feedback done <id> --note "…"` で対応済みにする |
| `redesign handoff [id]` | 案の実装指示書（`--out FILE`） |
| `redesign install <claude\|codex>` | エージェント用スキルを入れる（`--project` でこのリポジトリだけ） |
| `redesign mcp` | stdio の MCP サーバーとして動かす |
| `redesign demo` | 同梱サンプルでビューアを開く |

`--root DIR` で対象のプロジェクトを指定できます。`scan`、`status`、`check`、`feedback` は `--json` で機械可読の出力になります。

## スキャンが読み取れるもの

スキャンは正規表現ベースの下調べで、エージェントに渡すチェックリストです。コードを読む代わりにはなりませんし、コードで組み立てた遷移や条件つきの UI は見落とします。

| プラットフォーム | スタック | 拾うもの |
| --- | --- | --- |
| Apple | SwiftUI | View、`TabView` と `Tab`、`NavigationLink`、`navigationDestination`、シート、フルスクリーンカバー、ポップオーバー、`NavigationSplitView`、タイトル、アプリの起点、ウィジェット |
| Apple | UIKit | ビューコントローラ、push / present / show、ストーリーボードのシーンとセグエ、ルートビューコントローラ |
| Android | Jetpack Compose | Composable、Navigation Compose のルート（文字列・型安全）、ナビゲーションバーの項目、ボトムシート、ダイアログ |
| Android | View | Activity、Fragment、ナビゲーショングラフ、マニフェスト |
| クロスプラットフォーム | Flutter | ウィジェット、`Navigator`、名前つきルート、go_router、ボトムシート、ダイアログ |
| クロスプラットフォーム | React Native | Expo Router、React Navigation |
| Web | ファイルベースのルーター | Next.js（app / pages）、Nuxt、SvelteKit、Astro、Remix |
| Web | ルート定義 | React Router、Vue Router、Angular Router |
| Web | 静的サイト | HTML ページとリンク |

リデザインで落としがちなものも報告します。宣言された権限やケイパビリティ、通知やウィジェットのターゲット、ディープリンク、目立つフレームワークやパッケージです。

## 安全性

- ビューアは `127.0.0.1` で待ち受け、そのオリジン宛てのリクエストにだけ応答し、書き込みは自分のページからのものだけ受けつけます。
- モックアップは、スクリプトもネットワークアクセスも許可しない Content Security Policy つきで配信されます。エージェントが書いた HTML が、ブラウザでコードを実行したり外部から何かを読み込んだりすることはありません。
- どこにも何も送りません。このツールはネットワークリクエストをしません。
- ソースコードを変えるのは `apply` の段階だけで、頼んだときに限ります。

## 現状と制限

バージョン 0.1 です。

- スキャンは、上の各スタックの小さなフィクスチャでテストしています。大きな実プロジェクトでは試していません。抜けはあるはずなので、`redesign scan` の出力は出発点として扱ってください。
- ワークフローは同梱の SwiftUI サンプルで作り込みました。Claude Code のプラグインは `claude plugin validate` を通り、`--plugin-dir` で読み込めることを確認しています。Codex 用のスキルと MCP の設定は Codex のドキュメントに沿っていますが、Codex ではまだ動かしていません。
- モックアップは、実機と同じ寸法の、忠実度の低い HTML です。構造・内容・流れを見るためのもので、ネイティブの部品をピクセル単位で再現するものではありません。
- 出来はエージェントとモデルに左右されます。チェックが保証するのは抜け漏れのなさと整合性で、センスではありません。
- Linux の Node.js 20 と 22 でテストしています。macOS でも同じように動くはずですが、Windows は未確認です。
- `examples/tsundoku-ios` は、スキャンとデモのために切り詰めたサンプルです。ビルドできる Xcode プロジェクトではありません。

## 開発

```sh
npm install        # 開発用ツールだけ。実行時の依存パッケージはありません
npm test           # node:test、約 100 件
npm run typecheck  # src/ に tsc --checkJs
npm run build:icons
```

| パス | 内容 |
| --- | --- |
| `src/scan/` | スタックごとの検出 |
| `src/core/` | プロジェクトのモデル、検証、指標、モックアップの組み立て |
| `src/server/` | localhost のビューア用サーバー |
| `src/mcp/` | MCP サーバー |
| `viewer/` | ビューア（素の ES モジュール。ビルドなし） |
| `kit/` | モックアップ用のスタイルシートとアイコン |
| `playbook/` | `redesign guide` が出す手順書 |
| `skills/`、`agent/skill/` | Claude Code プラグインのスキルと、インストール用のスキル |

## ライセンス

Apache-2.0。アイコンは Lucide（ISC）、ビューアの書体は Barlow（OFL 1.1）です。詳しくは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を見てください。
