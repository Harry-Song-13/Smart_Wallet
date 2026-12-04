const CATS = APP.CATS, RULES0 = APP.RULES;
const CAT = Object.fromEntries(CATS.map(c => [c.big, c]));
const SUBRULES = APP.SUBRULES, DEFAULT_SUB = APP.DEFAULT_SUB;
const DATE_BIG = "연애·데이트", CLAIM_BIG = "회사 청구(선결제)", CLAIM_IN = "교통비 지원금 입금";
// 뱅크샐러드 대분류 → 내 분류 (규칙·학습에 안 걸릴 때만 사용)
const BS_MAP = {
  "식비":["식비","외식(혼밥·식당)"], "카페/간식":["카페·간식","커피"], "카페·간식":["카페·간식","커피"],
  "술/유흥":["친구·모임","친구 술자리"], "생활":["생활·살림","생필품"], "온라인쇼핑":["생활·살림",""],
  "패션/쇼핑":["쇼핑·패션",""], "뷰티/미용":["뷰티·관리",""], "교통":["교통","대중교통(교통카드 충전)"],
  "자동차":["교통","주유"], "주거/통신":["고정비(참고)",""], "의료/건강":["건강·운동",""],
  "금융":["금융비용",""], "문화/여가":["취미·여가",""], "여행/숙박":["여행",""], "교육/학습":["자기계발",""],
  "경조/선물":["경조사",""], "반려동물":["기타","기타 지출"]
};
const BS_SUB = {"커피/음료":["카페·간식","커피"],"베이커리":["카페·간식","디저트·베이커리"],"배달":["식비","배달·포장"],
  "편의점":["식비","편의점"],"마트":["식비","장보기·식재료"],"택시":["교통","택시"],"대중교통":["교통","대중교통(교통카드 충전)"],
  "주유":["교통","주유"],"주차":["교통","주차·통행료"],"영화":["취미·여가","영화·공연(개인)"],"게임":["취미·여가","게임 캐시·충전"],
  "숙박":["여행","숙소"],"항공":["여행","항공"],"병원":["건강·운동","병원·진료"],"약국":["건강·운동","약국"],
  "헤어":["뷰티·관리","헤어컷·펌"],"화장품":["뷰티·관리","스킨케어·화장품"],"의류":["쇼핑·패션",""],"신발":["쇼핑·패션","신발"]};

/* ---------------- 상태 ---------------- */
// 개인 숫자는 코드에 없음 → 첫 실행 때 '설정 파일 가져오기'로 채움
const DEFAULT_SETTINGS = {
  configured: false, income: 0, available: 0, startDay: 1, friW: 1.2, wkndW: 1.5, caution: 0.9,
  fixed: [], budgets: {}, rules: []
};
const S = { settings: structuredClone(DEFAULT_SETTINGS), learned: {}, learnedSub: {}, months: {}, view: "home", key: null, filter: "all", pending: null };
const Store = { timers: {} };

const fmt = n => (Math.round(n) || 0).toLocaleString("ko-KR");
const won = n => fmt(n) + "원";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const norm = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
// 학습 키: 괄호·(주)·결제대행 앞머리(KCP* 등)·마지막 '○○점' 단어·공백 제거 → 지점이 달라도 같은 가맹점
function mkey(s){
  let x = String(s || "").replace(/[\(（][^\)）]*[\)）]/g, " ");
  if (x.includes("*")) x = x.slice(x.lastIndexOf("*") + 1);
  x = x.replace(/주식회사/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  const parts = x.split(" ");
  if (parts.length > 1 && /점$/.test(parts[parts.length - 1])) parts.pop();
  return parts.join("");
}
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseD = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };
const toast = msg => { const t = document.getElementById("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), 2600); };

function allTx(){ return Object.values(S.months).flat(); }
function monthOf(d){ return d.slice(0,4) + d.slice(5,7); }
function periodKey(d){ const dt = parseD(d); let y = dt.getFullYear(), m = dt.getMonth(); if (dt.getDate() < S.settings.startDay){ m -= 1; if (m < 0){ m = 11; y -= 1; } } return y*100 + m + 1; }
function periodRange(key){ const y = Math.floor(key/100), m = key%100 - 1; const s = new Date(y, m, S.settings.startDay); const e = new Date(y, m+1, S.settings.startDay - 1); return [s, e]; }
function shiftKey(key, n){ let y = Math.floor(key/100), m = key%100 - 1 + n; y += Math.floor(m/12); m = ((m%12)+12)%12; return y*100 + m + 1; }

/* ---------------- 분류 ---------------- */
function rulesAll(){ return [...RULES0, ...(S.settings.rules || [])]; }
// 대분류가 정해졌는데 소분류가 비었을 때: 이 가맹점에서 같은 대분류로 고른 소분류 → 가맹점+대분류 규칙 → 대분류 기본값
function autoSub(m, big){
  if (!big) return "";
  const k = mkey(m);
  if (S.learnedSub[k + "|" + big]) return S.learnedSub[k + "|" + big];
  let hit = ""; for (const [kw, b, s] of SUBRULES) if (b === big && m.toLowerCase().includes(kw.toLowerCase())) hit = s;
  return hit || DEFAULT_SUB[big] || "";
}
function classify(tx){
  const c = classify0(tx);
  if (c.big && !c.sub) c.sub = autoSub(tx.m, c.big);
  return c;
}
function classify0(tx){
  const L = S.learned[mkey(tx.m)];
  if (L) return { big: L[0], sub: L[1], src: "학습" };
  let hit = null;
  for (const [kw, b, s] of rulesAll()) if (kw && tx.m.toLowerCase().includes(kw.toLowerCase())) hit = [b, s];
  if (hit && CAT[hit[0]]) return { big: hit[0], sub: hit[1], src: "규칙" };
  if (tx.bt === "수입") return { big: "수입", sub: "기타 수입", src: "뱅샐" };
  if (tx.bt === "이체") return { big: "저축·이체", sub: "내 계좌 간 이체·페이 충전", src: "뱅샐" };
  const bs = BS_SUB[tx.bsSub] || BS_MAP[tx.bsBig];
  if (bs) return { big: bs[0], sub: bs[1], src: "뱅샐" };
  return { big: "", sub: "", src: "미분류" };
}
function eff(tx){ // 데이트 전환 적용된 최종 분류
  let big = tx.big, sub = tx.sub;
  const t = CAT[big]?.type;
  if (tx.date && big !== DATE_BIG && (t === "지출" || t === "청구" || !big)){
    const m = CAT[big]?.subs.find(x => x.n === sub)?.d;
    sub = m || "기타 데이트 지출"; big = DATE_BIG;
  }
  return { big, sub, type: big ? (CAT[big]?.type || "지출") : "지출" };
}
function counted(tx){ const e = eff(tx); return e.type === "지출" && !tx.ex && (CAT[e.big]?.inLimit ?? true) ? tx.a : 0; }
function needsFix(tx){ return !tx.big || !tx.sub; }

/* ---------------- 계산 ---------------- */
function plan(){
  const st = S.settings;
  const fixC = st.fixed.filter(f => f.kind === "소비").reduce((a, f) => a + (+f.amt || 0), 0);
  const fixS = st.fixed.filter(f => f.kind === "저축").reduce((a, f) => a + (+f.amt || 0), 0);
  const calc = st.income - fixC - fixS;
  const limit = st.available > 0 ? Math.min(calc, st.available) : calc;
  return { fixC, fixS, calc, limit };
}
function weight(d){ const w = d.getDay(); return (w === 0 || w === 6) ? S.settings.wkndW : w === 5 ? S.settings.friW : 1; }
function periodStats(key){
  const [s, e] = periodRange(key); const { limit } = plan();
  const txs = allTx().filter(t => periodKey(t.d) === key);
  const days = []; for (let d = new Date(s); d <= e; d.setDate(d.getDate()+1)) days.push(new Date(d));
  const W = days.reduce((a, d) => a + weight(d), 0);
  const todayS = ymd(new Date());
  let cum = 0, cumT = 0;
  const rows = days.map(d => {
    const ds = ymd(d), w = weight(d), lim = limit * w / W;
    const used = txs.filter(t => t.d === ds).reduce((a, t) => a + counted(t), 0);
    const dateAmt = txs.filter(t => t.d === ds && eff(t).big === DATE_BIG).reduce((a, t) => a + t.a, 0);
    cum += used; cumT += lim;
    const past = ds <= todayS;
    let st = "";
    if (past){ st = cum > limit ? "over" : cum > cumT ? "pace" : used > lim ? "day" : cum > cumT * S.settings.caution ? "caution" : "ok"; }
    return { ds, d, w, lim, used, cum, cumT, dateAmt, st, past, today: ds === todayS };
  });
  rows.forEach((r, i) => { const rest = rows.slice(i+1); const rw = rest.reduce((a, x) => a + x.w, 0); r.next = rest.length ? Math.max(0, limit - r.cum) * rest[0].w / rw : null; });
  const ref = [...rows].reverse().find(r => r.past);
  const used = txs.reduce((a, t) => a + counted(t), 0);
  const target = ref ? ref.cumT : 0;
  const remainDays = rows.filter(r => !r.past).length;
  let status = "ok";
  if (used > limit) status = "over"; else if (used > target) status = "pace"; else if (used > target * S.settings.caution) status = "caution";
  return { s, e, txs, rows, used, limit, target, remainDays, status, forecast: target > 0 ? used / target * limit : used };
}
function sumBy(txs, fn){ const m = {}; for (const t of txs){ const k = fn(t); if (k == null) continue; m[k] = (m[k] || 0) + t.a; } return m; }

/* ---------------- 저장 ---------------- */
const LS = "hb-pwa:";
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(LS + k)); }catch(e){ return null; } }
function lsSet(k, v){ try{ localStorage.setItem(LS + k, JSON.stringify(v)); return true; }catch(e){ toast("저장 공간이 부족해요. 백업 후 오래된 내역을 지워 주세요."); return false; } }
function loadAll(){
  const st = lsGet("settings"); if (st) S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...st };
  const lr = lsGet("learned") || {}; S.learned = lr.map || {}; S.learnedSub = lr.sub || {};
  for (const k of lsGet("monthKeys") || []){ const v = lsGet("tx-" + k); S.months[k] = Array.isArray(v) ? v : (v?.items || []); }
}
function body(docId){
  if (docId === "settings") return structuredClone(S.settings);
  if (docId === "learned") return { map: structuredClone(S.learned), sub: structuredClone(S.learnedSub) };
  return S.months[docId.slice(3)] || [];
}
function save(docId){
  clearTimeout(Store.timers[docId]);
  Store.timers[docId] = setTimeout(() => { lsSet(docId, body(docId)); lsSet("monthKeys", Object.keys(S.months)); }, 300);
}
function saveMonths(keys){ for (const k of new Set(keys)) save("tx-" + k); }

/* ---------------- 뱅샐 엑셀 파싱 ---------------- */
function excelDate(v){
  if (v instanceof Date) return ymd(v);
  if (typeof v === "number"){ const d = XLSX.SSF.parse_date_code(v); return `${d.y}-${pad(d.m)}-${pad(d.d)}`; }
  const m = String(v || "").match(/(\d{4})[.\-\/년 ]\s*(\d{1,2})[.\-\/월 ]\s*(\d{1,2})/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
}
function excelTime(v){
  if (v instanceof Date) return `${pad(v.getHours())}:${pad(v.getMinutes())}`;
  if (typeof v === "number"){ const t = Math.round((v % 1) * 1440); return `${pad(Math.floor(t/60))}:${pad(t%60)}`; }
  const m = String(v || "").match(/(\d{1,2}):(\d{2})/); return m ? `${pad(m[1])}:${m[2]}` : "";
}
function parseWorkbook(buf){
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  const names = [...wb.SheetNames].sort((a, b) => (/가계부|내역/.test(b) ? 1 : 0) - (/가계부|내역/.test(a) ? 1 : 0));
  for (const name of names){
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
    const hi = rows.findIndex(r => r.some(c => String(c).trim() === "날짜") && r.some(c => /금액/.test(String(c))));
    if (hi < 0) continue;
    const H = rows[hi].map(c => String(c).trim());
    const col = (...ks) => H.findIndex(h => ks.some(k => h === k || h.includes(k)));
    const ci = { d: col("날짜"), t: col("시간"), ty: col("타입", "구분", "유형"), big: col("대분류"), sub: col("소분류"),
                 m: col("내용", "가맹점", "적요", "사용처"), a: col("금액"), pay: col("결제수단", "결제 수단", "계좌"), memo: col("메모") };
    const out = [];
    for (const r of rows.slice(hi + 1)){
      const d = excelDate(r[ci.d]); if (!d) continue;
      let raw = r[ci.a]; raw = typeof raw === "number" ? raw : Number(String(raw).replace(/[^\d.\-]/g, "")); if (!raw) continue;
      const ty = String(r[ci.ty] ?? "").trim();
      let bt = /수입/.test(ty) ? "수입" : /이체/.test(ty) ? "이체" : /지출/.test(ty) ? "지출" : (raw > 0 ? "수입" : "지출");
      let a = bt === "지출" ? -raw : bt === "수입" ? raw : Math.abs(raw);
      out.push({ d, t: ci.t >= 0 ? excelTime(r[ci.t]) : "", m: String(r[ci.m] ?? "").trim() || "(내용 없음)", a, bt,
                 pay: ci.pay >= 0 ? String(r[ci.pay] ?? "").trim() : "", memo: ci.memo >= 0 ? String(r[ci.memo] ?? "").trim() : "",
                 bsBig: ci.big >= 0 ? String(r[ci.big] ?? "").trim() : "", bsSub: ci.sub >= 0 ? String(r[ci.sub] ?? "").trim() : "" });
    }
    return { sheet: name, rows: out };
  }
  throw new Error("‘날짜’와 ‘금액’ 머리글이 있는 시트를 찾지 못했어요. 뱅크샐러드 > 설정 > 데이터 내보내기로 받은 엑셀인지 확인해 주세요.");
}
const keyOf = t => [t.d, t.t, norm(t.m), Math.round(t.a), t.bt].join("|");
function prepareImport(rows){
  const exist = new Set(allTx().map(t => t.k));
  const fresh = [], dup = [];
  for (const r of rows){
    const k = keyOf(r);
    if (exist.has(k)){ dup.push(r); continue; }
    exist.add(k);
    const c = classify(r);
    if (r.bt === "수입" && CAT[c.big]?.type === "지출") r.a = -Math.abs(r.a); // 지출 분류로 들어온 입금 = 환불·정산
    fresh.push({ id: crypto.randomUUID?.() || String(Math.random()).slice(2), k, ...r, big: c.big, sub: c.sub, src: c.src, date: false, ex: false });
  }
  return { fresh, dup };
}
function commitImport(list){
  const touched = [];
  for (const t of list){ const mk = monthOf(t.d); (S.months[mk] ||= []).push(t); touched.push(mk); }
  for (const mk of touched) S.months[mk].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
  saveMonths(touched);
}

/* ---------------- 파일 내보내기·백업 ---------------- */
function downloadFile(name, text, type){
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
function backupJson(){ return JSON.stringify({ kind: "gagyebu-backup", version: 1, savedAt: new Date().toISOString(), settings: S.settings, learned: S.learned, learnedSub: S.learnedSub, months: S.months }); }
function applyFile(obj){
  if (obj?.kind === "gagyebu-backup"){
    S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...obj.settings, configured: true };
    S.learned = obj.learned || {}; S.learnedSub = obj.learnedSub || {}; S.months = obj.months || {};
    save("settings"); save("learned"); saveMonths(Object.keys(S.months));
    return `백업을 복원했어요 · 내역 ${Object.values(S.months).flat().length}건`;
  }
  if (obj?.kind === "gagyebu-settings"){
    const { kind, version, ...rest } = obj;
    S.settings = { ...S.settings, ...rest, configured: true };
    save("settings");
    return `설정을 불러왔어요 · 고정비 ${S.settings.fixed.length}개 · 월 한도 ${fmt(plan().limit)}원`;
  }
  throw new Error("가계부 설정 파일이나 백업 파일이 아니에요.");
}
async function readJsonFile(file){ return JSON.parse(await file.text()); }

/* ---------------- 공통 UI ---------------- */
const $ = s => document.querySelector(s);
const M = () => $("#main");
function statusInfo(st){
  return { ok: ["s-ok", "안전 — 목표 페이스 안쪽"], caution: ["s-warn", "주의 — 누적 목표의 " + Math.round(S.settings.caution*100) + "% 넘음"],
           pace: ["s-bad", "목표 초과 페이스 — 이대로면 이번 달 한도 초과"], over: ["s-bad", "이번 달 한도 초과"] }[st];
}
function chips(t){
  const e = eff(t); const c = [];
  if (!t.big) c.push(`<span class="chip c-un">미분류</span>`);
  else c.push(`<span class="chip ${e.big === DATE_BIG ? "c-date" : e.type === "청구" ? "c-claim" : e.type === "수입" ? "c-in" : ""}">${esc(e.big)}${e.sub ? " · " + esc(e.sub) : ""}</span>`);
  if (t.big && !t.sub) c.push(`<span class="chip c-un">소분류 선택</span>`);
  if (t.date) c.push(`<span class="chip c-date">데이트</span>`);
  if (t.ex) c.push(`<span class="chip c-ex">한도 제외</span>`);
  if (t.src === "학습" || t.src === "규칙") c.push(`<span class="chip c-learn">${t.src}</span>`);
  if (t.pay) c.push(`<span>${esc(t.pay)}</span>`);
  if (t.memo) c.push(`<span>${esc(t.memo)}</span>`);
  return c.join("");
}
function amtCls(t){ const e = eff(t); return e.type === "수입" ? "pos" : ""; }
function txButton(t){
  const e = eff(t);
  const sign = e.type === "수입" ? "+" : t.a < 0 ? "" : "";
  return `<button class="tx" data-id="${t.id}"><span class="m">${esc(t.m)}</span><span class="a n ${amtCls(t)}">${sign}${fmt(e.type === "수입" ? t.a : t.a)}</span><span class="c">${chips(t)}</span></button>`;
}
function bindTx(root){ root.querySelectorAll(".tx").forEach(b => b.onclick = () => openEdit(b.dataset.id)); }

/* ---------------- 홈 ---------------- */
function renderHome(){
  const P = periodStats(S.key), pl = plan();
  const [cls, label] = statusInfo(P.status);
  const pct = P.limit > 0 ? Math.min(100, P.used / P.limit * 100) : 0;
  const tpct = P.limit > 0 ? Math.min(100, P.target / P.limit * 100) : 0;
  const txs = P.txs;
  const inc = txs.filter(t => eff(t).type === "수입").reduce((a, t) => a + t.a, 0);
  const spendAll = txs.filter(t => eff(t).type === "지출").reduce((a, t) => a + t.a, 0);
  const all = allTx();
  const claimPaid = all.filter(t => eff(t).type === "청구" && t.sub !== CLAIM_IN).reduce((a, t) => a + t.a, 0);
  const claimIn = all.filter(t => t.big === CLAIM_BIG && t.sub === CLAIM_IN).reduce((a, t) => a + Math.abs(t.a), 0);
  const owed = claimPaid - claimIn;
  const claimNow = txs.filter(t => eff(t).type === "청구" && t.sub !== CLAIM_IN).reduce((a, t) => a + t.a, 0);
  const prevTx = all.filter(t => periodKey(t.d) === shiftKey(S.key, -1));
  const claimPrev = prevTx.filter(t => eff(t).type === "청구" && t.sub !== CLAIM_IN).reduce((a, t) => a + t.a, 0);
  const dateT = txs.filter(t => eff(t).big === DATE_BIG);
  const dateSum = dateT.reduce((a, t) => a + t.a, 0);
  const dateDays = new Set(dateT.map(t => t.d)).size;
  const dateBud = S.settings.budgets[DATE_BIG] || 0;
  const fix = txs.filter(needsFix).length;
  const bigSpend = sumBy(txs.filter(t => counted(t) !== 0), t => eff(t).big);
  const prevBig = sumBy(prevTx.filter(t => counted(t) !== 0), t => eff(t).big);
  const spendCats = CATS.filter(c => c.type === "지출" && c.inLimit);
  const subSpend = sumBy(txs.filter(t => eff(t).type === "지출"), t => eff(t).big + " · " + (eff(t).sub || "소분류 없음"));
  const top = Object.entries(subSpend).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const datePrev = prevTx.filter(t => eff(t).big === DATE_BIG).reduce((a, t) => a + t.a, 0);
  const net = inc - spendAll - pl.fixC;

  M().innerHTML = (S.settings.configured ? "" : `
  <section class="card" style="border-color:var(--accent)">
    <h2 style="color:var(--accent)">처음 설정</h2>
    <p class="small">받아 둔 <strong>설정 파일(.json)</strong>을 한 번 넣으면 월급·고정비·예산이 한꺼번에 들어가요. 백업 파일을 넣으면 내역까지 복원돼요.</p>
    <div class="row"><label class="btn primary" for="setupFile" style="color:inherit;width:auto">설정·백업 파일 넣기<input id="setupFile" type="file" accept=".json,application/json" class="hidden"></label>
    <button id="setupManual">직접 입력할게요</button></div>
  </section>`) + `
  <section class="card hero">
    <div class="status ${cls}"><span class="dot"></span><span>${label}</span></div>
    <div class="row"><div><div class="muted small">이번 달 한도 반영 지출</div><div class="big n">${fmt(P.used)}<span class="muted" style="font-size:16px"> / ${fmt(P.limit)}</span></div></div></div>
    <div class="meter" title="막대: 사용액, 세로선: 오늘까지 목표"><i style="width:${pct}%;background:${P.status === "ok" ? "var(--accent)" : P.status === "caution" ? "var(--warn)" : "var(--bad)"}"></i><b style="left:${tpct}%"></b></div>
    <dl class="kv">
      <div><dt>남은 한도</dt><dd class="n ${P.limit - P.used < 0 ? "neg" : ""}">${fmt(P.limit - P.used)}</dd></div>
      <div><dt>오늘까지 목표 누적</dt><dd class="n">${fmt(P.target)}</dd></div>
      <div><dt>페이스 여유(+)/초과(−)</dt><dd class="n ${P.target - P.used < 0 ? "neg" : "pos"}">${fmt(P.target - P.used)}</dd></div>
      <div><dt>내일부터 하루 가용</dt><dd class="n">${P.remainDays ? fmt(Math.max(0, P.limit - P.used) / P.remainDays) : "-"}</dd></div>
      <div><dt>이대로면 월말 예상</dt><dd class="n ${P.forecast > P.limit ? "neg" : ""}">${fmt(P.forecast)}</dd></div>
      <div><dt>분류 확인 필요</dt><dd>${fix ? `<button id="goFix" class="chip c-un" style="border:0;cursor:pointer">${fix}건 정리하기</button>` : `<span class="muted">없음</span>`}</dd></div>
    </dl>
  </section>

  <section class="card">
    <h2>현금흐름 · 회사 청구</h2>
    <dl class="kv">
      <div><dt>수입 (기록)</dt><dd class="n pos">${fmt(inc)}</dd></div>
      <div><dt>지출 전체</dt><dd class="n">${fmt(spendAll)}</dd></div>
      <div><dt>고정비(소비)</dt><dd class="n">${fmt(pl.fixC)}</dd></div>
      <div><dt>순현금흐름</dt><dd class="n ${net < 0 ? "neg" : ""}">${inc ? fmt(net) : "-"}</dd></div>
      <div><dt>저축 목표 대비</dt><dd class="n ${net - pl.fixS < 0 ? "neg" : "pos"}">${inc ? fmt(net - pl.fixS) : "-"}</dd></div>
      <div><dt>이번 달 회사 선결제</dt><dd class="n">${fmt(claimNow)}</dd></div>
      <div><dt>회사에서 받을 돈(누적)</dt><dd class="n ${owed > claimNow + claimPrev + 1 ? "neg" : ""}">${fmt(owed)}</dd></div>
    </dl>
    ${owed > claimNow + claimPrev + 1 ? `<p class="note" style="color:var(--bad)">받을 돈이 이번 달+지난달 결제액보다 많아요. 청구를 빠뜨린 달이 있는지 확인하세요.</p>` : ""}
  </section>

  <section class="card">
    <h2>데이트</h2>
    <dl class="kv">
      <div><dt>데이트 지출</dt><dd class="n">${fmt(dateSum)}</dd></div>
      <div><dt>데이트한 날</dt><dd class="n">${dateDays}일</dd></div>
      <div><dt>1일 평균</dt><dd class="n">${dateDays ? fmt(dateSum / dateDays) : "-"}</dd></div>
      <div><dt>예산 사용률</dt><dd class="n ${dateBud && dateSum > dateBud ? "neg" : ""}">${dateBud ? Math.round(dateSum / dateBud * 100) + "%" : "-"}</dd></div>
      <div><dt>전월</dt><dd class="n">${fmt(datePrev)}</dd></div>
      <div><dt>전월 대비</dt><dd class="n ${dateSum - datePrev > 0 ? "neg" : "pos"}">${fmt(dateSum - datePrev)}</dd></div>
    </dl>
  </section>

  <section class="card">
    <h2>대분류 예산 vs 사용 (한도 반영분)</h2>
    <div class="budget">
      ${spendCats.map(c => { const u = bigSpend[c.big] || 0, b = +S.settings.budgets[c.big] || 0, p = b ? u / b : 0;
        if (!u && !b) return "";
        return `<div class="brow ${b && u > b ? "over" : b && p >= S.settings.caution ? "warn" : ""}"><span class="lab">${esc(c.big)}</span>
        <div class="meter"><i style="width:${Math.min(100, p * 100)}%"></i></div>
        <span class="n small" style="text-align:right">${fmt(u)} / ${fmt(b)}${prevBig[c.big] ? `<br><span class="muted">전월 ${fmt(prevBig[c.big])}</span>` : ""}</span></div>`; }).join("")}
    </div>
  </section>

  <section class="card">
    <h2>많이 쓴 소분류 TOP 5</h2>
    ${top.length ? `<table><tbody>${top.map(([k, v], i) => `<tr><td>${i+1}. ${esc(k)}</td><td class="n">${fmt(v)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted small">이 달 내역이 아직 없어요. ‘뱅샐 가져오기’ 탭에서 엑셀을 넣어 주세요.</p>`}
  </section>`;
  $("#goFix")?.addEventListener("click", () => { S.filter = "fix"; go("list"); });
  $("#setupFile")?.addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; try{ toast(applyFile(await readJsonFile(f))); render(); }catch(err){ toast(err.message || "파일을 읽지 못했어요"); } });
  $("#setupManual")?.addEventListener("click", () => { S.settings.configured = true; save("settings"); go("settings"); });
}

/* ---------------- 달력·일별 ---------------- */
function renderCal(){
  const P = periodStats(S.key);
  const first = P.rows[0].d; const lead = first.getDay();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<div class="d out"></div>`);
  for (const r of P.rows){
    const cls = [r.st === "pace" || r.st === "over" ? "pace" : r.st === "caution" ? "caution" : "", r.st === "day" || (r.past && r.used > r.lim) ? "dayover" : "", r.today ? "today" : ""].join(" ");
    cells.push(`<div class="d ${cls}" title="${r.ds}"><span class="dn">${r.d.getDate()}${r.dateAmt ? ' <span style="color:var(--pink)">♥</span>' : ""}</span><span class="sp">${r.used ? fmt(r.used) : r.past ? "0" : ""}</span><span class="lm">${fmt(r.lim)}</span></div>`);
  }
  const W = 640, H = 170, maxY = Math.max(P.limit, ...P.rows.map(r => r.cum)) * 1.05 || 1;
  const x = i => 34 + i * (W - 44) / Math.max(1, P.rows.length - 1), y = v => H - 22 - v / maxY * (H - 34);
  const tgt = P.rows.map((r, i) => `${x(i)},${y(r.cumT)}`).join(" ");
  const pastRows = P.rows.filter(r => r.past);
  const used = pastRows.map((r, i) => `${x(i)},${y(r.cum)}`).join(" ");
  const last = pastRows[pastRows.length - 1];
  const ticks = [0, .5, 1].map(f => f * P.limit);
  const stText = { over: "⛔ 월 한도 초과", pace: "목표 초과 페이스", day: "오늘 한도 초과", caution: "주의", ok: "안전", "": "" };
  M().innerHTML = `
  <section class="card">
    <h2>${ymd(P.s)} ~ ${ymd(P.e)} · 칸: 사용액 / 그날 한도</h2>
    <div class="cal">${["일","월","화","수","목","금","토"].map(d => `<div class="h">${d}</div>`).join("")}${cells.join("")}</div>
    <div class="legend" style="margin-top:10px">
      <span style="--c:var(--bad-soft);">누적이 목표 초과(빨강)</span><span style="--c:var(--warn-soft)">주의</span>
      <span style="--c:var(--orange)">그날 한도 초과(주황 숫자)</span><span style="--c:var(--pink)">♥ 데이트한 날</span>
    </div>
  </section>
  <section class="card">
    <h2>누적 사용 vs 누적 목표</h2>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="누적 사용과 목표 그래프">
      ${ticks.map(v => `<line x1="34" x2="${W-10}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="30" y="${y(v)+3}" text-anchor="end">${Math.round(v/10000)}만</text>`).join("")}
      <line x1="34" x2="${W-10}" y1="${y(P.limit)}" y2="${y(P.limit)}" stroke="var(--bad)" stroke-dasharray="3 3"/>
      <polyline points="${tgt}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
      ${used ? `<polyline points="${used}" fill="none" stroke="${P.status === "ok" || P.status === "caution" ? "var(--accent)" : "var(--bad)"}" stroke-width="2.5"/>` : ""}
      ${last ? `<circle cx="${x(pastRows.length-1)}" cy="${y(last.cum)}" r="4" fill="${P.status === "ok" || P.status === "caution" ? "var(--accent)" : "var(--bad)"}"/>` : ""}
      <text x="${x(0)}" y="${H-6}">${P.rows[0].d.getMonth()+1}/${P.rows[0].d.getDate()}</text>
      <text x="${x(P.rows.length-1)}" y="${H-6}" text-anchor="end">${P.e.getMonth()+1}/${P.e.getDate()}</text>
    </svg>
    <div class="legend"><span style="--c:var(--accent)">누적 사용</span><span style="--c:var(--muted)">누적 목표(점선)</span><span style="--c:var(--bad)">월 한도</span></div>
  </section>
  <section class="card">
    <h2>일별 표</h2>
    <div class="scroll"><table>
      <thead><tr><th>날짜</th><th>한도</th><th>사용</th><th>누적</th><th>누적 목표</th><th>여유</th><th>다음날 권장</th><th>상태</th></tr></thead>
      <tbody>${P.rows.map(r => `<tr class="${r.st === "pace" || r.st === "over" ? "pace" : r.st === "caution" ? "caution" : ""}">
        <td>${r.d.getMonth()+1}/${r.d.getDate()} ${"일월화수목금토"[r.d.getDay()]}</td><td class="n">${fmt(r.lim)}</td>
        <td class="n" style="${r.past && r.used > r.lim ? "color:var(--orange);font-weight:700" : ""}">${r.past ? fmt(r.used) : ""}</td>
        <td class="n">${r.past ? fmt(r.cum) : ""}</td><td class="n">${fmt(r.cumT)}</td>
        <td class="n">${r.past ? fmt(r.cumT - r.cum) : ""}</td><td class="n">${r.past && r.next != null ? fmt(r.next) : ""}</td><td>${stText[r.st]}</td></tr>`).join("")}</tbody>
    </table></div>
  </section>`;
}

/* ---------------- 내역 ---------------- */
function renderList(){
  const P = periodStats(S.key);
  let txs = [...P.txs].sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t));
  if (S.filter === "fix") txs = txs.filter(needsFix);
  else if (S.filter === "date") txs = txs.filter(t => eff(t).big === DATE_BIG);
  else if (S.filter === "claim") txs = txs.filter(t => eff(t).type === "청구");
  const byDay = {}; txs.forEach(t => (byDay[t.d] ||= []).push(t));
  const fixN = P.txs.filter(needsFix).length;
  M().innerHTML = `
  <section class="card">
    <div class="row">
      <select id="flt" aria-label="보기 필터" style="width:auto">
        <option value="all">전체 ${P.txs.length}건</option><option value="fix">분류 필요 ${fixN}건</option>
        <option value="date">데이트</option><option value="claim">회사 청구</option>
      </select>
      <span class="spacer"></span>
      <button id="addTx" class="primary">+ 직접 추가</button>
    </div>
    <div class="list">${Object.entries(byDay).map(([d, list]) => `<div class="dayhead"><span>${d.slice(5).replace("-", "/")} ${"일월화수목금토"[parseD(d).getDay()]}</span><span class="n">${fmt(list.reduce((a, t) => a + counted(t), 0))}</span></div>${list.map(txButton).join("")}`).join("") || `<p class="muted small">표시할 내역이 없어요.</p>`}</div>
  </section>`;
  $("#flt").value = S.filter; $("#flt").onchange = e => { S.filter = e.target.value; renderList(); };
  $("#addTx").onclick = () => openEdit(null);
  bindTx(M());
}

/* ---------------- 편집 대화상자 ---------------- */
function subOptions(big, cur){
  const subs = CAT[big]?.subs || [];
  return `<option value="">소분류 선택</option>` + subs.map(s => `<option ${s.n === cur ? "selected" : ""}>${esc(s.n)}</option>`).join("");
}
function openEdit(id){
  const isNew = !id;
  const t = isNew ? { id: crypto.randomUUID?.() || String(Math.random()).slice(2), d: ymd(new Date()), t: "", m: "", a: 0, bt: "지출", pay: "", memo: "", big: "", sub: "", src: "수동", date: false, ex: false } : allTx().find(x => x.id === id);
  if (!t) return;
  const f = $("#dlgForm");
  f.innerHTML = `
    <div class="row"><strong>${isNew ? "내역 추가" : "내역 수정"}</strong><span class="spacer"></span>${t.src && !isNew ? `<span class="chip">${esc(t.src)}${t.bsBig ? " · 뱅샐 " + esc(t.bsBig) : ""}</span>` : ""}</div>
    <div class="grid2">
      <label for="eD">날짜<input id="eD" type="date" value="${t.d}" required></label>
      <label for="eA">금액 (환불·정산은 −)<input id="eA" type="number" inputmode="numeric" value="${t.a || ""}" required></label>
    </div>
    <label for="eM">내용(가맹점)<input id="eM" value="${esc(t.m)}" required></label>
    <div class="grid2">
      <label for="eB">대분류<select id="eB"><option value="">대분류 선택</option>${CATS.map(c => `<option ${c.big === t.big ? "selected" : ""}>${esc(c.big)}</option>`).join("")}</select></label>
      <label for="eS">소분류<select id="eS">${subOptions(t.big, t.sub)}</select></label>
    </div>
    <div class="row">
      <label class="toggle" for="eDate"><input id="eDate" type="checkbox" ${t.date ? "checked" : ""}>여자친구와 (데이트로 전환)</label>
      <label class="toggle" for="eEx"><input id="eEx" type="checkbox" ${t.ex ? "checked" : ""}>이번 달 한도에서 제외</label>
    </div>
    <label for="eMemo">메모<input id="eMemo" value="${esc(t.memo)}"></label>
    <label class="toggle" for="eLearn"><input id="eLearn" type="checkbox" checked>이 가맹점(지점 무관)은 다음부터 이렇게 분류 (학습)</label>
    <p class="note" id="eHint"></p>
    <div class="row">${isNew ? "" : `<button type="button" id="eDel" class="danger">삭제</button>`}<span class="spacer"></span><button type="button" id="eCancel">취소</button><button type="submit" class="primary">저장</button></div>`;
  const hint = () => {
    const b = $("#eB").value, wasClaim = t.big === CLAIM_BIG;
    const toPersonal = wasClaim && b && b !== CLAIM_BIG;
    if (toPersonal) $("#eLearn").checked = false;
    $("#eHint").textContent = toPersonal ? "회사 청구였던 내역을 개인으로 바꿀 때는 학습을 껐어요. 켜 두면 이 가맹점의 다음 결제도 전부 개인으로 잡혀요."
      : b === CLAIM_BIG ? "회사 청구: 내 한도에서 빠지고 ‘받을 돈’으로 쌓여요. 지원금이 들어오면 소분류 ‘교통비 지원금 입금’으로 넣으세요."
      : b === "수입" ? "수입은 금액을 양수로. 한도에는 영향이 없고 현금흐름에만 반영돼요."
      : "대분류만 고르면 소분류는 자동으로 채워져요(쿠팡·편의점 등). 돌려받은 돈은 같은 분류로 금액을 −로.";
  };
  $("#eB").onchange = () => { const b = $("#eB").value; $("#eS").innerHTML = subOptions(b, autoSub($("#eM").value, b)); hint(); };
  hint();
  $("#eCancel").onclick = () => $("#dlg").close();
  $("#eDel")?.addEventListener("click", () => {
    const mk = monthOf(t.d); S.months[mk] = (S.months[mk] || []).filter(x => x.id !== t.id); saveMonths([mk]); $("#dlg").close(); toast("삭제했어요"); render();
  });
  f.onsubmit = ev => {
    ev.preventDefault();
    const oldMk = isNew ? null : monthOf(t.d);
    const nt = { ...t, d: $("#eD").value, a: Number($("#eA").value), m: $("#eM").value.trim(), big: $("#eB").value, sub: $("#eS").value,
                 date: $("#eDate").checked, ex: $("#eEx").checked, memo: $("#eMemo").value.trim() };
    if (!nt.d || !nt.m || !nt.a){ toast("날짜·내용·금액을 입력해 주세요"); return; }
    if (CAT[nt.big]?.type === "수입") nt.bt = "수입";
    const changedCat = isNew || nt.big !== t.big || nt.sub !== t.sub;
    if (changedCat) nt.src = "수동";
    if (isNew) nt.k = keyOf(nt) + "|m";
    const touched = [];
    if (oldMk){ S.months[oldMk] = S.months[oldMk].filter(x => x.id !== t.id); touched.push(oldMk); }
    const mk = monthOf(nt.d); (S.months[mk] ||= []).push(nt); S.months[mk].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t)); touched.push(mk);
    let applied = 0;
    if ($("#eLearn").checked && nt.big && changedCat){
      const key = mkey(nt.m);
      S.learned[key] = [nt.big, nt.sub]; if (nt.sub) S.learnedSub[key + "|" + nt.big] = nt.sub; save("learned");
      for (const [k, list] of Object.entries(S.months)) for (const x of list){
        if (x.id !== nt.id && mkey(x.m) === key && x.src !== "수동" && (x.big !== nt.big || x.sub !== nt.sub)){ x.big = nt.big; x.sub = nt.sub; x.src = "학습"; applied++; touched.push(k); }
      }
    }
    saveMonths(touched); $("#dlg").close();
    toast(applied ? `저장했어요 · 같은 내용 ${applied}건도 같이 분류` : "저장했어요"); render();
  };
  $("#dlg").showModal();
}

/* ---------------- 가져오기 ---------------- */
function renderImport(){
  const p = S.pending;
  M().innerHTML = `
  <section class="card">
    <h2>뱅크샐러드 엑셀 넣기</h2>
    <div class="drop" id="drop">
      <strong>엑셀 파일을 여기에 놓거나 선택하세요</strong>
      <span class="muted small">뱅크샐러드 앱 → 설정 → 데이터 내보내기 → 파일로 받기 (메일로 온 .xlsx)<br>비밀번호가 걸려 있으면 엑셀에서 한 번 열어 비밀번호를 지우고 저장한 파일을 넣어 주세요.</span>
      <label class="btn primary" for="file" style="color:inherit;display:inline-block;width:auto">파일 선택<input id="file" type="file" accept=".xlsx,.xls,.csv" class="hidden"></label>
    </div>
    <p class="note">기간이 겹쳐도 괜찮아요. 날짜·시간·내용·금액이 같은 내역은 자동으로 건너뜁니다. 분류 순서: 내가 고친 분류(학습, 지점명 무시) → 키워드 규칙 → 뱅샐 분류 → 미분류. 대분류만 정해지면 소분류는 자동으로 채워요.</p>
  </section>
  ${p ? `<section class="card">
    <h2>미리보기 · ${esc(p.sheet)}</h2>
    <dl class="kv">
      <div><dt>새 내역</dt><dd class="n">${p.fresh.length}건</dd></div>
      <div><dt>중복 건너뜀</dt><dd class="n">${p.dup.length}건</dd></div>
      <div><dt>분류 필요</dt><dd class="n ${p.fresh.filter(needsFix).length ? "neg" : ""}">${p.fresh.filter(needsFix).length}건</dd></div>
      <div><dt>학습·규칙으로 분류</dt><dd class="n">${p.fresh.filter(t => t.src === "학습" || t.src === "규칙").length}건</dd></div>
      <div><dt>뱅샐 분류 사용</dt><dd class="n">${p.fresh.filter(t => t.src === "뱅샐").length}건</dd></div>
      <div><dt>회사 청구로 분류</dt><dd class="n">${p.fresh.filter(t => t.big === CLAIM_BIG).length}건</dd></div>
    </dl>
    <div class="row" style="margin-top:10px"><button id="cancelImp">취소</button><span class="spacer"></span><button id="okImp" class="primary" ${p.fresh.length ? "" : "disabled"}>${p.fresh.length}건 저장</button></div>
    <div class="list" style="margin-top:8px">${p.fresh.slice(0, 40).map(t => `<div class="tx" style="cursor:default"><span class="m">${esc(t.d.slice(5))} ${esc(t.m)}</span><span class="a n">${fmt(t.a)}</span><span class="c">${chips(t)}</span></div>`).join("")}
    ${p.fresh.length > 40 ? `<p class="muted small">외 ${p.fresh.length - 40}건</p>` : ""}</div>
  </section>` : ""}
  <section class="card">
    <h2>엑셀 가계부로 옮기기</h2>
    <p class="muted small">이 달 내역을 엑셀 ‘거래내역’ 시트 A~I열 순서(날짜·내용·금액·결제수단·데이트·대분류·소분류·한도제외·메모)로 복사해요. 엑셀 빈 줄의 A열에 붙여넣으면 됩니다.</p>
    <div class="row"><button id="copyTsv">이 달 내역 복사</button><button id="dlCsv" class="hidden">CSV 내려받기</button></div>
  </section>`;
  const handle = async file => {
    try{
      if (typeof XLSX === "undefined") throw new Error("엑셀 읽기 도구를 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.");
      const { sheet, rows } = parseWorkbook(await file.arrayBuffer());
      S.pending = { sheet, ...prepareImport(rows) }; renderImport();
    }catch(e){ toast(/password|encrypt|암호/i.test(e.message || "") ? "비밀번호가 걸린 파일이에요. 엑셀에서 열어 비밀번호를 지운 뒤 다시 저장해서 넣어 주세요." : (e.message || "파일을 읽지 못했어요")); }
  };
  $("#file").onchange = e => e.target.files[0] && handle(e.target.files[0]);
  const dz = $("#drop");
  dz.ondragover = e => { e.preventDefault(); dz.classList.add("hover"); };
  dz.ondragleave = () => dz.classList.remove("hover");
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove("hover"); e.dataTransfer.files[0] && handle(e.dataTransfer.files[0]); };
  $("#cancelImp")?.addEventListener("click", () => { S.pending = null; renderImport(); });
  $("#okImp")?.addEventListener("click", () => {
    const list = S.pending.fresh; commitImport(list); S.pending = null;
    const ks = list.map(t => periodKey(t.d)); if (ks.length) S.key = Math.max(...ks);
    toast(`${list.length}건 저장했어요`); go("home");
  });
  const tsv = () => {
    const txs = periodStats(S.key).txs;
    return txs.map(t => { const e = eff(t); return [t.d, t.m, t.a, t.pay, t.date ? "Y" : "", t.big, t.sub, t.ex ? "Y" : "", t.memo].map(v => String(v ?? "").replace(/\t|\n/g, " ")).join("\t"); }).join("\n");
  };
  $("#copyTsv").onclick = async () => { try{ await navigator.clipboard.writeText(tsv()); toast("복사했어요. 엑셀 거래내역 빈 줄 A열에 붙여넣으세요"); }catch(e){ toast("복사가 막혔어요. 이 브라우저에서는 CSV 내려받기를 써 주세요"); } };
  const b = $("#dlCsv"); b.classList.remove("hidden");
  b.onclick = () => {
    const head = "날짜,내용,금액,결제수단,데이트(Y),대분류,소분류,한도제외(Y),메모\n";
    const csv = "\ufeff" + head + tsv().split("\n").map(l => l.split("\t").map(v => `"${v.replace(/"/g, '""')}"`).join(",")).join("\n");
    downloadFile(`가계부_${S.key}.csv`, csv, "text/csv;charset=utf-8");
  };
}

/* ---------------- 설정 ---------------- */
function renderSettings(){
  const st = S.settings, pl = plan();
  M().innerHTML = `
  <section class="card">
    <h2>월 목표 → 변동지출 한도</h2>
    <div class="grid2">
      <label for="sInc">월 급여(실수령, 계획값)<input id="sInc" type="number" value="${st.income}"></label>
      <label for="sAvail">월 가용 비용 (직접 상한, 0이면 미사용)<input id="sAvail" type="number" value="${st.available}"></label>
    </div>
    <dl class="kv" style="margin-top:10px">
      <div><dt>고정비(소비)</dt><dd class="n">${fmt(pl.fixC)}</dd></div>
      <div><dt>저축·투자</dt><dd class="n">${fmt(pl.fixS)}</dd></div>
      <div><dt>급여 기준 계산값</dt><dd class="n">${fmt(pl.calc)}</dd></div>
      <div><dt>▶ 월 한도</dt><dd class="n">${fmt(pl.limit)}</dd></div>
      <div><dt>저축률</dt><dd class="n">${st.income ? Math.round(pl.fixS / st.income * 100) : 0}%</dd></div>
    </dl>
    <p class="note">한도 = 급여 기준 계산값과 직접 정한 가용 비용 중 작은 쪽. 수당으로 더 들어온 돈은 홈의 ‘저축 목표 대비’에 +로 보여요.</p>
  </section>
  <section class="card">
    <h2>고정비 (26년 11월 기준)</h2>
    <div class="scroll"><table id="fixT"><thead><tr><th>항목</th><th>일</th><th>금액</th><th>구분</th><th></th></tr></thead><tbody>
      ${st.fixed.map((f, i) => `<tr><td><input data-i="${i}" data-k="name" value="${esc(f.name)}" aria-label="항목"></td>
      <td><input data-i="${i}" data-k="day" type="number" value="${f.day}" style="width:58px" aria-label="납부일"></td>
      <td><input data-i="${i}" data-k="amt" type="number" value="${f.amt}" style="width:110px" aria-label="금액"></td>
      <td><select data-i="${i}" data-k="kind" aria-label="구분"><option ${f.kind === "소비" ? "selected" : ""}>소비</option><option ${f.kind === "저축" ? "selected" : ""}>저축</option></select></td>
      <td><button data-del="${i}" class="danger" aria-label="삭제">×</button></td></tr>`).join("")}
    </tbody></table></div>
    <div class="row" style="margin-top:8px"><button id="addFix">+ 고정비 추가</button></div>
  </section>
  <section class="card">
    <h2>기간 · 일별 한도</h2>
    <div class="grid3">
      <label for="sStart">월 시작일(급여일)<input id="sStart" type="number" min="1" max="28" value="${st.startDay}"></label>
      <label for="sFri">금요일 가중치<input id="sFri" type="number" step="0.1" value="${st.friW}"></label>
      <label for="sWk">토·일 가중치<input id="sWk" type="number" step="0.1" value="${st.wkndW}"></label>
      <label for="sCau">주의 기준(%)<input id="sCau" type="number" value="${Math.round(st.caution * 100)}"></label>
    </div>
  </section>
  <section class="card">
    <h2>대분류 월 예산 · 합계 <span class="n">${fmt(CATS.filter(c => c.type === "지출" && c.inLimit).reduce((a, c) => a + (+st.budgets[c.big] || 0), 0))}</span> / 한도 <span class="n">${fmt(pl.limit)}</span></h2>
    <div class="grid2">${CATS.filter(c => c.type === "지출" && c.inLimit).map(c => `<label for="b-${esc(c.big)}">${esc(c.big)}<input id="b-${esc(c.big)}" data-b="${esc(c.big)}" type="number" value="${st.budgets[c.big] || 0}"></label>`).join("")}</div>
  </section>
  <section class="card">
    <h2>내 키워드 규칙 (기본 규칙 ${RULES0.length}개 + 내 규칙)</h2>
    <div class="grid3">
      <label for="rK">키워드(포함)<input id="rK" placeholder="예: 화로구이"></label>
      <label for="rB">대분류<select id="rB">${CATS.map(c => `<option>${esc(c.big)}</option>`).join("")}</select></label>
      <label for="rS">소분류<select id="rS"></select></label>
    </div>
    <div class="row" style="margin-top:8px"><button id="addRule">규칙 추가</button></div>
    <div class="list" style="margin-top:6px">${(st.rules || []).map((r, i) => `<div class="row small" style="padding:6px 0;border-top:1px solid var(--line)"><span>‘${esc(r[0])}’ → ${esc(r[1])}${r[2] ? " · " + esc(r[2]) : ""}</span><span class="spacer"></span><button data-rdel="${i}" class="danger">삭제</button></div>`).join("") || `<p class="muted small">아직 없어요. 내가 고친 분류는 따로 학습돼요.</p>`}</div>
  </section>
  <section class="card">
    <h2>학습한 가맹점 ${Object.keys(S.learned).length}개</h2>
    <div class="list">${Object.entries(S.learned).map(([k, v]) => `<div class="row small" style="padding:6px 0;border-top:1px solid var(--line)"><span>${esc(k)} → ${esc(v[0])}${v[1] ? " · " + esc(v[1]) : ""}</span><span class="spacer"></span><button data-ldel="${esc(k)}" class="danger">잊기</button></div>`).join("") || `<p class="muted small">내역에서 분류를 고치면 여기에 쌓여요.</p>`}</div>
  </section>
  <section class="card">
    <h2>백업 · 저장 위치</h2>
    <p class="small muted">모든 내역과 설정은 이 폰 안에만 저장돼요(서버로 보내지 않음). 폰을 바꾸거나 앱을 지우기 전에 백업 파일을 받아 두세요. 한 달에 한 번 백업을 추천해요.</p>
    <div class="row"><button id="bkOut" class="primary">백업 파일 받기</button>
    <label class="btn" for="bkIn" style="width:auto;color:inherit">설정·백업 파일 넣기<input id="bkIn" type="file" accept=".json,application/json" class="hidden"></label></div>
    <p class="small muted" id="bkInfo">${lsGet("lastBackup") ? "마지막 백업: " + esc(lsGet("lastBackup")) : "아직 백업한 적 없어요"}</p>
  </section>`;
  $("#bkOut").onclick = () => { const d = ymd(new Date()); downloadFile(`가계부_백업_${d}.json`, backupJson(), "application/json"); lsSet("lastBackup", d); $("#bkInfo").textContent = "마지막 백업: " + d; };
  $("#bkIn").onchange = async e => { const f = e.target.files[0]; if (!f) return; try{ toast(applyFile(await readJsonFile(f))); S.key = periodKey(ymd(new Date())); renderSettings(); }catch(err){ toast(err.message || "파일을 읽지 못했어요"); } };
  const num = (id, k, f = v => v) => { $(id).onchange = e => { st[k] = f(Number(e.target.value)); save("settings"); renderSettings(); }; };
  num("#sInc", "income"); num("#sAvail", "available"); num("#sStart", "startDay", v => Math.min(28, Math.max(1, Math.round(v) || 1)));
  num("#sFri", "friW"); num("#sWk", "wkndW"); num("#sCau", "caution", v => v / 100);
  M().querySelectorAll("#fixT [data-k]").forEach(el => el.onchange = e => { const i = +el.dataset.i, k = el.dataset.k; st.fixed[i][k] = k === "name" || k === "kind" ? e.target.value : Number(e.target.value); save("settings"); renderSettings(); });
  M().querySelectorAll("[data-del]").forEach(el => el.onclick = () => { st.fixed.splice(+el.dataset.del, 1); save("settings"); renderSettings(); });
  $("#addFix").onclick = () => { st.fixed.push({ day: 1, name: "새 항목", amt: 0, kind: "소비" }); save("settings"); renderSettings(); };
  M().querySelectorAll("[data-b]").forEach(el => el.onchange = e => { st.budgets[el.dataset.b] = Number(e.target.value); save("settings"); renderSettings(); });
  const fillRS = () => { $("#rS").innerHTML = `<option value="">(소분류는 직접 선택)</option>` + (CAT[$("#rB").value]?.subs || []).map(s => `<option>${esc(s.n)}</option>`).join(""); };
  $("#rB").onchange = fillRS; fillRS();
  $("#addRule").onclick = () => { const k = $("#rK").value.trim(); if (!k) return toast("키워드를 입력해 주세요"); (st.rules ||= []).push([k, $("#rB").value, $("#rS").value]); save("settings"); toast("규칙을 추가했어요 (다음 가져오기부터 적용)"); renderSettings(); };
  M().querySelectorAll("[data-rdel]").forEach(el => el.onclick = () => { st.rules.splice(+el.dataset.rdel, 1); save("settings"); renderSettings(); });
  M().querySelectorAll("[data-ldel]").forEach(el => el.onclick = () => { delete S.learned[el.dataset.ldel]; save("learned"); renderSettings(); });
}

/* ---------------- 라우팅 ---------------- */
function render(){
  const [s, e] = periodRange(S.key);
  $("#mLabel").textContent = `${Math.floor(S.key/100)}년 ${S.key%100}월`;
  $("#mLabel").title = `${ymd(s)} ~ ${ymd(e)}`;
  document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.v === S.view));
  ({ home: renderHome, cal: renderCal, list: renderList, import: renderImport, settings: renderSettings })[S.view]();
}
function go(v){ S.view = v; if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v); render(); window.scrollTo(0, 0); }
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => go(b.dataset.v));
$("#prevM").onclick = () => { S.key = shiftKey(S.key, -1); render(); };
$("#nextM").onclick = () => { S.key = shiftKey(S.key, 1); render(); };
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (["home","cal","list","import","settings"].includes(v) && v !== S.view){ S.view = v; render(); } });

(async function start(){
  const v = location.hash.slice(1); if (["home","cal","list","import","settings"].includes(v)) S.view = v;
  S.key = periodKey(ymd(new Date()));
  try{ loadAll(); }catch(e){ toast("저장된 내역을 불러오지 못했어요."); }
  try{ navigator.storage?.persist?.(); }catch(e){}
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  S.key = periodKey(ymd(new Date()));
  render();
})();
