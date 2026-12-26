import { App, Plugin, TFile } from "obsidian";
import { TargetStore } from "./targets";

export function installExplorer(plugin: Plugin, app: App, targets: TargetStore): void {
	let timer: number | null = null;
	let running = false;
	let again = false;
	const observers = new Map<Document, MutationObserver>();

	/**
	 * 一覧が描かれている文書を全部返す。
	 * iPhone の新しいデザイン（Obsidian 1.13 以降、body に has-sidebar-web-view）では、
	 * サイドバーが本体とは別の文書に描かれる。本体の document だけを探すと1件も見つからず、
	 * 印が出ない（0.3.1 まで）。ファイルエクスプローラーの置き場所から文書をたどる。
	 * プラグインの styles.css はその文書にも効く（2026-12-26 に実機で確認）。
	 */
	const documents = (): Document[] => {
		const docs = new Set<Document>([document]);
		for (const leaf of app.workspace.getLeavesOfType("file-explorer")) {
			const el = (leaf.view as unknown as { containerEl?: HTMLElement }).containerEl;
			if (el?.ownerDocument) docs.add(el.ownerDocument);
		}
		return Array.from(docs);
	};

	const decorate = async () => {
		for (const doc of documents()) {
			if (!observers.has(doc) && doc.body) {
				const observer = new MutationObserver(schedule);
				observer.observe(doc.body, { childList: true, subtree: true });
				observers.set(doc, observer);
			}
			for (const title of Array.from(doc.querySelectorAll<HTMLElement>(".nav-file-title"))) {
				// 1件の失敗で残り全部の印が出なくなるのを防ぐ（項目ごとに囲む）
				try {
					const owner = title.closest<HTMLElement>("[data-path]");
					const path = title.dataset.path ?? owner?.dataset.path;
					if (!path) continue;
					const file = app.vault.getAbstractFileByPath(path);
					const state = file instanceof TFile ? await targets.state(file) : null;
					// 値が同じなら書かない（書くたびに監視が反応して空回りするのを避ける）
					if (state) {
						if (title.dataset.readingState !== state) title.dataset.readingState = state;
					} else if (title.dataset.readingState !== undefined) {
						delete title.dataset.readingState;
					}
				} catch (e) {
					console.error("[shiori] explorer decoration failed", e);
				}
			}
		}
	};

	const run = async () => {
		timer = null;
		if (running) { again = true; return; }
		running = true;
		try {
			await decorate();
		} catch (e) {
			console.error("[shiori] explorer decoration failed", e);
		} finally {
			running = false;
			if (again) { again = false; schedule(); }
		}
	};
	// requestAnimationFrame ではなくタイマーで間引く（裏に回っている間に頼んだ分が
	// 呼ばれないままになっても、以後ずっと止まることがないように）
	function schedule(): void {
		if (timer !== null) return;
		timer = window.setTimeout(() => void run(), 50);
	}

	try {
		plugin.register(() => {
			if (timer !== null) window.clearTimeout(timer);
			for (const observer of observers.values()) observer.disconnect();
			observers.clear();
		});
		plugin.register(targets.onChange(schedule));
		// 表に戻ったとき・画面の構成が変わったとき（サイドバーが後から用意されたとき）にも付け直す
		plugin.registerDomEvent(document, "visibilitychange", () => { if (!document.hidden) schedule(); });
		plugin.registerEvent(app.workspace.on("layout-change", schedule));
		app.workspace.onLayoutReady(schedule);
		schedule();
	} catch (e) {
		console.error("[shiori] explorer setup failed", e);
	}
}
