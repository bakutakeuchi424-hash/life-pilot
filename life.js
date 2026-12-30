"use strict";
let findings = [];
const LEVELS = ["高", "中", "低"];
function monthly(expenses) {
    const sum = {};
    for (const e of expenses)
        if (e.date && e.date <= today())
            sum[e.date.slice(0, 7)] = (sum[e.date.slice(0, 7)] || 0) + Number(e.amount || 0);
    return Object.entries(sum).sort().slice(-6);
}
async function check() {
    const [assets, tasks, expenses, places, proposals] = await Promise.all(["assets", "tasks", "expenses", "places", "proposals"].map(s => all(s)));
    const out = [];
    for (const a of assets)
        for (const [key, label] of [["due", "点検・更新"], ["warranty", "保証期限"]]) {
            const d = a[key];
            if (!d || d > dayOffset(90))
                continue;
            if (key === "warranty" && d < today())
                continue;
            out.push({ level: d <= dayOffset(30) ? 0 : 1, title: `${a.name}の${label}${d < today() ? "が過ぎています" : "が近づいています"}`, evidence: `${label}：${d}`, due: d });
        }
    for (const a of assets)
        if (a.year && Number(a.year) <= Number(today().slice(0, 4)) + 1)
            out.push({ level: 1, title: `${a.name}の出費の準備時期です`, evidence: `予定年：${a.year}年${a.plan ? "／予定額：" + a.plan + "円" : ""}`, due: "" });
    const late = tasks.filter(t => t.status !== "完了" && t.due && t.due < today());
    if (late.length)
        out.push({ level: 0, title: `期限を過ぎたタスクが${late.length}件あります`, evidence: late.map(t => t.name).join("、"), due: "" });
    // 今月は途中なので、終わった2か月を比べる
    const past = monthly(expenses).filter(([m]) => m < today().slice(0, 7)).slice(-2);
    if (past.length === 2 && past[1][1] > past[0][1] * 1.2)
        out.push({ level: 1, title: "支出が前の月より2割以上増えています", evidence: past.map(([m, v]) => `${m}：${v}円`).join(" → ") + "（登録した分のみ）", due: "" });
    if (places.length && !places.some(p => p.date >= dayOffset(-60)))
        out.push({ level: 2, title: "最近2か月のお出かけ記録がありません", evidence: "日付のある記録を確認しました", due: "" });
    return { out: out.sort((a, b) => a.level - b.level), tasks, expenses, proposals };
}
async function renderLife(view) {
    const { out, tasks, expenses, proposals } = await check();
    findings = out;
    const has = (name) => tasks.some(t => t.name === name && t.status !== "完了");
    const make = (name, attr) => has(name) ? `<small>タスク登録済み ✓</small>` : `<button ${attr}>タスクにする</button>`;
    const assets = await all("assets");
    const adopted = proposals.filter(p => p.decision === "採用");
    const count = (k, v) => proposals.filter(p => p[k] === v).length;
    view.innerHTML = `<h2>アプリが見つけた注意点</h2>`
        + (out.length ? out.map((f, i) => `<div class="card"><b>【${LEVELS[f.level]}】${esc(f.title)}</b><br><small>根拠：${esc(f.evidence)}</small><br>${make(f.title, `data-task="${i}"`)}</div>`).join("") : `<p class="empty">今のデータでは見つかりません。</p>`)
        + `<h2>AIに全体を分析してもらう</h2><label>使うAI<select id="lifeAi">${Object.keys(AI_SITES).map(o => `<option>${o}</option>`).join("")}</select></label><label class="check"><input type="checkbox" id="lifeMask" checked>家族の名前を伏せる</label><label class="check"><input type="checkbox" id="lifeAssets" checked>住宅・車の情報を送る</label><label class="check"><input type="checkbox" id="lifeMoney">支出の金額を送る</label><button class="primary" id="lifeAsk">分析の質問文を作る</button>
    <h2>住宅・車・持ち物</h2>${list("assets", assets, new Map(), "車検、保険、家電の保証などを登録してください。")}${addButton("assets")}
    <h2>家計（月ごとの登録分）</h2>${monthly(expenses).map(([m, v]) => `<div class="row"><div>${m}</div><b>${v.toLocaleString()}円</b></div>`).join("") || `<p class="empty">まだありません。</p>`}${addButton("expenses")}
    <h2>提案の振り返り</h2><p>採用 ${count("decision", "採用")}件／見送り ${count("decision", "見送り")}件／完了 ${count("progress", "完了")}件</p>`
        + adopted.filter(p => p.progress !== "完了").map(p => `<div class="card">${esc(p.name)}<br>${make(p.name, `data-ptask="${esc(p.id)}"`)}</div>`).join("");
}
async function addTask(name, memo, due) {
    if (!confirm(`タスク「${name}」を追加しますか？`))
        return;
    const now = new Date().toISOString();
    await write(["tasks"], t => t.objectStore("tasks").put({ id: crypto.randomUUID(), createdAt: now, updatedAt: now, source: "生活の見直し", memberIds: [], member: "", name, memo, due, status: "未完了" }));
    await render();
}
document.addEventListener("click", async (e) => {
    const el = e.target;
    try {
        if (el.dataset.task) {
            const f = findings[+el.dataset.task];
            await addTask(f.title, "根拠：" + f.evidence, f.due);
        }
        if (el.dataset.ptask) {
            const p = (await all("proposals")).find(x => x.id === el.dataset.ptask);
            await addTask(p.name, p.reason || "", "");
        }
        if (el.id === "lifeAsk") {
            const ai = val("lifeAi"), mask = checked("lifeMask");
            const { proposals, expenses } = await check();
            const money = checked("lifeMoney");
            const stores = Object.keys(AI_DATA).filter(k => (k !== "expenses" || money) && (k !== "assets" || checked("lifeAssets")));
            const names = (d) => proposals.filter(p => p.decision === d).slice(-10).map(p => p.name).join("、") || "なし";
            const request = `家族の生活全体（予定・家計・住宅・車・持ち物）を横断して、改善点を見つけてください。見出しの先頭に優先度（高・中・低）を付け、優先順に並べてください。家族の満足度を下げない方法を重視してください。
これまで採用した提案：${names("採用")}
見送った提案：${names("見送り")}
月ごとの支出（登録分のみ）：${money ? monthly(expenses).map(([m, v]) => `${m} ${v}円`).join("、") || "不明" : "送らない"}`;
            tab = "ai";
            await buildPrompt(ai, "生活全体の分析", stores, mask, request);
            scrollTo(0, 0);
        }
    }
    catch (err) {
        fail(err);
    }
});
