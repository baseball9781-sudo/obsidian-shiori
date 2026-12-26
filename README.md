# Shiori 🔖

Track the reading state of your notes — **unread ○ / reading ◐ / read ●** — with a single bookmark (栞, *shiori*) in the Markdown body.

Built for vaults where notes are generated or appended by AI pipelines: you can tell **before opening a note** whether you have read it, and when an AI appends to a note you already finished, it automatically flips back to "reading".

## How it works

The single source of truth is a `🔖` (or `%%🔖%%`) in the note body:

- no `🔖` → **○ unread**
- content after `🔖` → **◐ reading**
- nothing after `🔖` → **● read**

Everything else is derived from that. Delete the plugin's cache and nothing is lost — the state lives in your Markdown.

## Features

- **File Explorer badges**: ○ / ◐ / ● in front of tracked notes (filenames are never modified)
- **Place bookmark anywhere**: right-click "ここに栞" in Reading View or the editor, or run the command (assign your own hotkey, e.g. `Cmd/Ctrl+Shift+B`) to drop the bookmark after the last visible paragraph
- **"Read up to here" divider** in Reading View at the bookmark position
- **State chip** at the top of each tracked note — click ◐ to jump to your bookmark
- **`reading` code block**: embed a live list of unread / in-progress notes anywhere

  ~~~
  ```reading
  state: unread,reading
  group: true
  sort: mtime desc
  ```
  ~~~

- **Memo in place**: "ここにメモ" (command or right-click) opens a small input box and inserts your memo right there as a line starting with `✏️` — no need to reopen the note in edit mode. Lines starting with `✏️`, `📝` or `✍️` (configurable) — typed by the command or by hand — are styled as your own notes in Reading View and are **ignored by the read state**: a finished note stays ● even with memos after the bookmark. Works on mobile
- **Memo transfer** (optional, off by default): each memo is also added to the top of a note of your choice (newest first) (e.g. `読書メモ.md`) as one list item with the date, a link back to the source note, and a quote of the preceding line — a running list of "memos I wrote while reading"

  ~~~
  - 2026-12-04 [[Source note]] ✏️ Thiel argued the opposite
    > the sentence right before the memo
  ~~~

- **Quote here**: select text in a note (Reading View or editor), run "ここを引用", add an optional one-line comment, and the passage is copied to the top of the memo-transfer note with the date and a link to the source note. The source note itself is never changed. Uses note-level links only (no block references), so links survive when notes are moved or merged. Requires memo transfer to be turned on

  ~~~
  - 2026-12-15 [[Source note]] ✏️ my comment
    > the passage you selected
  ~~~

- **Tidy-up marks**: commands that write a one-line mark at the end of a note — `🧹`, `🧹 たたむ`, or `🧹 [[other note]]` (with a note picker) — for an external process (e.g. an AI job) to pick up later. The plugin only writes the mark; it never merges or folds anything itself. All mark strings are configurable
- **Scoping**: include/exclude folders in settings, override per note with `reading-track: true|false` frontmatter
- **Bulk operations**: mark a whole folder read/unread (with a confirmation dialog)
- **AI-friendly**: appends after the bookmark automatically turn ● into ◐; the plugin never writes to your notes except when you explicitly use its commands

## Commands

| Command | Action |
|---|---|
| ここに栞 (Place bookmark here) | Editor: after cursor line. Reading View: after last visible paragraph. Recommended hotkey: `Cmd/Ctrl+Shift+B` (assign in Settings → Hotkeys) |
| 栞へ移動 (Jump to bookmark) | Scroll to the bookmark |
| 読了にする (Mark as read) | Move bookmark to end of file |
| 未読に戻す (Mark as unread) | Remove bookmarks |
| 対象外にする (Exclude) | Add `reading-track: false` to frontmatter |
| ここにメモ (Memo here) | Input box → inserts `✏️` memo line(s). Editor: after cursor line. Reading View: after last visible paragraph. Also in the right-click menu |
| ここを引用 (Quote here) | Select text → optional comment → copy the passage to the top of the memo-transfer note. Also in the right-click menu while text is selected (editor and Reading View). On mobile, if the long-press menu doesn't show it, use the command palette or add the command to the mobile toolbar |
| 整理に出す (Mark for tidy-up) | Write a `🧹` line at the end of the note (before the bookmark if the note is read) |
| たたむ印を付ける (Mark to fold) | Write a `🧹 たたむ` line |
| 統合先を選んで整理に出す (Mark to merge into…) | Pick a note, then write a `🧹 [[that note]]` line |

## Install

If you used the earlier test build named **Reading Tracker**, turn it off first — running both registers the `reading` code block twice.


In Obsidian, open **Settings → Community plugins → Browse**, search for **Shiori**, then install and enable it.

Other ways:

- **BRAT**: add `baseball9781-sudo/obsidian-shiori` in the BRAT plugin
- **Manual**: copy `manifest.json`, `main.js`, `styles.css` into `<vault>/.obsidian/plugins/shiori/`

Works on desktop and mobile.

---

## 日本語

AIパイプラインが生成・追記するノートを、開かずに ○未読 / ◐途中 / ●既読 で見分けるためのプラグインです。状態の正は本文中の 🔖 だけ。途中でやめたらそこに栞、最後まで読んだら末尾に栞 — 普段やることはそれだけです。AIが既読ノートの末尾に追記すると自動で◐に戻ります。

読みながら「ここにメモ」で、行頭 ✏️ の自分のメモをその場に差し込めます（既読判定には数えません）。設定でオンにすれば、同じメモを別のノートへ日付・リンク・引用つきで転記します。「ここを引用」は、選んだ文にひとこと添えて同じ転記先へ写します（元のノートは変えません）。「整理に出す」などのコマンドは、外部の処理が拾うための印を1行書くだけです。

詳しい仕様は [SPEC.md](SPEC.md)（日本語）を参照。

## License

MIT
