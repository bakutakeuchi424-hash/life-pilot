"use strict";
// お出かけの企画。条件から質問文を作り、AI画面でコピー・回答の保存をする
const OUT_FIELDS = [
    ["date", "行く日（旅行は出発日）", "date"],
    ["length", "期間", "select", ["半日", "日帰り", "1泊2日", "2泊以上"]],
    ["area", "出発する地域（市や駅の名前まで）", "text"],
    ["budget", "予算（家族全員・円）", "number"],
    ["travel", "片道の移動時間", "select", ["30分以内", "1時間以内", "2時間以内", "指定なし"]],
    ["indoor", "屋内・屋外", "select", ["どちらでも", "屋内", "屋外"]],
    ["weather", "天気の予報", "select", ["わからない", "晴れ", "くもり", "雨"]],
    ["wish", "希望（疲れにくく、混雑は避けたい など）", "text"],
];
const outSaved = () => { try {
    return JSON.parse(localStore("lp-outing") || "{}");
}
catch {
    return {};
} };
async function renderOuting(view) {
    const v = outSaved();
    const places = (await all("places")).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    view.innerHTML = `<p>条件を入れると、家族の好みと過去の記録を使った質問文を作ります。天気は天気予報を見て選んでください。</p>`
        + OUT_FIELDS.map(([k, label, type, options]) => `<label>${label}${options
            ? `<select data-out="${k}">${options.map(o => `<option ${o === v[k] ? "selected" : ""}>${o}</option>`).join("")}</select>`
            : `<input type="${type}" data-out="${k}" value="${esc(v[k])}">`}</label>`).join("")
        + `<label>使うAI<select id="outAi">${Object.keys(AI_SITES).map(o => `<option ${o === localStore("lp-ai") ? "selected" : ""}>${o}</option>`).join("")}</select></label>
      <label class="check"><input type="checkbox" id="outMask" checked>家族の名前を伏せる</label><label class="check"><input type="checkbox" id="outMoney">支出の金額を送る</label>
      <button class="primary" id="outBuild">企画の質問文を作る</button>
      <h2>お出かけの記録</h2>${list("places", places, new Map(), "行った場所を記録すると、次の企画に反映されます。")}${addButton("places")}`;
}
async function buildOuting() {
    const v = {};
    document.querySelectorAll("[data-out]").forEach(el => v[el.dataset.out] = el.value);
    localStore("lp-outing", JSON.stringify(v));
    if (!v.date || v.date < today())
        return alert("今日以降の日を選んでください");
    const busy = (await all("events")).filter(e => e.date === v.date).map(e => e.name);
    if (busy.length && !confirm(`この日は予定があります：${busy.join("、")}\nこのまま作りますか？`))
        return;
    const request = `家族の${v.length === "半日" || v.length === "日帰り" ? "お出かけ" : "旅行"}を企画してください。
条件：日付 ${v.date}／期間 ${v.length}／出発地 ${v.area || "不明"}／予算 ${v.budget ? v.budget + "円" : "指定なし"}／片道 ${v.travel}／${v.indoor}／天気 ${v.weather}／希望 ${v.wish || "なし"}
この日の登録済みの予定：${busy.join("、") || "なし"}
家族の好み・苦手・行きたい場所と、過去の感想を反映してください。予算の内訳の目安も理由に書いてください。営業時間・料金・混雑は、確認できていなければ「要確認」と書いてください。`;
    const ai = val("outAi"), maskOn = checked("outMask"), money = checked("outMoney");
    if ((v.length.includes("泊") || Number(v.budget) >= 50000) && confirm("大きな旅行（宿泊か5万円以上）です。3社協議で比べますか？")) {
        councilTopic = request;
        tab = "council";
        await render();
        return scrollTo(0, 0);
    }
    tab = "ai";
    await buildPrompt(ai, "お出かけ企画", ["family", "goals", "events", "places", ...(money ? ["expenses"] : [])], maskOn, request);
    scrollTo(0, 0);
}
document.addEventListener("click", async (e) => {
    if (e.target.id !== "outBuild")
        return;
    try {
        await buildOuting();
    }
    catch (err) {
        fail(err);
    }
});
