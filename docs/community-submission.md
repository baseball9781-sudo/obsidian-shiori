# 公式コミュニティ一覧への申請メモ

2026-12-12 時点。Obsidian 公式ドキュメント（obsidianmd/obsidian-developer-docs の
Submit your plugin / Submission requirements for plugins / Plugin guidelines /
Developer policies / Set up and claim / Manifest / FAQ）を取得して確認した内容。

## 手順が変わっている（PR ではない）

以前は obsidianmd/obsidian-releases の `community-plugins.json` に1項目足す PR を出す方式だったが、
いまの公式手順は **community.obsidian.md のフォームから申請**する方式。PR は出さない。

1. https://community.obsidian.md に **Obsidian アカウント**でサインイン（無ければ作る）
2. Profile の **GitHub → Connect** で GitHub アカウント（baseball9781-sudo）をつなぐ
   （公開プロフィールの読み取りだけ。リポジトリの持ち主確認に使われる）
3. サイドバーの **Plugins → New plugin** で次を入れる
   - GitHub repository URL: `https://github.com/baseball9781-sudo/obsidian-shiori`
   - Owner: 自分
4. Developer policies への同意と「サポートを続ける（できなくなったら取り下げるか譲る）」にチェックして **Submit**
5. 自動レビュー（Manifest / Releases / Source code / Build verification）の結果が出る。
   Error があれば直し、**バージョンを上げた新しい GitHub リリース**を出す
   （リリース前に試すなら、管理ページの **Review branch** でブランチやコミットを指定して走らせられる）

どれも本人のアカウントでの操作（サインイン・連携・同意・送信）なので、Claude は代行しない。

## 申請時に読まれるもの

旧方式の `community-plugins.json` の項目に当たる内容は、いまは main の `manifest.json` から読まれる。

| 項目 | 値 |
|---|---|
| id | `shiori` |
| name | `Shiori` |
| author | `kudoumasaya` |
| description | Track which notes are unread, in progress, or read by placing a bookmark in the Markdown body. Made for vaults where notes are generated or appended by AI pipelines. |
| repo | `baseball9781-sudo/obsidian-shiori` |

- 一覧は **既定ブランチ（main）の先頭の manifest.json** を読む。
- インストール時は、manifest の `version` と同じタグの GitHub リリースから
  `main.js` / `manifest.json` / `styles.css` を取る。

## 申請前にやること

1. iPad・携帯での動作確認を済ませる（LAB の次の一手 ①②）
2. このメモと同じコミットの修正（下の「直した」）を **push** する
3. **0.2.1 をリリース**する（manifest.json の version と versions.json に `"0.2.1": "1.5.0"` を足し、
   タグ `0.2.1`（v を付けない）で main.js・manifest.json・styles.css を添付）。
   いまの 0.2.0 リリースに入っている manifest.json は説明文が古い（絵文字入り）ので、
   申請は 0.2.1 を出してからにする
4. 上のフォームから申請

## 点検結果（2026-12-12）

満たしている:

- README.md / LICENSE（MIT。GitHub 側も MIT と認識）/ manifest.json が直下にある
- id `shiori`: 小文字のみ、`obsidian` を含まない、`plugin` で終わらない。既存一覧に同じ id は無い
- name `Shiori`: 英字のみ、「Obsidian」「Plugin」を含まない
- version は x.y.z、タグと一致。リリース 0.1.0 / 0.1.1 / 0.2.0 に3ファイルとも添付済み
- versions.json あり、minAppVersion 1.5.0
- `isDesktopOnly: false` で、Node.js / Electron の API を使っていない。正規表現の後読みも無い
- fundingUrl 無し（寄付を受けないので無しでよい）
- innerHTML / outerHTML / insertAdjacentHTML を使っていない
- 既定のホットキー無し（0.1.1 で対応済み）
- コマンド id にプラグイン id を入れていない。サンプルコードの残り無し
- 書き込みは Vault.process / processFrontMatter、ユーザー指定のパスは normalizePath を通している
- グローバルの `app` を使わず、console は error だけ。監視（MutationObserver）とイベントは unload で外れる
- 通信・テレメトリ・広告・Vault の外へのアクセス無し（README に開示が要るものは無い）
- package.json に `build` スクリプトあり（自動レビューはこれでビルドする）

直した（このコミット）:

- manifest.json の description から絵文字と記号（○◐●🔖）を外した
  （要件: 絵文字・特殊文字を避ける、250字以内、ピリオドで終える）
- 設定画面の見出しを `<h3>` から `Setting.setHeading()` に変えた
- console.error の接頭辞に残っていた旧名 `[reading-tracker]` を `[shiori]` にそろえた
- README の「`Cmd/Ctrl+Shift+B` を押す」を、ホットキーは各自で割り当てる書き方に直した

気になる点（申請を止めるものではない。レビューで指摘されたら対応）:

- 既存一覧に「Shiori Bookshelf」（id `shiori-bookshelf`、漫画・電子書籍の本棚）がある。
  id も name も別なので要件上は通るが、検索で並ぶ。名前を変えるなら申請前（id は公開後に変えられない）
- コマンド名と設定画面が日本語。要件ではないが、英語の利用者には読めない
- CSS のクラス名に旧名 `reading-tracker-` が残っている（動作には関係なし）
- 公式の ESLint プラグイン（obsidianmd/eslint-plugin）は未実行。依存を足さない決まり（AGENTS.md）のため。
  同じ検査は申請後の自動レビューか Review branch で走る
