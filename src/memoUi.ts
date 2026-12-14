/**
 * 「ここにメモ」「ここを引用」の入力欄と、統合先のノート選択（SPEC §13, §14）。
 * 表示だけを担う。ノートへの書き込みは commands.ts。
 */
import { App, FuzzySuggestModal, Modal, TFile } from "obsidian";

export interface MemoModalOptions {
	title: string;
	placeholder: string;
	submitText: string;
	rows: number;
	/** 空のまま確定してよいか（「ここを引用」はひとこと無しでよい） */
	allowEmpty: boolean;
	/** 入力欄の上に出す文（引用する文の確認用） */
	preview?: string;
}

const MEMO_DEFAULTS: MemoModalOptions = {
	title: "ここにメモ",
	placeholder: "読みながら思ったことを書く",
	submitText: "差し込む",
	rows: 4,
	allowEmpty: false,
};

export class MemoModal extends Modal {
	private opts: MemoModalOptions;

	constructor(
		app: App,
		private submitted: (text: string) => void | Promise<void>,
		opts: Partial<MemoModalOptions> = {},
	) {
		super(app);
		this.opts = { ...MEMO_DEFAULTS, ...opts };
	}

	onOpen(): void {
		this.titleEl.setText(this.opts.title);
		if (this.opts.preview) {
			this.contentEl.createEl("blockquote", { cls: "shiori-quote-preview", text: this.opts.preview });
		}
		const area = this.contentEl.createEl("textarea", { cls: "shiori-memo-input" });
		area.rows = this.opts.rows;
		area.placeholder = this.opts.placeholder;
		const buttons = this.contentEl.createDiv({ cls: "shiori-memo-buttons" });
		buttons.createEl("button", { text: "キャンセル" }).addEventListener("click", () => this.close());
		const ok = buttons.createEl("button", { text: this.opts.submitText, cls: "mod-cta" });
		const submit = () => {
			const text = area.value;
			this.close();
			if (this.opts.allowEmpty || text.trim() !== "") void this.submitted(text);
		};
		ok.addEventListener("click", submit);
		area.addEventListener("keydown", (evt) => {
			// 変換中のEnterは確定に使うので拾わない
			if (evt.key === "Enter" && (evt.metaKey || evt.ctrlKey) && !evt.isComposing) {
				evt.preventDefault();
				submit();
			}
		});
		window.setTimeout(() => area.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** 統合先のノートを選ぶ。同じフォルダのノートを先に並べる */
export class NotePicker extends FuzzySuggestModal<TFile> {
	constructor(app: App, private source: TFile, private picked: (file: TFile) => void) {
		super(app);
		this.setPlaceholder("統合先のノートを選ぶ");
	}

	getItems(): TFile[] {
		const here = this.source.parent?.path ?? "";
		const rank = (f: TFile) => ((f.parent?.path ?? "") === here ? 0 : 1);
		return this.app.vault
			.getMarkdownFiles()
			.filter((f) => f.path !== this.source.path)
			.sort((a, b) => rank(a) - rank(b) || a.basename.localeCompare(b.basename));
	}

	getItemText(file: TFile): string {
		return file.path.replace(/\.md$/, "");
	}

	onChooseItem(file: TFile): void {
		this.picked(file);
	}
}
