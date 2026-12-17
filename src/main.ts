/**
 * Reading Tracker — フェーズ1（スパイク版）
 *
 * SPEC.md §12「実装上の注意」に従い、技術的山場である
 * Reading Viewの右クリック「ここに栞」（表示段落→ソース行の逆引き =
 * MarkdownPostProcessorContext.getSectionInfo()）を最初に単体で動かす。
 *
 * このフェーズに含まれるもの:
 *   - Reading View右クリック「ここに栞」
 *   - 編集画面右クリック「ここに栞」（editor-menu）
 *   - コマンド: ここに栞 / 読了にする / 未読に戻す / 対象外にする
 *   - 設定: 栞表記（🔖 / %%🔖%%）
 *
 * 残り（対象判定・File Explorer装飾・状態UI・ここまで読んだライン・
 * readingクエリ・一括既読化・キャッシュ）は発注書_codex.md を参照。
 */
import {
	App,
	MarkdownPostProcessorContext,
	MarkdownView,
	Menu,
	Notice,
	Plugin,
	PluginSettingTab,
	Setting,
	TFile,
} from "obsidian";
import {
	DEFAULT_MEMO_MARK,
	effectiveBookmark,
	isMemoLine,
	primaryMemoMark,
	type ReadingState,
} from "./core/parse";
import { seiriLine, type SeiriKind } from "./core/memo";
import {
	addSeiriMark,
	excludeFromTracking,
	insertMemo,
	quoteToTransfer,
	markAsRead,
	markAsUnread,
	placeBookmarkAfter,
} from "./commands";
import { MemoModal, NotePicker } from "./memoUi";
import { TargetStore } from "./targets";
import { installExplorer } from "./explorer";
import { installStateBar } from "./stateBar";
import { installReadingQuery } from "./query";
import { beginBulk } from "./bulk";

export interface ReadingTrackerSettings {
	/** 栞表記（SPEC §1） */
	token: "🔖" | "%%🔖%%";
	/** Include folders（Codexフェーズで使用） */
	includeFolders: string[];
	/** Exclude folders / files（Codexフェーズで使用） */
	excludePaths: string[];
	/** メモの印（SPEC §13。既読判定でも使う） */
	memoMark: string;
	/** メモを転記するか（SPEC §13） */
	memoTransferEnabled: boolean;
	/** 転記先のノート（Vaultルートからのパス） */
	memoTransferPath: string;
	/** 整理の印（SPEC §14） */
	seiriMark: string;
	/** たたむ語（SPEC §14） */
	seiriFoldWord: string;
}

const DEFAULT_SETTINGS: ReadingTrackerSettings = {
	token: "🔖",
	includeFolders: [],
	excludePaths: [],
	memoMark: DEFAULT_MEMO_MARK,
	memoTransferEnabled: false,
	memoTransferPath: "読書メモ.md",
	seiriMark: "🧹",
	seiriFoldWord: "たたむ",
};

export const STATE_LABEL: Record<ReadingState, string> = {
	unread: "○ 未読",
	reading: "◐ 途中",
	read: "● 既読",
};

export default class ReadingTrackerPlugin extends Plugin {
	settings: ReadingTrackerSettings = DEFAULT_SETTINGS;
	targets!: TargetStore;
	/** Reading Viewのホットキー用: レンダリング済みセクションの逆引き台帳 */
	private sections: {
		el: HTMLElement;
		ctx: MarkdownPostProcessorContext;
	}[] = [];

	/**
	 * Reading View で最後に選ばれた文（SPEC §16）。コマンドパレット等に
	 * フォーカスが移ると選択が消えるので、ここに控えておく。
	 */
	private lastPreviewSelection: { path: string; text: string } | null = null;

	async onload() {
		await this.loadSettings();
		this.targets = new TargetStore(this.app, () => this.settings);
		this.targets.start((event) => this.registerEvent(event));
		this.addSettingTab(new ReadingTrackerSettingTab(this.app, this));
		installExplorer(this, this.app, this.targets);
		installStateBar(this, this.app, this.targets, (view) => this.jumpToBookmark(view));
		// 旧名 Reading Tracker（id: reading-tracker）が有効だと、同じ "reading"
		// コードブロックの二重登録で読み込みが落ちる。落とさずに知らせる。
		const legacyOn = (this.app as unknown as {
			plugins?: { enabledPlugins?: Set<string> };
		}).plugins?.enabledPlugins?.has("reading-tracker");
		if (legacyOn) {
			new Notice(
				"Shiori: 旧版の Reading Tracker が有効です。設定 → コミュニティプラグイン で Reading Tracker をオフにしてください（同じ機能が二重に動きます）。",
				15000,
			);
		}
		try {
			installReadingQuery(this, this.app, this.targets);
		} catch (e) {
			// readingコードブロックが使えなくても、栞・メモ・コマンドは動かす
			console.error("[shiori] reading query registration failed", e);
		}

		// --- 山場: Reading Viewの右クリック「ここに栞」 -------------------
		// 各レンダリング済みセクションにcontextmenuを付け、クリック時に
		// getSectionInfo()でソース行範囲へ逆引きする。
		// 注意: getSectionInfo()は再レンダリング後にnullを返すことがある。
		// その場合は静かに何もしない（コア機能へ例外を伝播させない）。
		this.registerMarkdownPostProcessor(async (el, ctx) => {
			// Reading Viewの有効栞を、表記モードにかかわらず区切り線で示す。
			try {
				const file = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
				if (file instanceof TFile && await this.targets.state(file) === "reading") {
					const info = ctx.getSectionInfo(el);
					const bookmark = effectiveBookmark(await this.app.vault.cachedRead(file));
					if (info && bookmark && bookmark.line >= info.lineStart && bookmark.line <= info.lineEnd && !el.querySelector(".reading-tracker-divider")) {
						const divider = createDiv({ cls: "reading-tracker-divider", text: "ここまで読んだ" });
						const visibleToken = Array.from(el.querySelectorAll<HTMLElement>("p, li, div")).find((node) => node.textContent?.trim() === "🔖");
						if (visibleToken) visibleToken.replaceWith(divider);
						else el.append(divider);
					}
				}
			} catch (e) {
				console.error("[shiori] divider failed", e);
			}
			// 行頭がメモの印の段落を「自分のメモ」の見た目にする（表示のみ。SPEC §13）
			try {
				const mark = this.memoMark();
				const paragraphs = el.matches("p") ? [el] : Array.from(el.querySelectorAll<HTMLElement>("p"));
				for (const p of paragraphs) {
					if (isMemoLine(p.textContent ?? "", mark)) p.classList.add("shiori-memo");
				}
			} catch (e) {
				console.error("[shiori] memo decoration failed", e);
			}
			// ホットキー「ここに栞」の位置特定用に登録（切断済みは随時掃除）
			this.sections.push({ el, ctx });
			if (this.sections.length > 2000) {
				this.sections = this.sections.filter((s) => s.el.isConnected);
			}

			el.addEventListener("contextmenu", (evt: MouseEvent) => {
				try {
					const file0 = this.app.vault.getAbstractFileByPath(ctx.sourcePath);
					// 文を選んでいるときは「ここを引用」とコピー
					const sel = window.getSelection();
					if (sel && !sel.isCollapsed) {
						const text = sel.toString();
						if (!(file0 instanceof TFile) || text.trim() === "") return;
						const menu = new Menu();
						menu.addItem((item) =>
							item
								.setTitle("ここを引用")
								.setIcon("quote")
								.onClick(() => this.openQuote(file0, text)),
						);
						menu.addItem((item) =>
							item
								.setTitle("コピー")
								.setIcon("copy")
								.onClick(() => void navigator.clipboard.writeText(text)),
						);
						menu.showAtMouseEvent(evt);
						return;
					}

					const info = ctx.getSectionInfo(el);
					if (!info) return;

					const file = file0;
					if (!(file instanceof TFile)) return;

					// 「その場」= クリックした行。逆引きできなければ段落末尾
					const line =
						resolveClickedLine(evt, info) ?? info.lineEnd;

					const menu = new Menu();
					menu.addItem((item) =>
						item
							.setTitle("ここに栞")
							.setIcon("bookmark")
							.onClick(() => this.placeAt(file, line)),
					);
					menu.addItem((item) =>
						item
							.setTitle("ここにメモ")
							.setIcon("pencil")
							.onClick(() => this.openMemo(file, line)),
					);
					menu.showAtMouseEvent(evt);
				} catch (e) {
					// DOM拡張内の例外はコア機能へ伝播させない（SPEC §12）
					console.error("[shiori] contextmenu failed", e);
				}
			});
		});

		// --- Reading View の選択を控える（「ここを引用」用） ------------
		this.registerDomEvent(document, "selectionchange", () => {
			try {
				const sel = window.getSelection();
				const node = sel?.anchorNode ?? null;
				const el = node instanceof Element ? node : node?.parentElement;
				const preview = el?.closest(".markdown-preview-view");
				if (!preview) return; // 入力欄などへ移っただけなら控えを残す
				const text = sel && !sel.isCollapsed ? sel.toString() : "";
				const view = this.app.workspace
					.getLeavesOfType("markdown")
					.map((l) => l.view)
					.find((v) => v instanceof MarkdownView && v.containerEl.contains(preview));
				this.lastPreviewSelection =
					text.trim() !== "" && view instanceof MarkdownView && view.file
						? { path: view.file.path, text }
						: null;
			} catch (e) {
				console.error("[shiori] selection tracking failed", e);
			}
		});

		// --- 編集画面の右クリック --------------------------------------
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor, view) => {
				const file = view.file;
				if (!file) return;
				if (editor.somethingSelected()) {
					const text = editor.getSelection();
					menu.addItem((item) =>
						item
							.setTitle("ここを引用")
							.setIcon("quote")
							.onClick(() => this.openQuote(file, text)),
					);
				}
				menu.addItem((item) =>
					item
						.setTitle("ここに栞")
						.setIcon("bookmark")
						.onClick(() =>
							this.placeAt(file, editor.getCursor().line),
						),
				);
				menu.addItem((item) =>
					item
						.setTitle("ここにメモ")
						.setIcon("pencil")
						.onClick(() =>
							this.openMemo(file, editor.getCursor().line),
						),
				);
			}),
		);

		// --- コマンド ---------------------------------------------------
		this.addCommand({
			id: "place-bookmark-here",
			name: "ここに栞",
			// デフォルトホットキーは公式ガイドラインにより設定しない
			// （ユーザ各自が 設定→ホットキー で割り当てる。推奨: Cmd/Ctrl+Shift+B）
			checkCallback: (checking) => {
				const view =
					this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file) return false;
				if (!checking) {
					const line = this.currentLine(view);
					if (line === null) {
						new Notice(
							"栞位置を特定できませんでした（少しスクロールして再試行）",
						);
					} else {
						void this.placeAt(view.file, line);
					}
				}
				return true;
			},
		});
		this.addCommand({
			id: "insert-memo-here",
			name: "ここにメモ",
			checkCallback: (checking) => {
				const view =
					this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file) return false;
				if (!checking) {
					const line = this.currentLine(view);
					if (line === null) {
						new Notice(
							"メモの位置を特定できませんでした（少しスクロールして再試行）",
						);
					} else {
						this.openMemo(view.file, line);
					}
				}
				return true;
			},
		});
		this.addCommand({
			id: "quote-here",
			name: "ここを引用",
			checkCallback: (checking) => {
				const view =
					this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file) return false;
				if (!checking) {
					const text = this.selectedText(view);
					if (text === "") new Notice("引用したい文を選んでください");
					else this.openQuote(view.file, text);
				}
				return true;
			},
		});
		const seiriCommand = (id: string, name: string, kind: SeiriKind) =>
			this.addCommand({
				id,
				name,
				checkCallback: (checking) => {
					const file = this.app.workspace.getActiveFile();
					if (!file || file.extension !== "md") return false;
					if (!checking) {
						if (kind === "merge") {
							new NotePicker(this.app, file, (target) =>
								void this.writeSeiri(file, kind, target.basename),
							).open();
						} else {
							void this.writeSeiri(file, kind);
						}
					}
					return true;
				},
			});
		seiriCommand("seiri-mark", "整理に出す", "plain");
		seiriCommand("seiri-fold", "たたむ印を付ける", "fold");
		seiriCommand("seiri-merge", "統合先を選んで整理に出す", "merge");
		this.addCommand({
			id: "jump-to-bookmark",
			name: "栞へ移動",
			checkCallback: (checking) => {
				const view =
					this.app.workspace.getActiveViewOfType(MarkdownView);
				if (!view?.file) return false;
				if (!checking) void this.jumpToBookmark(view);
				return true;
			},
		});
		this.addCommand({
			id: "mark-as-read",
			name: "読了にする",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) {
					void markAsRead(this.app, file, this.settings.token).then(
						() => new Notice(`● 既読: ${file.basename}`),
					);
				}
				return true;
			},
		});
		this.addCommand({
			id: "mark-as-unread",
			name: "未読に戻す",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) {
					void markAsUnread(this.app, file).then(
						() => new Notice(`○ 未読: ${file.basename}`),
					);
				}
				return true;
			},
		});
		this.addCommand({
			id: "exclude-from-tracking",
			name: "対象外にする",
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) {
					void excludeFromTracking(this.app, file).then(
						() => new Notice(`対象外: ${file.basename}`),
					);
				}
				return true;
			},
		});
		this.addCommand({
			id: "bulk-mark-folder-read",
			name: "フォルダを一括既読にする",
			callback: () => beginBulk(this.app, this.targets, this.settings.token, "read"),
		});
		this.addCommand({
			id: "bulk-mark-folder-unread",
			name: "フォルダを一括未読にする",
			callback: () => beginBulk(this.app, this.targets, this.settings.token, "unread"),
		});
	}

	/** 栞を置いて結果をNoticeで知らせる */
	private async placeAt(file: TFile, afterLine: number) {
		try {
			const state = await placeBookmarkAfter(
				this.app,
				file,
				afterLine,
				this.settings.token,
				this.memoMark(),
			);
			const base =
				state === "read"
					? `● 最後まで読んだ → 既読になりました`
					: `◐ ここまで読んだ → 続きは栞から`;
			// 対象外ノートだと栞は入るがUIに何も出ないので、理由を添える
			new Notice(
				this.targets.isTarget(file)
					? base
					: `${base}\n※このノートは追跡対象外です（Include foldersに含まれていません）`,
			);
		} catch (e) {
			console.error("[shiori] placeAt failed", e);
			new Notice("栞を置けませんでした（コンソール参照）");
		}
	}

	/** メモの印の設定値（空白区切りで複数。空に設定されていたら既定） */
	private memoMark(): string {
		return this.settings.memoMark.trim() || DEFAULT_MEMO_MARK;
	}

	/**
	 * 「ここ」の行: 編集画面・ライブプレビューはカーソル行、
	 * Reading View は画面に見えている最後のセクションの末尾行。
	 */
	private currentLine(view: MarkdownView): number | null {
		return view.getMode() === "source"
			? view.editor.getCursor().line
			: this.visibleBottomLine(view);
	}

	/** 「ここにメモ」: 入力欄を出し、確定したら差し込む（＋設定されていれば転記） */
	private openMemo(file: TFile, afterLine: number) {
		new MemoModal(this.app, async (text) => {
			try {
				const result = await insertMemo(this.app, file, afterLine, text, {
					mark: this.memoMark(),
					transferPath: this.settings.memoTransferEnabled
						? this.settings.memoTransferPath
						: null,
				});
				if (!result.inserted) return;
				const tail =
					result.transfer === "done"
						? `\n${this.settings.memoTransferPath} にも写しました`
						: result.transfer === "duplicate"
							? "\n同じメモが転記先にあるため、転記は省きました"
							: result.transfer === "failed"
								? "\n※転記先への書き込みに失敗しました（コンソール参照）"
								: "";
				new Notice(`${primaryMemoMark(this.memoMark())} メモを差し込みました${tail}`);
			} catch (e) {
				console.error("[shiori] insertMemo failed", e);
				new Notice("メモを差し込めませんでした（コンソール参照）");
			}
		}).open();
	}

	/** いま選ばれている文。編集画面はエディタの選択、Reading View は画面の選択か直前の控え */
	private selectedText(view: MarkdownView): string {
		if (view.getMode() === "source") return view.editor.getSelection();
		const sel = window.getSelection();
		if (sel && !sel.isCollapsed && sel.anchorNode && view.containerEl.contains(sel.anchorNode)) {
			const text = sel.toString();
			if (text.trim() !== "") return text;
		}
		const last = this.lastPreviewSelection;
		return last && last.path === view.file?.path ? last.text : "";
	}

	/**
	 * 「ここを引用」: ひとことを聞いて、選んだ文を転記先の一番上へ足す（SPEC §16）。
	 * 元のノートには何も書かない。転記がオフなら設定を促すだけ。
	 */
	private openQuote(file: TFile, text: string) {
		if (text.trim() === "") {
			new Notice("引用したい文を選んでください");
			return;
		}
		const path = this.settings.memoTransferPath.trim();
		if (!this.settings.memoTransferEnabled || path === "") {
			new Notice(
				"「ここを引用」は、メモの転記先に書きます。設定 → Shiori →「メモを転記する」をオンにして、転記先のノートを指定してください",
				8000,
			);
			return;
		}
		const preview = text.trim().length > 200 ? `${text.trim().slice(0, 200)}…` : text.trim();
		new MemoModal(
			this.app,
			async (note) => {
				try {
					const r = await quoteToTransfer(this.app, file, note, text, {
						mark: this.memoMark(),
						transferPath: path,
					});
					new Notice(
						r === "done"
							? `引用を ${path} に写しました`
							: r === "duplicate"
								? "同じ引用が転記先にあるため、写しませんでした"
								: r === "self"
									? "転記先のノート自身からは引用できません"
									: r === "failed"
										? "転記先への書き込みに失敗しました（コンソール参照）"
										: "引用したい文を選んでください",
					);
				} catch (e) {
					console.error("[shiori] quote failed", e);
					new Notice("引用できませんでした（コンソール参照）");
				}
			},
			{
				title: "ここを引用",
				placeholder: "ひとこと（空でもよい）",
				submitText: "写す",
				rows: 2,
				allowEmpty: true,
				preview,
			},
		).open();
	}

	/** 「整理の印」: 印の1行だけを書く。処理は実行しない（SPEC §14） */
	private async writeSeiri(file: TFile, kind: SeiriKind, target?: string) {
		try {
			const line = seiriLine(kind, {
				mark: this.settings.seiriMark,
				foldWord: this.settings.seiriFoldWord,
				target,
			});
			const written = await addSeiriMark(this.app, file, line, this.memoMark());
			new Notice(
				written
					? `印を書きました: ${line}`
					: `同じ印が既にあります: ${line}`,
			);
		} catch (e) {
			console.error("[shiori] writeSeiri failed", e);
			new Notice("印を書けませんでした（コンソール参照）");
		}
	}

	/**
	 * Reading Viewで現在画面内に見えているセクションのうち、
	 * 最も後ろのもののソース末尾行を返す（＝「ここまで読んだ」位置）。
	 * 特定できなければnull。
	 */
	private visibleBottomLine(view: MarkdownView): number | null {
		try {
			const viewport = view.contentEl.getBoundingClientRect();
			this.sections = this.sections.filter((s) => s.el.isConnected);
			let best: number | null = null;
			for (const { el, ctx } of this.sections) {
				if (ctx.sourcePath !== view.file?.path) continue;
				const r = el.getBoundingClientRect();
				// 一部でも画面内に見えているセクションだけ対象
				if (r.top >= viewport.bottom || r.bottom <= viewport.top)
					continue;
				const info = ctx.getSectionInfo(el);
				if (!info) continue;
				if (best === null || info.lineEnd > best) best = info.lineEnd;
			}
			return best;
		} catch (e) {
			console.error("[shiori] visibleBottomLine failed", e);
			return null;
		}
	}

	/** 栞の行へスクロール（書き込みなし） */
	async jumpToBookmark(view: MarkdownView) {
		const file = view.file;
		if (!file) return;
		const content = await this.app.vault.cachedRead(file);
		const bm = effectiveBookmark(content);
		if (!bm) {
			new Notice("栞がありません");
			return;
		}
		if (view.getMode() === "source") {
			view.editor.setCursor({ line: bm.line, ch: 0 });
			view.editor.scrollIntoView(
				{
					from: { line: bm.line, ch: 0 },
					to: { line: bm.line, ch: 0 },
				},
				true,
			);
		} else {
			view.currentMode.applyScroll(bm.line);
		}
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<ReadingTrackerSettings> | null,
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

/**
 * Reading Viewで右クリックされた位置のソース行を逆引きする。
 *
 * 描画後のHTMLには行情報が無いため、クリック座標の文字列
 * （caretRangeFromPoint→周辺テキスト）をセクションのソース行から探す。
 * 装飾（**bold**等）をまたぐと一致しないことがあるので、
 * 全文→先頭10文字→最長単語、の順で緩めて探す。
 * 見つからなければnull（呼び出し側が段落末尾にフォールバック）。
 */
function resolveClickedLine(
	evt: MouseEvent,
	info: { text: string; lineStart: number; lineEnd: number },
): number | null {
	try {
		let probe = "";
		const doc = document as Document & {
			caretRangeFromPoint?: (x: number, y: number) => Range | null;
		};
		const range = doc.caretRangeFromPoint?.(evt.clientX, evt.clientY);
		if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
			const t = range.startContainer.textContent ?? "";
			const off = range.startOffset;
			probe = t.slice(Math.max(0, off - 15), off + 15).trim();
		}
		if (!probe) {
			const blk = (evt.target as HTMLElement | null)?.closest(
				"li, p, h1, h2, h3, h4, h5, h6, td, th",
			);
			probe = (blk?.textContent ?? "").trim().slice(0, 30);
		}
		if (!probe) return null;

		const lines = info.text.split("\n");
		// 同じ文字列が複数行にあれば後ろの行を優先（読み進み方向）
		const findFrom = (needle: string): number | null => {
			if (needle.length < 3) return null;
			for (let i = info.lineEnd; i >= info.lineStart; i--) {
				if (lines[i]?.includes(needle)) return i;
			}
			return null;
		};

		const longestWord = probe
			.split(/[\s、。・,.]+/)
			.sort((a, b) => b.length - a.length)[0] ?? "";
		return (
			findFrom(probe) ??
			findFrom(probe.slice(0, 10)) ??
			findFrom(longestWord)
		);
	} catch {
		return null;
	}
}

class ReadingTrackerSettingTab extends PluginSettingTab {
	plugin: ReadingTrackerPlugin;

	constructor(app: App, plugin: ReadingTrackerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("栞表記")
			.setDesc(
				"%%🔖%% はObsidianコメント記法（Reading Viewで栞自体は不可視）。判定は両モード共通。",
			)
			.addDropdown((dd) =>
				dd
					.addOption("🔖", "🔖")
					.addOption("%%🔖%%", "%%🔖%%")
					.setValue(this.plugin.settings.token)
					.onChange(async (v) => {
						this.plugin.settings.token = v as "🔖" | "%%🔖%%";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("メモ").setHeading();
		new Setting(containerEl)
			.setName("メモの印")
			.setDesc(
				"空白区切りで複数指定できます。行頭がどれかの印の行は自分のメモとして表示し、既読判定では本文に数えません。「ここにメモ」が付けるのは先頭の印です。",
			)
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_MEMO_MARK)
					.setValue(this.plugin.settings.memoMark)
					.onChange(async (v) => {
						this.plugin.settings.memoMark = v.trim() || DEFAULT_MEMO_MARK;
						await this.plugin.saveSettings();
						this.plugin.targets.invalidateAll();
					}),
			);
		new Setting(containerEl)
			.setName("メモを転記する")
			.setDesc(
				"オンにすると、「ここにメモ」のたびに下のノートの一番上へ、日付・元ノートへのリンク・直前の文の引用つきで1項目を足します（新しいものが上）。「ここを引用」も、選んだ文をこのノートへ写します。",
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.memoTransferEnabled)
					.onChange(async (v) => {
						this.plugin.settings.memoTransferEnabled = v;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName("転記先のノート")
			.setDesc("Vaultルートからのパス。無ければ作ります。")
			.addText((text) =>
				text
					.setPlaceholder("読書メモ.md")
					.setValue(this.plugin.settings.memoTransferPath)
					.onChange(async (v) => {
						this.plugin.settings.memoTransferPath = v.trim() || "読書メモ.md";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("整理の印").setHeading();
		new Setting(containerEl)
			.setName("整理の印")
			.setDesc(
				"「整理に出す」が書く行の文字列。プラグインは印を書くだけで、統合・たたむ処理は実行しません。",
			)
			.addText((text) =>
				text
					.setPlaceholder("🧹")
					.setValue(this.plugin.settings.seiriMark)
					.onChange(async (v) => {
						this.plugin.settings.seiriMark = v.trim() || "🧹";
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName("たたむ語")
			.setDesc("「たたむ印を付ける」が印の後ろに書く語。")
			.addText((text) =>
				text
					.setPlaceholder("たたむ")
					.setValue(this.plugin.settings.seiriFoldWord)
					.onChange(async (v) => {
						this.plugin.settings.seiriFoldWord = v.trim() || "たたむ";
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName("対象ノート").setHeading();
		this.addPathEditor("Include folders", "対象にするフォルダ（Vaultルートからのパス）", "includeFolders");
		this.addPathEditor("Exclude paths", "対象外にするフォルダまたはファイル", "excludePaths");

		if (this.plugin.settings.includeFolders.length) {
			new Setting(containerEl).setName("対象件数").setHeading();
			for (const folder of this.plugin.settings.includeFolders) {
				const root = folder.replace(/^\/+|\/+$/g, "");
				const count = this.app.vault.getMarkdownFiles().filter((file) =>
					(!root || file.path.startsWith(`${root}/`)) && this.plugin.targets.isTarget(file),
				).length;
				containerEl.createEl("div", { text: `${folder || "/"}：${count}件が対象` });
			}
		}
	}

	private addPathEditor(name: string, description: string, key: "includeFolders" | "excludePaths"): void {
		let value = "";
		new Setting(this.containerEl).setName(name).setDesc(description)
			.addText((text) => text.setPlaceholder("Research/").onChange((next) => { value = next.trim(); }))
			.addButton((button) => button.setButtonText("追加").onClick(async () => {
				const normalized = value.replace(/^\/+|\/+$/g, "");
				if (value && !this.plugin.settings[key].includes(normalized)) {
					this.plugin.settings[key].push(normalized);
					await this.plugin.saveSettings();
					this.plugin.targets.invalidateAll();
					this.display();
				}
			}));
		for (const path of this.plugin.settings[key]) {
			new Setting(this.containerEl).setName(path || "/").addButton((button) => button.setButtonText("削除").setWarning().onClick(async () => {
				this.plugin.settings[key] = this.plugin.settings[key].filter((item) => item !== path);
				await this.plugin.saveSettings();
				this.plugin.targets.invalidateAll();
				this.display();
			}));
		}
	}
}
