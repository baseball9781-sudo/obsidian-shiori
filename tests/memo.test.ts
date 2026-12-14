import { describe, expect, it } from "vitest";
import { computeState } from "../src/core/parse";
import {
	addTransferEntry,
	formatMemoLines,
	formatQuoteEntry,
	formatTransferEntry,
	insertMemoAfterLine,
	insertSeiriLine,
	quoteBefore,
	seiriLine,
	transferTemplate,
} from "../src/core/memo";

describe("formatMemoLines（SPEC §13）", () => {
	it("各行の行頭に印を付け、空行は捨てる", () => {
		expect(formatMemoLines("一行目\n\n  二行目  ")).toEqual(["✏️ 一行目", "✏️ 二行目"]);
	});
	it("既に印で始まる行は二重に付けない（U+FE0F無しでも）", () => {
		expect(formatMemoLines("✏️ 済み")).toEqual(["✏️ 済み"]);
		expect(formatMemoLines("✏ 済み")).toEqual(["✏ 済み"]);
	});
	it("印は設定で変えられる", () => {
		expect(formatMemoLines("あ", "、、")).toEqual(["、、 あ"]);
	});
	it("📝 ✍️ で始まる行も二重に付けない", () => {
		expect(formatMemoLines("📝 済み\n✍️済み")).toEqual(["📝 済み", "✍️済み"]);
	});
	it("複数の印を設定したら先頭を付ける", () => {
		expect(formatMemoLines("あ", "📝 ✏️")).toEqual(["📝 あ"]);
	});
	it("空の入力は空配列", () => {
		expect(formatMemoLines(" \n ")).toEqual([]);
	});
});

describe("insertMemoAfterLine（SPEC §13）", () => {
	it("指定行の直後に、前後を空行で区切って差し込む", () => {
		expect(insertMemoAfterLine("前\n後", 0, "メモ")).toBe("前\n\n✏️ メモ\n\n後");
	});
	it("既に空行があれば重ねない", () => {
		expect(insertMemoAfterLine("前\n\n後", 0, "メモ")).toBe("前\n\n✏️ メモ\n\n後");
	});
	it("複数行はまとめて1ブロック", () => {
		expect(insertMemoAfterLine("前", 0, "a\nb")).toBe("前\n\n✏️ a\n✏️ b");
	});
	it("空のメモなら何も変えない", () => {
		expect(insertMemoAfterLine("前\n後", 0, "  ")).toBe("前\n後");
	});
	it("frontmatterの中を指したら、frontmatterの直後に置く", () => {
		expect(insertMemoAfterLine("---\na: 1\n---\n本文", 0, "メモ")).toBe(
			"---\na: 1\n---\n\n✏️ メモ\n\n本文",
		);
	});
	it("栞は動かさず、既読ノートの栞の後ろに差し込んでも既読のまま", () => {
		const out = insertMemoAfterLine("本文\n\n🔖\n", 2, "メモ");
		expect(out).toBe("本文\n\n🔖\n\n✏️ メモ\n");
		expect(computeState(out)).toBe("read");
	});
	it("途中のノートは途中のまま", () => {
		const out = insertMemoAfterLine("a\n\n🔖\n\nb", 4, "メモ");
		expect(computeState(out)).toBe("reading");
	});
	it("範囲外の行番号は末尾に丸める", () => {
		expect(insertMemoAfterLine("前", 99, "メモ")).toBe("前\n\n✏️ メモ");
	});
});

describe("quoteBefore（SPEC §13）", () => {
	it("直前の本文行を返す（空行・メモ行・栞だけの行は飛ばす）", () => {
		expect(quoteBefore("本文A\n\n✏️ 前のメモ\n\n🔖\n", 4)).toBe("本文A");
	});
	it("見出し・箇条書き・引用の記号は外す", () => {
		expect(quoteBefore("## 見出し", 0)).toBe("見出し");
		expect(quoteBefore("- [ ] 項目", 0)).toBe("項目");
		expect(quoteBefore("1. 番号", 0)).toBe("番号");
		expect(quoteBefore("> 引用", 0)).toBe("引用");
	});
	it("120字を超えたら…で切る", () => {
		const q = quoteBefore("あ".repeat(200), 0)!;
		expect(q).toBe(`${"あ".repeat(120)}…`);
	});
	it("frontmatterしか無ければnull", () => {
		expect(quoteBefore("---\na: 1\n---\n", 3)).toBeNull();
		expect(quoteBefore("", 0)).toBeNull();
	});
});

describe("転記（SPEC §13）", () => {
	const entry = formatTransferEntry({
		date: "2026-12-04",
		title: "競争の概論",
		memoLines: ["✏️ 一行目", "✏️ 二行目"],
		quote: "直前の文",
	});
	it("1項目の形", () => {
		expect(entry).toBe(
			"- 2026-12-04 [[競争の概論]] ✏️ 一行目\n  ✏️ 二行目\n  > 直前の文",
		);
	});
	it("引用が無ければ引用行は無い", () => {
		expect(
			formatTransferEntry({ date: "2026-12-04", title: "t", memoLines: ["✏️ a"], quote: null }),
		).toBe("- 2026-12-04 [[t]] ✏️ a");
	});
	it("最初の項目の直前に入れる（新しいものを上へ）。字下げの続きも一緒に", () => {
		const prev = "# 読書メモ\n\n説明\n\n- 2026-12-01 [[古い]] ✏️ a\n  > 引用\n- 2026-11-30 [[もっと古い]] ✏️ b\n";
		expect(addTransferEntry(prev, entry)).toBe(
			`# 読書メモ\n\n説明\n\n${entry}\n- 2026-12-01 [[古い]] ✏️ a\n  > 引用\n- 2026-11-30 [[もっと古い]] ✏️ b\n`,
		);
	});
	it("項目が無ければ末尾に足す", () => {
		expect(addTransferEntry("# 読書メモ\n\n説明\n\n", entry)).toBe(
			`# 読書メモ\n\n説明\n${entry}\n`,
		);
		expect(addTransferEntry("", entry)).toBe(`${entry}\n`);
	});
	it("雛形に足すと説明文の後ろに入る", () => {
		expect(addTransferEntry(transferTemplate(), entry)).toBe(
			`${transferTemplate().replace(/\s+$/, "")}\n${entry}\n`,
		);
		expect(transferTemplate()).toContain("新しいものを上へ");
	});
	it("同じ1行目が既にあれば二重に写さない（行末に何か足されていても）", () => {
		const once = addTransferEntry(transferTemplate(), entry);
		expect(addTransferEntry(once, entry)).toBe(once);
		const noted = once.replace("[[競争の概論]] ✏️ 一行目", "[[競争の概論]] ✏️ 一行目 → [[別]]");
		expect(addTransferEntry(noted, entry)).toBe(noted);
	});
	it("旧形式（- [ ] / - [x]）の項目も同じものとみなす", () => {
		const old = "# 読書メモ\n- [x] 2026-12-04 [[競争の概論]] ✏️ 一行目 → そのまま\n";
		expect(addTransferEntry(old, entry)).toBe(old);
	});
	it("タスクのチェックボックスにならない", () => {
		expect(entry.startsWith("- [")).toBe(false);
	});
	it("雛形はfrontmatterのtagsと見出しを持つ", () => {
		const t = transferTemplate();
		expect(t.startsWith("---\ntags: [読書メモ]\n---\n# 読書メモ\n")).toBe(true);
	});
});

describe("整理の印（SPEC §14）", () => {
	it("3種類の行", () => {
		expect(seiriLine("plain")).toBe("🧹");
		expect(seiriLine("fold")).toBe("🧹 たたむ");
		expect(seiriLine("merge", { target: "相手" })).toBe("🧹 [[相手]]");
	});
	it("文字列は設定で変えられる（空なら既定）", () => {
		expect(seiriLine("fold", { mark: "TODO整理", foldWord: "fold" })).toBe("TODO整理 fold");
		expect(seiriLine("plain", { mark: " " })).toBe("🧹");
		expect(seiriLine("plain", { mark: "整理" })).toBe("整理");
	});
	it("栞が無ければ本文の末尾に書く", () => {
		expect(insertSeiriLine("本文\n", "整理")).toBe("本文\n\n整理\n");
		expect(insertSeiriLine("", "整理")).toBe("整理\n");
	});
	it("既読なら栞の直前に書き、既読を保つ", () => {
		const out = insertSeiriLine("本文\n\n🔖\n", "整理 たたむ")!;
		expect(out).toBe("本文\n\n整理 たたむ\n\n🔖\n");
		expect(computeState(out)).toBe("read");
	});
	it("既読で栞の後ろにメモがあっても栞の直前", () => {
		const out = insertSeiriLine("本文\n\n🔖\n\n✏️ メモ\n", "整理")!;
		expect(out).toBe("本文\n\n整理\n\n🔖\n\n✏️ メモ\n");
		expect(computeState(out)).toBe("read");
	});
	it("途中なら末尾に書く", () => {
		expect(insertSeiriLine("a\n\n🔖\n\nb\n", "整理")).toBe("a\n\n🔖\n\nb\n\n整理\n");
	});
	it("同じ行が既にあればnull（別の種類の行は別扱い）", () => {
		expect(insertSeiriLine("本文\n\n整理\n", "整理")).toBeNull();
		expect(insertSeiriLine("本文\n\n整理\n", "整理 たたむ")).not.toBeNull();
	});
});

describe("ここを引用（SPEC §16）", () => {
	const base = { date: "2026-12-15", link: "[[競争の概論]]", mark: "✏️ 📝 ✍️" };
	it("ひとことと引用", () => {
		expect(formatQuoteEntry({ ...base, note: "ここ大事", quote: "一行目\n二行目" })).toBe(
			"- 2026-12-15 [[競争の概論]] ✏️ ここ大事\n  > 一行目\n  > 二行目",
		);
	});
	it("ひとことが空なら ✏️ を付けない", () => {
		expect(formatQuoteEntry({ ...base, note: "  ", quote: "文" })).toBe(
			"- 2026-12-15 [[競争の概論]]\n  > 文",
		);
	});
	it("前後の空行を落とし、途中の空行は > だけの行1つにする", () => {
		expect(formatQuoteEntry({ ...base, note: "", quote: "\n\na\n\n\nb\n\n" })).toBe(
			"- 2026-12-15 [[競争の概論]]\n  > a\n  >\n  > b",
		);
	});
	it("引用が空なら空文字", () => {
		expect(formatQuoteEntry({ ...base, note: "x", quote: " \n " })).toBe("");
	});
	it("ひとことが複数行なら2行目以降は字下げ", () => {
		expect(formatQuoteEntry({ ...base, note: "a\nb", quote: "q" })).toBe(
			"- 2026-12-15 [[競争の概論]] ✏️ a\n  ✏️ b\n  > q",
		);
	});
	it("転記先の最初の項目の直前に入り、同じ引用は二重に写さない", () => {
		const e = formatQuoteEntry({ ...base, note: "", quote: "文" });
		const prev = "# 読書メモ\n\n- 2026-12-14 [[古い]] ✏️ a\n";
		const once = addTransferEntry(prev, e, "whole");
		expect(once).toBe(`# 読書メモ\n\n${e}\n- 2026-12-14 [[古い]] ✏️ a\n`);
		expect(addTransferEntry(once, e, "whole")).toBe(once);
	});
	it("ひとことの無い引用は、同じ日・同じノートのメモと重複扱いにしない", () => {
		const memo = "# 読書メモ\n\n- 2026-12-15 [[競争の概論]] ✏️ メモ\n";
		const e = formatQuoteEntry({ ...base, note: "", quote: "別の文" });
		expect(addTransferEntry(memo, e, "whole")).not.toBe(memo);
	});
});
