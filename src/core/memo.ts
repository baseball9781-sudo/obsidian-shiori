/**
 * 「ここにメモ」「メモの転記」「整理の印」の純粋ロジック（SPEC.md §13, §14）。
 * Obsidian APIに依存しない。ファイルI/Oは呼び出し側（commands.ts）の責務。
 */
import {
	DEFAULT_MEMO_MARK,
	computeState,
	effectiveBookmark,
	frontmatterRange,
	isMemoLine,
	primaryMemoMark,
} from "./parse";

const BOOKMARK_ONLY_RE = /^\s*(%%🔖%%|🔖)\s*$/u;
const QUOTE_MAX = 120;

/**
 * 入力文を、行頭に印を付けたメモ行の配列にする。空行は捨てる。本文は変えない。
 * 付ける印は設定の先頭。既にどれかの印で始まる行はそのまま。
 */
export function formatMemoLines(
	text: string,
	mark: string = DEFAULT_MEMO_MARK,
): string[] {
	return text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l !== "")
		.map((l) => (isMemoLine(l, mark) ? l : `${primaryMemoMark(mark)} ${l}`));
}

/** afterLine を、差し込んでよい行（frontmatterの外・範囲内）に丸める */
function clampAfterLine(lines: string[], afterLine: number): number {
	let at = Math.max(0, Math.min(afterLine, lines.length - 1));
	const fm = frontmatterRange(lines);
	if (fm && at < fm.endLine) at = fm.endLine;
	return at;
}

/** block（複数行）を at 行の直後に、前後を空行で区切って差し込む */
function insertBlockAfter(lines: string[], at: number, block: string[]): string[] {
	const out = lines.slice();
	const insert: string[] = [];
	if (out[at] !== undefined && out[at].trim() !== "") insert.push("");
	insert.push(...block);
	const next = out[at + 1];
	if (next !== undefined && next.trim() !== "") insert.push("");
	out.splice(at + 1, 0, ...insert);
	return out;
}

/**
 * 「ここにメモ」: afterLine（0-based）の直後にメモ行を差し込んだ本文を返す。
 * 栞は動かさない。メモが空ならそのまま返す。
 */
export function insertMemoAfterLine(
	content: string,
	afterLine: number,
	text: string,
	mark: string = DEFAULT_MEMO_MARK,
): string {
	const memo = formatMemoLines(text, mark);
	if (memo.length === 0) return content;
	const lines = content.split("\n");
	const at = clampAfterLine(lines, afterLine);
	return insertBlockAfter(lines, at, memo).join("\n");
}

/**
 * 転記に添える「直前の文」。afterLine から上へたどり、最初の本文行を返す。
 * 空行・メモ行・栞だけの行・frontmatterは飛ばす。無ければnull。
 */
export function quoteBefore(
	content: string,
	afterLine: number,
	mark: string = DEFAULT_MEMO_MARK,
): string | null {
	const lines = content.split("\n");
	const fm = frontmatterRange(lines);
	const floor = fm ? fm.endLine + 1 : 0;
	for (let i = Math.min(afterLine, lines.length - 1); i >= floor; i--) {
		const raw = lines[i];
		if (raw.trim() === "" || isMemoLine(raw, mark) || BOOKMARK_ONLY_RE.test(raw)) continue;
		const text = raw
			.trim()
			.replace(/^(>\s*)+/, "")
			.replace(/^#{1,6}\s+/, "")
			.replace(/^([-*+]|\d+[.)])\s+(\[.\]\s+)?/, "")
			.trim();
		if (text === "") continue;
		return text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX)}…` : text;
	}
	return null;
}

export interface TransferEntry {
	/** YYYY-MM-DD */
	date: string;
	/** 書いたノートの名前（リンク先） */
	title: string;
	/** formatMemoLines の結果（印つき） */
	memoLines: string[];
	quote: string | null;
}

/** 転記の1項目（SPEC.md §13）。メモが空なら空文字 */
export function formatTransferEntry(e: TransferEntry): string {
	if (e.memoLines.length === 0) return "";
	const out = [`- ${e.date} [[${e.title}]] ${e.memoLines[0]}`];
	for (const l of e.memoLines.slice(1)) out.push(`  ${l}`);
	if (e.quote) out.push(`  > ${e.quote}`);
	return out.join("\n");
}

/** 転記先が無いときの雛形 */
export function transferTemplate(): string {
	return [
		"---",
		"tags: [読書メモ]",
		"---",
		"# 読書メモ",
		"",
		"ノートを読みながら「ここにメモ」で書いたメモと「ここを引用」で抜き出した文の控え。1項目が1つのメモで、どのノートのどこで書いたかが分かる（新しいものを上へ）。",
		"",
	].join("\n");
}

/** 項目の1行目から行頭の「- 」「- [ ] 」「- [x] 」を外す（旧形式の項目とも比べるため） */
const entryCore = (line: string) => line.replace(/^- (\[.\] )?/, "");

/**
 * 転記先に1項目を足す。新しいものが上に来るよう、最初の項目（行頭が「- 」の最初の行）の直前に入れる。
 * 項目が1つも無ければ本文の末尾に足す。
 * 同じ1行目（日付・ノート・メモ1行目）が既にあれば、二重に写さずそのまま返す。
 * 旧形式（`- [ ] …`）の項目や、行末に何か書き足された項目も同じものとみなす。
 */
export function addTransferEntry(
	existing: string,
	entry: string,
	dedup: "firstLine" | "whole" = "firstLine",
): string {
	if (entry === "") return existing;
	const lines = existing.split("\n");
	if (dedup === "whole") {
		if (existing.includes(entry)) return existing;
	} else {
		const core = entryCore(entry.split("\n")[0]);
		const dup = lines.some((l) => l.startsWith("- ") && entryCore(l).startsWith(core));
		if (dup) return existing;
	}
	const first = lines.findIndex((l) => l.startsWith("- "));
	if (first >= 0) {
		lines.splice(first, 0, ...entry.split("\n"));
		return lines.join("\n");
	}
	const base = existing.replace(/\s+$/, "");
	return base === "" ? `${entry}\n` : `${base}\n${entry}\n`;
}

export interface QuoteEntry {
	/** YYYY-MM-DD */
	date: string;
	/** 元のノートへのリンク（[[名前]] など。呼び出し側で作る） */
	link: string;
	/** ひとこと。空なら付けない */
	note: string;
	/** 選んだ文 */
	quote: string;
	/** メモの印（設定値） */
	mark?: string;
}

/**
 * 「ここを引用」の1項目（SPEC.md §16）。選んだ文が空なら空文字。
 * - YYYY-MM-DD [[元のノート]] ✏️ ひとこと
 *   > 選んだ文（各行に >。段落の切れ目は > だけの行）
 */
export function formatQuoteEntry(e: QuoteEntry): string {
	const raw = e.quote.replace(/\r\n?/g, "\n").split("\n").map((l) => l.trimEnd());
	while (raw.length && raw[0].trim() === "") raw.shift();
	while (raw.length && raw[raw.length - 1].trim() === "") raw.pop();
	if (raw.length === 0) return "";
	// 空行が続いても > だけの行は1つにする
	const quote: string[] = [];
	for (const l of raw) {
		if (l.trim() === "") {
			if (quote[quote.length - 1] !== "  >") quote.push("  >");
		} else quote.push(`  > ${l.trim()}`);
	}
	const memo = formatMemoLines(e.note, e.mark ?? DEFAULT_MEMO_MARK);
	const head = memo.length ? `- ${e.date} ${e.link} ${memo[0]}` : `- ${e.date} ${e.link}`;
	return [head, ...memo.slice(1).map((l) => `  ${l}`), ...quote].join("\n");
}

export type SeiriKind = "plain" | "fold" | "merge";

/** 整理の印の1行（SPEC.md §14） */
export function seiriLine(
	kind: SeiriKind,
	opts: { mark?: string; foldWord?: string; target?: string } = {},
): string {
	const mark = (opts.mark ?? "").trim() || "🧹";
	if (kind === "fold") return `${mark} ${(opts.foldWord ?? "").trim() || "たたむ"}`;
	if (kind === "merge") return `${mark} [[${opts.target ?? ""}]]`;
	return mark;
}

/**
 * 整理の印を書いた本文を返す。同じ行が既にあれば null。
 * 場所は本文の末尾。既読のときは既読を保つため、有効な栞の直前。
 */
export function insertSeiriLine(
	content: string,
	line: string,
	memoMark: string = DEFAULT_MEMO_MARK,
): string | null {
	const lines = content.split("\n");
	if (lines.some((l) => l.trim() === line)) return null;
	const bm = effectiveBookmark(content);
	if (bm && computeState(content, memoMark) === "read") {
		// 栞の行の直前（＝その前の行の直後）へ
		const before = lines.slice(0, bm.line);
		const after = lines.slice(bm.line);
		while (before.length > 0 && before[before.length - 1].trim() === "") before.pop();
		const head = before.length > 0 ? [...before, ""] : [];
		return [...head, line, "", ...after].join("\n");
	}
	const trimmed = content.replace(/\s+$/, "");
	return trimmed === "" ? `${line}\n` : `${trimmed}\n\n${line}\n`;
}
