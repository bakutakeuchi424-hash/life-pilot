"use strict";
// MY LIFE OSのJSONから、車の費用・大きな出費・毎月の支出だけを取り込む（一方向）
const MLOS_FIXED = ["住居・ローン返済", "水道光熱費", "通信費", "サブスク", "保険料", "教育費1", "教育費2"];
function readMlos(json) {
    if (json?.app !== "mylifeos" || json.version !== 2 || !json.data)
        throw new Error("MY LIFE OSで書き出したJSONではありません");
    const cur = today().slice(0, 7), D = json.data, R = json.auto || {};
    const months = Object.keys(D).filter(m => /^\d{4}-\d{2}$/.test(m) && m <= cur).sort();
    const num = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
    // 残高や固定費は、直近に入力した値が引き継がれる
    const latest = (key, upto = cur) => { const m = months.filter(x => x <= upto && D[x][key] != null).pop(); return m ? D[m][key] : undefined; };
    const names = (prefix) => [...new Set(months.flatMap(m => Object.keys(D[m])).filter(k => k.startsWith(prefix)).map(k => k.slice(2)))];
    const assets = [], expenses = [];
    for (const n of names("c:")) {
        const v = latest("c:" + n);
        if (num(v))
            assets.push({ id: "mlos-car-" + n, name: "車の" + n, category: "車", cost: String(v) });
    }
    for (const n of names("p:")) {
        const v = latest("p:" + n), y = latest("y:" + n);
        if (num(v))
            assets.push({ id: "mlos-plan-" + n, name: n, category: /車/.test(n) ? "車" : /外壁|屋根|給湯|エアコン/.test(n) ? "住宅" : "家電", plan: String(v), year: num(y) ? String(y) : "" });
    }
    for (const m of months.filter(m => Object.keys(D[m]).some(k => k.startsWith("e:"))).slice(-6)) {
        for (const n of names("e:")) {
            if (n === "奨学金" || n === "個人年金")
                continue;
            const lesson = n.startsWith("l_");
            const v = MLOS_FIXED.includes(n) || lesson ? latest("e:" + n, m) : D[m]["e:" + n];
            const label = lesson ? (R.lesson || []).find((l) => l.id === n)?.name : n;
            if (num(v) && label)
                expenses.push({ id: `mlos-exp-${m}-${n}`, name: label, date: m + "-01", amount: String(v) });
        }
        for (const n of ["奨学金", "個人年金"]) {
            const x = R[n];
            if (x && num(x.amt) && m >= x.from && m <= x.to)
                expenses.push({ id: `mlos-exp-${m}-${n}`, name: n, date: m + "-01", amount: String(x.amt) });
        }
    }
    return { assets, expenses };
}
async function linkMlos(file) {
    const { assets, expenses } = readMlos(JSON.parse(await file.text()));
    if (!assets.length && !expenses.length)
        return alert("取り込める項目がありません");
    const sample = assets.slice(0, 8).map(a => "・" + a.name).join("\n");
    if (!confirm(`住宅・車：${assets.length}件\n毎月の支出：${expenses.length}件\n${sample}\n\n取り込みますか？（前に連携した分は置き換わります）`))
        return;
    const old = new Map([...await all("assets"), ...await all("expenses")].map(r => [r.id, r]));
    const now = new Date().toISOString();
    await write(["assets", "expenses"], t => {
        for (const [store, rows] of [["assets", assets], ["expenses", expenses]]) {
            const s = t.objectStore(store), ids = new Set(rows.map(r => r.id));
            for (const id of old.keys())
                if (id.startsWith("mlos-") && !ids.has(id))
                    s.delete(id);
            for (const r of rows)
                s.put({ memberIds: [], memo: store === "expenses" ? "月ごとの金額（日付は便宜上1日）" : "", createdAt: now, ...old.get(r.id), ...r, updatedAt: now, source: "MY LIFE OS" });
        }
    });
    alert("取り込みました");
    tab = "life";
    await render();
    scrollTo(0, 0);
}
document.addEventListener("change", e => {
    const i = e.target;
    if (i.id === "mlos" && i.files?.[0])
        linkMlos(i.files[0]).catch(fail).finally(() => (i.value = ""));
});
