import { App, MarkdownView, Plugin } from "obsidian";
import type { ReadingState } from "./core/parse";
import { TargetStore } from "./targets";

const labels: Record<ReadingState, string> = { unread: "○ 未読", reading: "◐ 途中", read: "● 既読" };

export function installStateBar(plugin: Plugin, app: App, targets: TargetStore, jump: (view: MarkdownView) => Promise<void>): void {
	let generation = 0;
	const render = async () => {
		try {
			// 描画が重なって走ると、両方が「消す→待つ→置く」をして印が2つ並ぶ。
			// 待っている間に次の描画が始まっていたら、古いほうは置かずにやめる。
			const mine = ++generation;
			document.querySelectorAll(".reading-tracker-state").forEach((el) => el.remove());
			const view = app.workspace.getActiveViewOfType(MarkdownView);
			if (!view?.file) return;
			const state = await targets.state(view.file);
			if (mine !== generation) return;
			document.querySelectorAll(".reading-tracker-state").forEach((el) => el.remove());
			if (!state) return;
			const bar = createDiv({ cls: `reading-tracker-state${state === "reading" ? " is-reading" : ""}`, text: labels[state] });
			if (state === "reading") bar.addEventListener("click", () => void jump(view));
			// 携帯の新しいデザイン（Obsidian 1.13 以降）ではヘッダーが本文の上に浮き、
			// 本文の領域が画面の上端から始まる。.view-content の先頭に置くと時計の裏に
			// 潜るので、浮いているヘッダーの左右のボタンの間に置く。
			const body = document.body;
			const floating = body.classList.contains("is-phone")
				&& (body.classList.contains("is-floating-nav") || body.classList.contains("auto-full-screen"));
			const header = floating ? view.containerEl.querySelector<HTMLElement>(".view-header") : null;
			const actions = header?.querySelector<HTMLElement>(":scope > .view-actions");
			if (header && actions) {
				bar.addClass("is-in-header");
				header.insertBefore(bar, actions);
				return;
			}
			const host = view.containerEl.querySelector<HTMLElement>(".view-content");
			if (!host) return;
			host.prepend(bar);
		} catch (e) {
			console.error("[shiori] state bar failed", e);
		}
	};
	plugin.registerEvent(app.workspace.on("file-open", () => void render()));
	plugin.registerEvent(app.workspace.on("layout-change", () => void render()));
	plugin.register(targets.onChange(() => void render()));
	void render();
}
