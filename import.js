"use strict";
let cands = [];
let source = null;
let keep = false;
let notice = "";
const PDF = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/";
const lib = (name, url) => new Promise((ok, ng) => {
    const w = window;
    if (w[name])
        return ok(w[name]);
    const s = document.createElement("script");
    s.src = url;
    s.crossOrigin = "anonymous";
    s.onload = () => ok(w[name]);
    s.onerror = () => ng(new Error("解析用の部品を読み込めません。通信を確認してください"));
    document.head.append(s);
});
async function decode(f) {
    const b = await f.arrayBuffer();
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(b);
    }
    catch {
        return new TextDecoder("shift_jis").decode(b);
    }
}
async function extractText(f) {
    const ext = f.name.split(".").pop().toLowerCase();
    if (ext === "txt")
        return decode(f);
    if (["csv", "xlsx", "xls"].includes(ext)) {
        const X = await lib("XLSX", "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
        const book = ext === "csv" ? X.read(await decode(f), { type: "string", raw: true }) : X.read(await f.arrayBuffer(), { cellDates: true });
        return book.SheetNames.map((n) => {
            const [head = [], ...rows] = X.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: false, dateNF: "yyyy-mm-dd", defval: "" });
            return rows.map((r) => r.map((v, i) => v && `${head[i] || ""}: ${v}`).filter(Boolean).join("　")).join("\n");
        }).join("\n");
    }
    if (ext === "pdf") {
        const P = await lib("pdfjsLib", PDF + "build/pdf.min.js");
        P.GlobalWorkerOptions.workerSrc = PDF + "build/pdf.worker.min.js";
        // isEvalSupported:false は悪意あるPDFへの対策
        const doc = await P.getDocument({ data: await f.arrayBuffer(), cMapUrl: PDF + "cmaps/", cMapPacked: true, isEvalSupported: false }).promise;
        let out = "";
        for (let i = 1; i <= doc.numPages; i++) {
            const c = await (await doc.getPage(i)).getTextContent();
            out += c.items.map((t) => t.str + (t.hasEOL ? "\n" : "")).join("") + "\n";
        }
        return out;
    }
    if (f.type.startsWith("image/")) {
        const T = await lib("Tesseract", "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js");
        const text = (await T.recognize(f, "jpn")).data.text;
        return text.replace(/(?<=[^\x00-\x7F]) +(?=[^\x00-\x7F])/g, "");
    }
    throw new Error("対応していない形式です");
}
// 年が書かれていない日付は推測しない
function findDate(line) {
    const m = line.match(/(令和\s*\d+|20\d\d)\s*[年\/.-]\s*(\d{1,2})\s*[月\/.-]\s*(\d{1,2})/);
    if (!m)
        return "";
    const y = m[1].startsWith("令和") ? 2018 + Number(m[1].replace(/\D/g, "")) : Number(m[1]);
    const d = new Date(Date.UTC(y, +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d.toISOString().slice(0, 10) : "";
}
function parse(text, family) {
    return text.normalize("NFKC").split(/\r?\n/).map(l => l.trim()).filter(Boolean).flatMap(line => {
        const date = findDate(line);
        const m = line.match(/¥\s*(\d[\d,]*)|(\d[\d,]*)\s*円|(?:金額|合計|料金|支出)\D{0,4}?(\d[\d,]*)/);
        const amount = m ? (m[1] || m[2] || m[3]).replace(/,/g, "") : "";
        const due = /期限|締切|締め切り|提出|まで/.test(line);
        if (!date && !amount && !due && !/\d+月\d+日/.test(line))
            return [];
        const kind = due ? "tasks" : amount ? "expenses" : "events";
        const place = line.match(/(?:場所|会場|店名|利用先)\s*:\s*([^\s、,]+)/)?.[1] || "";
        const member = family.find(f => line.includes(f.name))?.id || "";
        // 表の見出し（内容:など）があれば、その値だけを内容にする
        const title = line.match(/(?:内容|項目|品名|件名|摘要|タイトル)\s*:\s*(.+?)(?=\s+[^\s:]+:|$)/)?.[1];
        return [{ on: true, kind, name: (title || line).slice(0, 40), date, amount, place, member, line, dup: false }];
    });
}
const keyOf = (kind, r) => [kind, r.name, r.date || r.due || "", r.amount || ""].join("|");
async function existingKeys() {
    const keys = new Set();
    for (const k of ["events", "tasks", "expenses"])
        (await all(k)).forEach(r => keys.add(keyOf(k, r)));
    return keys;
}
async function analyze(text) {
    cands = parse(text, await all("family"));
    const keys = await existingKeys();
    for (const c of cands) {
        const k = keyOf(c.kind, c);
        c.dup = keys.has(k);
        c.on = !c.dup;
        keys.add(k);
    }
    notice = cands.length ? `${cands.length}件の候補があります。内容を確認してください。`
        : "日付・金額・期限は見つかりませんでした。スキャンしたPDFは、画像（スクリーンショット）にすると読める場合があります。";
    if (cands.length > 50) {
        notice = `候補が${cands.length}件あるため、先頭の50件を表示します。`;
        cands = cands.slice(0, 50);
    }
}
async function renderImport(view, family, names) {
    const [events, expenses, docs] = await Promise.all([all("events"), all("expenses"), all("documents")]);
    const field = (i, k, label, v, type = "text") => `<label>${label}<input type="${type}" data-c="${i}:${k}" value="${esc(v)}"></label>`;
    const select = (i, k, label, cur, opts) => `<label>${label}<select data-c="${i}:${k}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
    view.innerHTML = `<p>学校のおたより、明細などを読み取ります。個人情報を含むファイルは内容をよく確認してください。</p>
    <p><b>写真や画像は、「写真」アプリで文字を長押しでコピーして、下の欄に貼り付けるのがおすすめです。</b>画像ファイルを直接選ぶと、数字を読み間違えることがあります。</p>
    <label>ファイルを選ぶ（PDF・Excel・CSV・画像・テキスト）<input type="file" id="pick" accept=".pdf,.xlsx,.xls,.csv,.txt,image/*"></label>
    <label>または文章を貼り付ける<textarea id="paste" rows="3"></textarea></label><button id="readPaste">文章を読み取る</button>
    <p>${esc(notice)}</p>`
        + cands.map((c, i) => `<div class="card"><label class="check"><input type="checkbox" data-c="${i}:on" ${c.on ? "checked" : ""}>登録する${c.dup ? "（重複の可能性）" : ""}</label>
      <small>読み取った文：${esc(c.line)}</small>
      ${select(i, "kind", "種類", c.kind, [["events", "予定"], ["tasks", "タスク（期限）"], ["expenses", "支出"]])}
      ${field(i, "name", "内容", c.name)}${field(i, "date", "日付・期限", c.date, "date")}${field(i, "amount", "金額（支出のみ）", c.amount, "number")}${field(i, "place", "場所", c.place)}
      ${select(i, "member", "家族", c.member, [["", "指定なし"], ...family.map(f => [f.id, f.name])])}</div>`).join("")
        + (cands.length ? `${source ? `<label class="check"><input type="checkbox" id="keep" ${keep ? "checked" : ""}>元のファイルもアプリに残す（5MBまで）</label>` : ""}<button class="primary" id="register">チェックした項目を登録</button>` : "")
        + `<h2>予定</h2>${list("events", events, names, "まだありません。")}<h2>支出</h2>${list("expenses", expenses, names, "まだありません。")}
    <h2>取込んだファイル</h2>${docs.length ? docs.map(d => row("documents", d, names) + (d.file ? `<a href="${esc(d.file)}" download="${esc(d.name)}">元のファイルを保存</a>` : "")).join("") : `<p class="empty">まだありません。</p>`}`;
}
const asDataURL = (f) => new Promise((ok, ng) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => ng(r.error);
    r.readAsDataURL(f);
});
async function register() {
    const picked = cands.filter(c => c.on);
    if (!picked.length)
        return alert("登録する項目にチェックを付けてください");
    if (picked.some(c => !c.name.trim()))
        return alert("内容が空の項目があります");
    if (keep && source && source.size > 5e6)
        return alert("元ファイルが5MBを超えています。「残す」のチェックを外してください");
    if (!confirm(`${picked.length}件を登録しますか？`))
        return;
    const now = new Date().toISOString();
    const base = () => ({ id: crypto.randomUUID(), createdAt: now, updatedAt: now, source: source ? "ファイル: " + source.name : "貼り付け" });
    const file = keep && source ? await asDataURL(source) : "";
    await write(["events", "tasks", "expenses", "documents"], t => {
        for (const c of picked) {
            const extra = c.kind === "tasks" ? { due: c.date, status: "未完了" } : { date: c.date, place: c.place, ...(c.kind === "expenses" ? { amount: c.amount } : {}) };
            t.objectStore(c.kind).put({ ...base(), name: c.name.trim(), member: c.member, memberIds: c.member ? [c.member] : [], memo: `根拠：${c.line}（${base().source}）`, ...extra });
        }
        if (source)
            t.objectStore("documents").put({ ...base(), name: source.name, memberIds: [], memo: `${picked.length}件を登録`, file });
    });
    notice = `${picked.length}件を登録しました。`;
    cands = [];
    source = null;
    keep = false;
    await render();
}
document.addEventListener("input", e => {
    const el = e.target;
    if (el.id === "keep")
        keep = el.checked;
    if (!el.dataset.c)
        return;
    const [i, k] = el.dataset.c.split(":");
    cands[+i][k] = k === "on" ? el.checked : el.value;
});
document.addEventListener("click", async (e) => {
    const id = e.target.id;
    try {
        if (id === "register")
            await register();
        if (id === "readPaste") {
            const text = document.getElementById("paste").value;
            source = null;
            await analyze(text);
            await render();
        }
    }
    catch (err) {
        fail(err);
    }
});
document.addEventListener("change", async (e) => {
    const el = e.target;
    const f = el.id === "pick" && el.files?.[0];
    if (!f)
        return;
    cands = [];
    source = f;
    notice = "読み取り中です…（画像は1分以上かかることがあります）";
    await render();
    try {
        await analyze(await extractText(f));
        if ((await all("documents")).some(d => d.name === f.name))
            notice = "同じ名前のファイルを取込んだことがあります。" + notice;
    }
    catch (err) {
        notice = "読み取れませんでした：" + (err?.message || err);
        source = null;
    }
    await render();
});
