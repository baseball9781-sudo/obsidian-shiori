/**
 * ノートを書き換える操作はすべてこのファイル（と将来のbulk.ts）に集約する。
 * SPEC.md §10「ファイル書き込みの原則」— verify.shがこれを機械的に検査する。
 */
import { App, TFile, normalizePath } from "obsidian";
import {
	computeState,
	placeBookmarkAfterLine,
	placeBookmarkAtEnd,
	removeAllBookmarks,
	type ReadingState,
} from "./core/parse";
import {
	addTransferEntry,
	formatMemoLines,
	formatQuoteEntry,
	formatTransferEntry,
	insertMemoAfterLine,
	insertSeiriLine,
	quoteBefore,
	transferTemplate,
} from "./core/memo";

/** 「ここに栞」: afterLine の直後へ栞を移動し、新しい状態を返す */
export async function placeBookmarkAfter(
	app: App,
	file: TFile,
	afterLine: number,
	token: string,
	memoMark?: string,
): Promise<ReadingState> {
	let state: ReadingState = "unread";
	await app.vault.process(file, (content) => {
		const out = placeBookmarkAfterLine(content, afterLine, token);
		state = computeState(out, memoMark);
		return out;
	});
	return state;
}

/** 「読了にする」: ファイル末尾へ栞を移動 */
export async function markAsRead(
	app: App,
	file: TFile,
	token: string,
): Promise<void> {
	await app.vault.process(file, (content) =>
		placeBookmarkAtEnd(content, token),
	);
}

/** 「未読に戻す」: 栞をすべて削除 */
export async function markAsUnread(app: App, file: TFile): Promise<void> {
	await app.vault.process(file, (content) => removeAllBookmarks(content));
}

/** 「対象外にする」: frontmatterへ reading-track: false（栞は削除しない） */
export async function excludeFromTracking(
	app: App,
	file: TFile,
): Promise<void> {
	await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
		fm["reading-track"] = false;
	});
}

export type TransferResult = "off" | "done" | "duplicate" | "failed";

export interface InsertMemoOptions {
	/** メモの印（SPEC §13） */
	mark: string;
	/** 転記先のパス。転記しないなら null */
	transferPath: string | null;
}

const localDate = (d = new Date()) =>
	`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** 転記先のパスを正規化する（拡張子が無ければ .md を足す）。空なら null */
export function transferNotePath(raw: string): string | null {
	const t = raw.trim().replace(/^\/+/, "");
	if (t === "") return null;
	const path = normalizePath(t);
	return /\.md$/i.test(path) ? path : `${path}.md`;
}

/**
 * 「ここにメモ」: afterLine の直後へメモ行を差し込む。設定されていれば転記先へも1項目を足す。
 * 転記に失敗しても本文への差し込みは取り消さない（SPEC §13）。
 */
export async function insertMemo(
	app: App,
	file: TFile,
	afterLine: number,
	text: string,
	opts: InsertMemoOptions,
): Promise<{ inserted: boolean; transfer: TransferResult }> {
	const memoLines = formatMemoLines(text, opts.mark);
	if (memoLines.length === 0) return { inserted: false, transfer: "off" };

	let quote: string | null = null;
	await app.vault.process(file, (content) => {
		quote = quoteBefore(content, afterLine, opts.mark);
		return insertMemoAfterLine(content, afterLine, text, opts.mark);
	});

	const path = opts.transferPath ? transferNotePath(opts.transferPath) : null;
	if (!path || path === file.path) return { inserted: true, transfer: "off" };

	const entry = formatTransferEntry({
		date: localDate(),
		title: file.basename,
		memoLines,
		quote,
	});
	return { inserted: true, transfer: await writeTransfer(app, path, entry, "firstLine") };
}

/** 転記先へ1項目を足す（無ければ途中のフォルダごと作る）。失敗は "failed" で返す */
async function writeTransfer(
	app: App,
	path: string,
	entry: string,
	dedup: "firstLine" | "whole",
): Promise<TransferResult> {
	try {
		const dest = app.vault.getAbstractFileByPath(path);
		if (dest instanceof TFile) {
			let duplicate = false;
			await app.vault.process(dest, (content) => {
				const out = addTransferEntry(content, entry, dedup);
				duplicate = out === content;
				return out;
			});
			return duplicate ? "duplicate" : "done";
		}
		if (dest) throw new Error(`転記先がフォルダです: ${path}`);
		const parts = path.split("/").slice(0, -1);
		let dir = "";
		for (const part of parts) {
			dir = dir ? `${dir}/${part}` : part;
			if (!app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
		}
		await app.vault.create(path, addTransferEntry(transferTemplate(), entry, dedup));
		return "done";
	} catch (e) {
		console.error("[shiori] transfer failed", e);
		return "failed";
	}
}

/**
 * 「ここを引用」: 選んだ文とひとことを、転記先の一番上に1項目として足す（SPEC §16）。
 * 元のノートには何も書かない。リンクはノート単位（ブロック参照は使わない）。
 */
export async function quoteToTransfer(
	app: App,
	file: TFile,
	note: string,
	quote: string,
	opts: { mark: string; transferPath: string },
): Promise<TransferResult | "empty" | "self"> {
	const path = transferNotePath(opts.transferPath);
	if (!path) return "off";
	if (path === file.path) return "self";
	const link = app.fileManager.generateMarkdownLink(file, path);
	const entry = formatQuoteEntry({ date: localDate(), link, note, quote, mark: opts.mark });
	if (entry === "") return "empty";
	return writeTransfer(app, path, entry, "whole");
}

/** 「整理の印」: 印の1行だけを書く。同じ行が既にあれば何もせず false（SPEC §14） */
export async function addSeiriMark(
	app: App,
	file: TFile,
	line: string,
	memoMark: string,
): Promise<boolean> {
	let written = false;
	await app.vault.process(file, (content) => {
		const out = insertSeiriLine(content, line, memoMark);
		written = out !== null;
		return out ?? content;
	});
	return written;
}
