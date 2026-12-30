"use strict";
// 将来のPhaseで使うストアも先に用意しておく
const LABELS = { family: "家族", goals: "目標", tasks: "タスク", preferences: "", events: "予定", places: "お出かけ記録", expenses: "支出", assets: "住宅・車・持ち物", documents: "取込んだファイル", insights: "", proposals: "提案", feedback: "", aiSessions: "AIの記録" };
const STORES = Object.keys(LABELS);
const SCHEMA = 1;
const FIELDS = {
    family: [["name", "名前（必須）"], ["relation", "続柄"], ["birthday", "誕生日", "date"], ["school", "学校・習い事"], ["hobbies", "趣味・興味"], ["likes", "好きなもの"], ["dislikes", "苦手なもの"], ["places", "行きたい場所"], ["history", "過去の経験・記録", "textarea"], ["memo", "メモ", "textarea"]],
    goals: [["name", "目標（必須）"], ["member", "関係する家族", "member"], ["due", "期限", "date"], ["status", "状態", "select", ["進行中", "達成"]], ["memo", "メモ", "textarea"]],
    tasks: [["name", "タスク（必須）"], ["member", "担当", "member"], ["due", "期限", "date"], ["status", "状態", "select", ["未完了", "完了"]], ["memo", "メモ", "textarea"]],
    events: [["name", "予定（必須）"], ["date", "日付", "date"], ["place", "場所"], ["member", "関係する家族", "member"], ["memo", "メモ・根拠", "textarea"]],
    expenses: [["name", "内容（必須）"], ["date", "日付", "date"], ["amount", "金額（円）", "number"], ["place", "場所"], ["member", "関係する家族", "member"], ["memo", "メモ・根拠", "textarea"]],
    documents: [["name", "ファイル名（必須）"], ["memo", "メモ", "textarea"]],
    proposals: [["name", "提案（必須）"], ["reason", "理由", "textarea"], ["evidence", "根拠となるデータ", "textarea"], ["ai", "使用したAI"], ["decision", "あなたの判断", "select", ["未判断", "採用", "見送り"]], ["progress", "実行状況", "select", ["未着手", "実行中", "完了"]], ["memo", "メモ", "textarea"]],
    places: [["name", "行った場所（必須）"], ["date", "日付", "date"], ["member", "特に楽しんだ人", "member"], ["rating", "感想", "select", ["また行きたい", "ふつう", "もういい"]], ["amount", "かかった金額（円）", "number"], ["memo", "メモ", "textarea"]],
    aiSessions: [["name", "件名（必須）"], ["answer", "内容", "textarea"], ["memo", "メモ", "textarea"]],
    assets: [["name", "名前（必須）"], ["category", "種類", "select", ["住宅", "車", "家電", "保険・契約", "その他"]], ["due", "次の点検・更新日", "date"], ["warranty", "保証の期限", "date"], ["cost", "年間の費用（円）", "number"], ["year", "大きな出費の予定年（西暦）", "number"], ["plan", "予定の金額（円）", "number"], ["memo", "メモ（型番、購入日など）", "textarea"]],
};
let db;
let tab = "home";
let editing = null;
const openDB = () => new Promise((ok, ng) => {
    const r = indexedDB.open("life-pilot", SCHEMA);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s, { keyPath: "id" }));
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
});
const all = (s) => new Promise((ok, ng) => {
    const r = db.transaction(s).objectStore(s).getAll();
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
});
const write = (stores, fn) => new Promise((ok, ng) => {
    const t = db.transaction(stores, "readwrite");
    t.oncomplete = () => ok();
    t.onabort = () => ng(t.error);
    try {
        fn(t);
    }
    catch (e) {
        t.abort();
        ng(e);
    }
});
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => new Date().toLocaleDateString("sv-SE");
function row(s, r, names) {
    const done = r.status === "完了" || r.status === "達成";
    const late = !done && r.due && r.due < today();
    const info = s === "events" ? [r.date, r.place, names.get(r.member)] : s === "assets" ? [r.category, r.due && "次回 " + r.due, r.warranty && "保証 " + r.warranty, r.year && r.year + "年予定", r.cost && "年" + r.cost + "円", r.plan && r.plan + "円"] : s === "expenses" ? [r.date, r.amount && r.amount + "円"] : s === "places" ? [r.date, r.rating] : s === "proposals" ? [r.ai, r.decision, r.progress] : s === "family" ? [r.relation, r.birthday, r.hobbies] : [names.get(r.member), r.due && (late ? "期限超過 " : "期限 ") + r.due];
    const check = s === "tasks" ? `<button data-toggle="${esc(r.id)}" aria-label="完了を切替">${done ? "✓" : "○"}</button>` : "";
    return `<div class="row ${done ? "done" : ""}">${check}<div data-edit="${s}:${esc(r.id)}" role="button" tabindex="0"><b>${esc(r.name)}</b><br><small>${esc(info.filter(Boolean).join("　"))}</small></div></div>`;
}
const list = (s, rs, names, empty) => rs.length ? rs.map(r => row(s, r, names)).join("") : `<p class="empty">${empty}</p>`;
const addButton = (s) => `<button class="primary" data-add="${s}">${LABELS[s]}を追加</button>`;
async function render() {
    const [family, goals, tasks] = await Promise.all([all("family"), all("goals"), all("tasks")]);
    const names = new Map(family.map(f => [f.id, f.name]));
    const byDue = (a, b) => (a.due || "9999").localeCompare(b.due || "9999");
    goals.sort(byDue);
    tasks.sort(byDue);
    $("nav").innerHTML = [["home", "ホーム"], ["family", "家族"], ["plan", "目標"], ["import", "取込"], ["outing", "外出"], ["ai", "AI"], ["settings", "設定"]]
        .map(([k, l]) => `<button data-tab="${k}" ${k === (tab === "council" ? "ai" : tab === "life" ? "home" : tab) ? "aria-current=page" : ""}>${l}</button>`).join("");
    const view = $("view");
    const upcoming = (await all("events")).filter(e => !e.date || e.date >= today()).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
    if (editing)
        return renderForm(family);
    $("title").textContent = tab === "home" ? new Date().toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" }) : { family: "家族", plan: "目標とタスク", import: "ファイル取込み", ai: "AI分析", outing: "お出かけ・旅行", council: "3社協議", life: "生活の見直し", settings: "設定" }[tab];
    if (tab === "home") {
        const md = today().slice(5);
        const births = family.filter(f => f.birthday?.slice(5) === md).map(f => `<p>今日は${esc(f.name)}の誕生日です。</p>`).join("");
        const last = localStore("lp-backup");
        const stale = family.length && (!last || Date.now() - Date.parse(last) > 7 * 864e5);
        view.innerHTML = `<button class="primary" data-tab="life">生活全体の見直し（住宅・車・家計）</button>` + births + (stale ? `<p>バックアップが1週間以上ありません。「設定」から保存してください。</p>` : "")
            + (family.length ? "" : `<p>まず家族を登録しましょう。</p>${addButton("family")}`)
            + `<h2>これからの予定</h2>${list("events", upcoming.slice(0, 5), names, "予定はまだありません。")}${addButton("events")}`
            + `<h2>やること</h2>${list("tasks", tasks.filter(t => t.status !== "完了").slice(0, 5), names, "未完了のタスクはありません。")}${addButton("tasks")}`
            + `<h2>進行中の目標</h2>${list("goals", goals.filter(g => g.status !== "達成"), names, "「目標」から追加できます。")}`;
    }
    else if (tab === "family") {
        view.innerHTML = list("family", family, names, "まだ登録がありません。") + addButton("family");
    }
    else if (tab === "plan") {
        view.innerHTML = `<h2>目標</h2>${list("goals", goals, names, "目標はまだありません。")}${addButton("goals")}<h2>タスク</h2>${list("tasks", tasks, names, "タスクはまだありません。")}${addButton("tasks")}`;
    }
    else if (tab === "council") {
        await renderCouncil(view);
    }
    else if (tab === "life") {
        await renderLife(view);
    }
    else if (tab === "outing") {
        await renderOuting(view);
    }
    else if (tab === "ai") {
        await renderAI(view, family, names);
    }
    else if (tab === "import") {
        await renderImport(view, family, names);
    }
    else {
        view.innerHTML = `<p>データはこの端末の中だけに保存されます。最後のバックアップ：${esc(localStore("lp-backup")?.slice(0, 10) || "なし")}</p>
      <button class="primary" id="export">バックアップを保存</button>
      <h2>MY LIFE OSと連携</h2><p>車の費用・大きな出費・毎月の支出だけを取り込みます。資産・借入・収入・株は読み込みません。</p><label>MY LIFE OSのJSONを選ぶ<input type="file" id="mlos" accept=".json,application/json"></label><h2>復元</h2><label>バックアップから復元（今のデータは置き換わります）<input type="file" id="import" accept=".json,application/json"></label>`;
    }
}
function localStore(k, v) {
    try {
        if (v)
            localStorage.setItem(k, v);
        return localStorage.getItem(k);
    }
    catch {
        return null;
    }
}
async function renderForm(family) {
    const { store, id } = editing;
    const r = (await all(store)).find(x => x.id === id) || {};
    $("title").textContent = LABELS[store] + (id ? "を編集" : "を追加");
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
    $("view").innerHTML = `<form id="form">${FIELDS[store].map(([k, l, type = "text", options]) => {
        const a = `name="${k}"`;
        const input = type === "textarea" ? `<textarea ${a} rows="3">${esc(r[k])}</textarea>`
            : type === "select" ? `<select ${a}>${options.map(o => opt(o, o, r[k])).join("")}</select>`
                : type === "member" ? `<select ${a}>${opt("", "指定なし", "")}${family.map(f => opt(f.id, f.name, r[k])).join("")}</select>`
                    : `<input ${a} type="${type}" value="${esc(r[k])}" ${k === "name" ? "required" : ""}>`;
        return `<label>${l}${input}</label>`;
    }).join("")}<button class="primary">保存する</button></form>
  <button data-cancel>キャンセル</button> ${id ? `<button class="del" data-delete>削除する</button>` : ""}`;
}
async function exportData() {
    const data = {};
    for (const s of STORES)
        data[s] = await all(s);
    const now = new Date().toISOString();
    const file = new File([JSON.stringify({ app: "life-pilot", schemaVersion: SCHEMA, exportedAt: now, data }, null, 2)], `life-pilot-${today()}.json`, { type: "application/json" });
    if (navigator.canShare?.({ files: [file] }))
        await navigator.share({ files: [file] });
    else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
    }
    localStore("lp-backup", now);
    render();
}
async function importData(file) {
    const json = JSON.parse(await file.text());
    if (json.app !== "life-pilot" || !json.data)
        throw new Error("LIFE PILOTのバックアップではありません");
    if (json.schemaVersion > SCHEMA)
        throw new Error("新しい版のバックアップです。アプリを更新してください");
    for (const s of STORES) {
        const rs = json.data[s] ?? [];
        if (!Array.isArray(rs) || rs.some(r => typeof r?.id !== "string"))
            throw new Error("ファイルが壊れています");
    }
    if (!confirm(`${String(json.exportedAt).slice(0, 10)}のバックアップで置き換えますか？`))
        return;
    await write(STORES, t => STORES.forEach(s => {
        const o = t.objectStore(s);
        o.clear();
        (json.data[s] ?? []).forEach((r) => o.put(r));
    }));
    alert("復元しました");
    tab = "home";
    render();
}
const fail = (e) => { if (e?.name !== "AbortError")
    alert("エラー: " + (e?.message || e)); };
document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-tab],[data-add],[data-edit],[data-toggle],[data-cancel],[data-delete],#export");
    if (!el)
        return;
    const d = el.dataset;
    try {
        if (el.id === "export")
            return await exportData();
        if (d.tab) {
            tab = d.tab;
            editing = null;
        }
        else if (d.add)
            editing = { store: d.add };
        else if (d.edit) {
            const [store, id] = d.edit.split(":");
            editing = { store: store, id };
        }
        else if (d.toggle) {
            const r = (await all("tasks")).find(x => x.id === d.toggle);
            r.status = r.status === "完了" ? "未完了" : "完了";
            r.updatedAt = new Date().toISOString();
            await write(["tasks"], t => t.objectStore("tasks").put(r));
        }
        else if (d.delete !== undefined) {
            if (!confirm("削除しますか？元に戻せません。"))
                return;
            const { store, id } = editing;
            await write([store], t => t.objectStore(store).delete(id));
            editing = null;
        }
        else
            editing = null;
        await render();
        scrollTo(0, 0);
    }
    catch (err) {
        fail(err);
    }
});
document.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
        const { store, id } = editing;
        const values = Object.fromEntries(new FormData(e.target));
        if (!values.name.trim())
            return alert("名前を入力してください");
        const old = (await all(store)).find(x => x.id === id);
        const now = new Date().toISOString();
        const newId = id || Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        const rec = { memo: "", ...old, ...values, id: newId, createdAt: old?.createdAt || now, updatedAt: now, source: old?.source || "手入力", memberIds: store === "family" ? [newId] : values.member ? [values.member] : [] };
        await write([store], t => t.objectStore(store).put(rec));
        editing = null;
        await render();
        scrollTo(0, 0);
    }
    catch (err) {
        fail(err);
    }
});
document.addEventListener("change", e => {
    const i = e.target;
    if (i.id === "import" && i.files?.[0])
        importData(i.files[0]).catch(fail).finally(() => (i.value = ""));
});
openDB().then(d => { db = d; navigator.storage?.persist?.(); return render(); }).catch(fail);
if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("sw.js");
