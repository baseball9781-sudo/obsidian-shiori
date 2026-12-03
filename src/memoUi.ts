/**
 * 「ここにメモ」の入力欄と、統合先のノート選択（SPEC §13, §14）。
 * 表示だけを担う。ノートへの書き込みは commands.ts。
 */
import { App, FuzzySuggestModal, Modal, TFile } from "obsidian";

export class MemoModal extends Modal {
	constructor(app: App, private submitted: (text: string) => void | Promise<void>) {
		super(app);
	}

	onOpen(): void {
		this.titleEl.setText("ここにメモ");
		const area = this.contentEl.createEl("textarea", { cls: "shiori-memo-input" });
		area.rows = 4;
		area.placeholder = "読みながら思ったことを書く";
		const buttons = this.contentEl.createDiv({ cls: "shiori-memo-buttons" });
		buttons.createEl("button", { text: "キャンセル" }).addEventListener("click", () => this.close());
		const ok = buttons.createEl("button", { text: "差し込む", cls: "mod-cta" });
		const submit = () => {
			const text = area.value;
			this.close();
			if (text.trim() !== "") void this.submitted(text);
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
