/* 화면 — core.js의 분류·계산을 사용 */
Object.assign(S, { view: "home", key: null, pending: null, pickDay: null, showAllCats: false, ruleQ: "",
  lf: { period: "month", quick: "all", big: "", sub: "", dateTrip: false } });
const Store = { timers: {} };
const won = n => fmt(n) + "원";
const short = n => Math.abs(n) >= 1000 ? (Math.round(n / 1000) / 10).toLocaleString("ko-KR") + "만" : fmt(n);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const toast = msg => { const t = document.getElementById("toast"); t.textContent = msg; t.classList.remove("hidden"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add("hidden"), 2800); };
const uid = () => crypto.randomUUID?.() || String(Math.random()).slice(2);
const list2s = a => (a || []).join(", ");
const s2list = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);

function periodKey(d){ const dt = parseD(d); let y = dt.getFullYear(), m = dt.getMonth(); if (dt.getDate() < S.settings.startDay){ m -= 1; if (m < 0){ m = 11; y -= 1; } } return y*100 + m + 1; }
function periodRange(key){ const y = Math.floor(key/100), m = key%100 - 1; const s = new Date(y, m, S.settings.startDay); const e = new Date(y, m+1, S.settings.startDay - 1); return [s, e]; }
function shiftKey(key, n){ let y = Math.floor(key/100), m = key%100 - 1 + n; y += Math.floor(m/12); m = ((m%12)+12)%12; return y*100 + m + 1; }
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

/* ---------------- 저장 ---------------- */
const LS = "hb-pwa:";
function lsGet(k){ try{ return JSON.parse(localStorage.getItem(LS + k)); }catch(e){ return null; } }
function lsSet(k, v){ try{ localStorage.setItem(LS + k, JSON.stringify(v)); return true; }catch(e){ toast("저장 공간이 부족해요. 백업 후 오래된 내역을 지워 주세요."); return false; } }
function loadAll(){
  const st = lsGet("settings"); if (st) S.settings = { ...structuredClone(DEFAULT_SETTINGS), dataVersion: 1, ...st };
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
function saveAll(){ save("settings"); save("learned"); saveMonths(Object.keys(S.months)); }

/* ---------------- 뱅샐 엑셀 ---------------- */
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
      const bt = /수입/.test(ty) ? "수입" : /이체/.test(ty) ? "이체" : /지출/.test(ty) ? "지출" : (raw > 0 ? "수입" : "지출");
      const a = bt === "지출" ? -raw : bt === "수입" ? raw : Math.abs(raw);
      out.push({ d, t: ci.t >= 0 ? excelTime(r[ci.t]) : "", m: String(r[ci.m] ?? "").trim() || "(내용 없음)", a, bt,
                 dir: bt === "이체" ? (raw < 0 ? "out" : "in") : undefined,
                 pay: ci.pay >= 0 ? String(r[ci.pay] ?? "").trim() : "", memo: ci.memo >= 0 ? String(r[ci.memo] ?? "").trim() : "",
                 bsBig: ci.big >= 0 ? String(r[ci.big] ?? "").trim() : "", bsSub: ci.sub >= 0 ? String(r[ci.sub] ?? "").trim() : "" });
    }
    return { sheet: name, rows: out };
  }
  throw new Error("‘날짜’와 ‘금액’ 머리글이 있는 시트를 찾지 못했어요. 뱅크샐러드 > 설정 > 데이터 내보내기로 받은 엑셀인지 확인해 주세요.");
}
const keyOf = t => [t.d, t.t, norm(t.m), Math.round(Math.abs(t.a)), t.bt].join("|");
const oldKey = t => [t.d, t.t, norm(t.m), Math.round(t.a), t.bt].join("|");
function prepareImport(rows){
  const byKey = new Map(); for (const t of allTx()){ byKey.set(t.k, t); byKey.set(keyOf(t), t); }
  const fresh = [], dup = [], dirFill = [], skipped = [];
  for (const r of rows){
    if (isExcludedPay(r.pay)){ skipped.push(r); continue; }
    const k = keyOf(r), old = byKey.get(k) || byKey.get(oldKey(r));
    if (old){ dup.push(r); if (old.bt === "이체" && !old.dir && r.dir) dirFill.push([old, r.dir]); continue; }
    const t = { id: uid(), k, ...r, big: "", sub: "", src: "", date: false, ex: false };
    byKey.set(k, t); fresh.push(t);
  }
  const ctx = buildCtx([...allTx(), ...fresh]);
  for (const t of fresh) applyClass(t, classify0(t, ctx));
  pairOverseas([...allTx(), ...fresh]);
  return { fresh, dup, dirFill, skipped };
}
function commitImport(p){
  const touched = [];
  for (const t of p.fresh){ const mk = monthOf(t.d); (S.months[mk] ||= []).push(t); touched.push(mk); }
  for (const [t, dir] of p.dirFill){ t.dir = dir; if (t.src === "수동") t.a = signFor(t, t.big); touched.push(monthOf(t.d)); }
  if (p.dirFill.length) reclassifyAll(); else pairOverseas(allTx());
  for (const mk of new Set(touched)) S.months[mk].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t));
  saveAll();
}

/* ---------------- 파일 ---------------- */
function downloadFile(name, text, type){
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
function backupJson(){ return JSON.stringify({ kind: "gagyebu-backup", version: 2, savedAt: new Date().toISOString(), settings: S.settings, learned: S.learned, learnedSub: S.learnedSub, months: S.months }); }
function applyFile(obj){
  if (obj?.kind === "gagyebu-backup"){
    S.settings = { ...structuredClone(DEFAULT_SETTINGS), dataVersion: 1, ...obj.settings, configured: true };
    S.learned = obj.learned || {}; S.learnedSub = obj.learnedSub || {}; S.months = obj.months || {};
    const mg = migrate(); saveAll();
    return `백업을 복원했어요 · 내역 ${allTx().length}건${mg ? ` · 새 분류 적용 ${mg.changed}건` : ""}`;
  }
  if (obj?.kind === "gagyebu-settings"){
    const { kind, version, ...rest } = obj;
    S.settings = { ...S.settings, ...rest, configured: true, dataVersion: S.settings.dataVersion };
    const n = reclassifyAll(); saveAll();
    return `설정을 불러왔어요 · 월 한도 ${fmt(plan().limit)}원 · 다시 분류 ${n}건`;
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
  if (!t.big) c.push(`<span class="chip c-un">${t.src === "매번 지정" ? "매번 지정 · 대분류 선택" : "분류 필요"}</span>`);
  else c.push(`<span class="chip ${e.big === DATE_BIG ? "c-date" : e.type === "청구" ? "c-claim" : e.type === "수입" ? "c-in" : ""}">${esc(bigName(e.big))}${e.sub ? " · " + esc(e.sub) : ""}</span>`);
  if (t.big && t.ask) c.push(`<span class="chip c-un">확인</span>`);
  if (needsDir(t)) c.push(`<span class="chip c-un">보낸 돈? 받은 돈?</span>`);
  if (t.big && !t.sub) c.push(`<span class="chip c-un">소분류 선택</span>`);
  if (t.date) c.push(`<span class="chip c-date">데이트</span>`);
  if (t.ex || autoEx(t)) c.push(`<span class="chip c-ex">한도 제외</span>`);
  if (t.cardOnly) c.push(`<span class="chip c-ex">출금 쪽으로 계산</span>`);
  if (t.split > 1) c.push(`<span class="chip c-in">${t.split}명 · 내 몫 ${fmt(share(t))}</span>`);
  if (t.settle) c.push(`<span class="chip c-in">정산 받음</span>`);
  if (["학습", "규칙", "출장", "짝"].includes(t.src)) c.push(`<span class="chip c-learn">${t.src}</span>`);
  if (t.pay) c.push(`<span>${esc(shortPay(t.pay))}</span>`);
  if (t.memo) c.push(`<span>${esc(t.memo)}</span>`);
  return c.join("");
}
function txButton(t){
  const e = eff(t), inc = e.type === "수입" || (e.type !== "지출" && isIn(t));
  return `<button class="tx ${t.ask || needsDir(t) ? "askrow" : ""}" data-id="${t.id}"><span class="m">${esc(t.m)}</span><span class="a n ${inc || t.a < 0 ? "pos" : ""}">${inc ? "+" : ""}${fmt(t.a)}</span><span class="c">${chips(t)}</span></button>`;
}
function bindTx(root){ root.querySelectorAll(".tx[data-id]").forEach(b => b.onclick = () => openEdit(b.dataset.id)); }
const bigName = b => String(b || "").replace(/\((선결제|참고)\)/, "");
const sumA = list => list.reduce((a, t) => a + t.a, 0);
// 결제수단 이름 줄이기: 카드끼리 구분되는 부분은 남김
const shortPay = p => String(p || "").replace(/\((RF|KB Pay)\)|_비교통|체크카드|간편결제|우대통장/g, " ").replace(/\((머니|포인트)\)/g, " $1").replace(/\s+/g, " ").trim();

/* ---------------- 홈 ---------------- */
function renderHome(){
  const P = periodStats(S.key), pl = plan(), st = S.settings;
  const [cls, label] = statusInfo(P.status);
  const pct = P.limit > 0 ? Math.min(100, P.used / P.limit * 100) : 0;
  const tpct = P.limit > 0 ? Math.min(100, P.target / P.limit * 100) : 0;
  const txs = P.txs, all = allTx();
  const inc = sumA(txs.filter(t => eff(t).type === "수입"));
  const spendAll = txs.filter(t => eff(t).type === "지출" && !t.cardOnly).reduce((a, t) => a + share(t), 0);
  const saveRows = txs.filter(t => t.big === SAVE_BIG);
  const saved = sumA(saveRows);
  const core = sumA(saveRows.filter(t => CAT[SAVE_BIG].subs.find(s => s.n === t.sub)?.g === "1억 핵심"));
  const net = inc - spendAll;
  const claim = claimOwed(all);
  const claimNow = sumA(txs.filter(t => eff(t).type === "청구" && ![CLAIM_IN, TRIP_SUB, ADV_SUB].includes(t.sub)));
  const prevTx = all.filter(t => periodKey(t.d) === shiftKey(S.key, -1));
  const claimPrev = sumA(prevTx.filter(t => eff(t).type === "청구" && ![CLAIM_IN, TRIP_SUB, ADV_SUB].includes(t.sub)));
  const fr = friendsOwed(all);
  const dateT = txs.filter(t => eff(t).big === DATE_BIG);
  const dateSum = dateT.reduce((a, t) => a + share(t), 0), dateDays = new Set(dateT.map(t => t.d)).size;
  const dateBud = st.budgets[DATE_BIG] || 0;
  const datePrev = prevTx.filter(t => eff(t).big === DATE_BIG).reduce((a, t) => a + share(t), 0);
  const fix = txs.filter(needsFix).length;

  // 대분류: 쓴 것만 + 전체 보기, 탭하면 소분류
  const cnt = txs.filter(t => counted(t) !== 0);
  const bigSpend = {}, subSpend = {};
  for (const t of cnt){ const e = eff(t); bigSpend[e.big] = (bigSpend[e.big] || 0) + counted(t); const k = e.big + "|" + (e.sub || "소분류 없음"); subSpend[k] = (subSpend[k] || 0) + counted(t); }
  const prevBig = {}; for (const t of prevTx){ const v = counted(t); if (v) prevBig[eff(t).big] = (prevBig[eff(t).big] || 0) + v; }
  const cats = CATS.filter(c => c.type === "지출" && c.inLimit).filter(c => S.showAllCats || bigSpend[c.big]).sort((a, b) => (bigSpend[b.big] || 0) - (bigSpend[a.big] || 0));
  const hidden = CATS.filter(c => c.type === "지출" && c.inLimit && !bigSpend[c.big]).length;

  // 카드 실적 (달력 기준 1일~말일)
  const ym = `${Math.floor(S.key / 100)}-${pad(S.key % 100)}`;
  const cards = cardUsage(all, ym);
  const firstOpen = cards.find(c => c.used < c.target);

  // 출장
  const trip = activeTrip();
  let tripHtml = "";
  if (trip){
    const tr = all.filter(t => t.big === CLAIM_BIG && t.sub === TRIP_SUB && t.d >= trip.from && t.d <= trip.to);
    const lo = ymd(new Date(parseD(trip.from).getTime() - 30 * 86400000)), hi = ymd(new Date(parseD(trip.to).getTime() + 30 * 86400000));
    const adv = all.filter(t => t.big === CLAIM_BIG && t.sub === ADV_SUB && t.d >= lo && t.d <= hi);
    const spent = sumA(tr), got = adv.reduce((a, t) => a + Math.abs(t.a), 0);
    tripHtml = `<section class="card"><h2>출장 정산 · ${esc(trip.from.slice(5))} ~ ${esc(trip.to.slice(5))}</h2>
      <dl class="kv"><div><dt>출장 중 쓴 돈</dt><dd class="n">${fmt(spent)} <span class="muted small">${tr.length}건</span></dd></div>
      <div><dt>선입금 받은 돈</dt><dd class="n pos">${fmt(got)}</dd></div>
      <div><dt>${got - spent >= 0 ? "남은 선입금(돌려줄 수도)" : "더 받을 돈"}</dt><dd class="n ${got - spent < 0 ? "neg" : ""}">${fmt(Math.abs(got - spent))}</dd></div></dl>
      <p class="note">출장 기간의 지출은 자동으로 ‘출장 경비’가 되고 학습하지 않아요. 따로 찍힌 해외 수수료는 개인 금융·기타로 남겨요. 출발 전에 예약한 건은 직접 바꿔 주세요.</p>
      <div class="row"><button id="tripList">출장 내역 보기</button><span class="spacer"></span><button id="tripEnd">정산 끝 (칸 숨기기)</button></div></section>`;
  }

  M().innerHTML = (st.configured ? "" : `
  <section class="card" style="border-color:var(--accent)">
    <h2 style="color:var(--accent)">처음 설정</h2>
    <p class="small">받아 둔 <strong>설정 파일(.json)</strong>을 한 번 넣으면 월급·고정비·예산이 한꺼번에 들어가요. 백업 파일을 넣으면 내역까지 복원돼요.</p>
    <div class="row"><label class="btn primary" for="setupFile" style="color:inherit;width:auto">설정·백업 파일 넣기<input id="setupFile" type="file" accept=".json,application/json" class="hidden"></label>
    <button id="setupManual">직접 입력할게요</button></div>
  </section>`) + `
  <section class="card hero">
    <div class="status ${cls}"><span class="dot"></span><span>${label}</span></div>
    <div><div class="muted small">${P.remainDays ? "이번 달" : `${S.key % 100}월`} 쓴 돈 (한도 반영)</div><div class="big n">${fmt(P.used)}<span class="muted" style="font-size:16px"> / ${fmt(P.limit)}</span></div></div>
    <div class="meter"><i style="width:${pct}%;background:${P.status === "ok" ? "var(--accent)" : P.status === "caution" ? "var(--warn)" : "var(--bad)"}"></i><b style="left:${tpct}%"></b></div>
    <dl class="kv">
      <div><dt>남은 한도</dt><dd class="n ${P.limit - P.used < 0 ? "neg" : ""}">${fmt(P.limit - P.used)}</dd></div>
      ${P.remainDays && P.used <= P.limit ? `<div><dt>목표 대비</dt><dd class="n ${P.target - P.used < 0 ? "neg" : "pos"}">${P.target - P.used < 0 ? "" : "+"}${fmt(P.target - P.used)}</dd></div>
      <div><dt>내일부터 하루</dt><dd class="n">${fmt(Math.max(0, P.limit - P.used) / P.remainDays)}</dd></div>` : ""}
      <div><dt>분류 확인 필요</dt><dd>${fix ? `<button id="goFix" class="chip c-un" style="border:0;cursor:pointer">${fix}건 정리하기</button>` : `<span class="muted">없음</span>`}</dd></div>
    </dl>
  </section>

  ${cards.length ? `<section class="card"><h2>카드 실적 · ${S.key % 100}월</h2><div class="bars">
    ${cards.map(c => { const done = c.used >= c.target; return `<div class="gbar ${done ? "done" : c === firstOpen ? "next" : ""}">
      <div class="bt"><span class="bn">${esc(c.name || c.match)}${done ? ' <span class="okmark">✓ 완료</span>' : ""}</span><span class="n"><strong>${fmt(c.used)}</strong><span class="muted"> / ${short(c.target)}</span></span></div>
      <div class="meter"><i style="width:${Math.min(100, Math.max(0, c.used) / c.target * 100)}%"></i></div></div>`; }).join("")}</div>
    ${firstOpen ? `<p class="small muted" style="margin:8px 0 0">지금은 <strong style="color:var(--ink)">${esc(firstOpen.name || firstOpen.match)}</strong>부터 · ${fmt(firstOpen.target - firstOpen.used)}원 남음</p>` : ""}</section>` : ""}

  <section class="card">
    <h2>대분류별 지출 · 누르면 소분류</h2>
    <div class="cats">${cats.map(c => { const u = bigSpend[c.big] || 0, b = +st.budgets[c.big] || 0, p = b ? u / b : 0, pv = prevBig[c.big] || 0;
      const subs = Object.entries(subSpend).filter(([k]) => k.startsWith(c.big + "|")).sort((a, b) => b[1] - a[1]);
      const cls = b && u > b ? "over" : b && p >= st.caution ? "warn" : "";
      return `<details class="cat gbar ${cls}"><summary>
        <div class="bt"><span class="bn">${esc(c.big)}<span class="chev">›</span></span><span class="n"><strong>${fmt(u)}</strong>${b ? `<span class="muted"> / ${short(b)}</span>` : ""}</span></div>
        <div class="meter"><i style="width:${b ? Math.min(100, p * 100) : 0}%"></i></div>
        ${pv || (b && u > b) ? `<div class="bs">${b && u > b ? `<span class="neg">${fmt(u - b)} 초과</span>` : ""}${pv ? `<span>전월 ${fmt(pv)}</span>` : ""}</div>` : ""}</summary>
        <div class="subs">${subs.map(([k, v]) => `<button class="subrow" data-big="${esc(c.big)}" data-sub="${esc(k.split("|")[1])}"><span>${esc(k.split("|")[1])}</span><span class="n">${fmt(v)}</span></button>`).join("") || `<p class="muted small">이번 달 지출 없음</p>`}
        <button class="subrow link" data-big="${esc(c.big)}" data-sub=""><span>${esc(c.big)} 내역 보기 →</span><span></span></button></div></details>`; }).join("") || `<p class="muted small">이 달 지출이 아직 없어요.</p>`}</div>
    ${hidden || S.showAllCats ? `<div class="row" style="margin-top:8px"><button id="allCats">${S.showAllCats ? "쓴 대분류만 보기" : `전체 대분류 보기 (+${hidden})`}</button></div>` : ""}
  </section>

  <section class="card">
    <h2>현금흐름 · 저축</h2>
    <dl class="kv">
      <div><dt>수입</dt><dd class="n pos">${fmt(inc)}</dd></div>
      <div><dt>지출 전체(고정비 포함, 실제)</dt><dd class="n">${fmt(spendAll)}</dd></div>
      <div><dt>순현금흐름</dt><dd class="n ${net < 0 ? "neg" : ""}">${inc ? fmt(net) : "-"}</dd></div>
      <div><dt>저축·투자 실행</dt><dd class="n">${fmt(saved)} <span class="muted small">/ 계획 ${fmt(pl.fixS)}</span></dd></div>
      <div><dt>그중 1억 핵심</dt><dd class="n">${fmt(core)}</dd></div>
      <div><dt>저축 뒤 남은 돈</dt><dd class="n ${net - saved < 0 ? "neg" : "pos"}">${inc ? fmt(net - saved) : "-"}</dd></div>
    </dl>
  </section>

  ${claimNow || Math.round(claim.owed) || Math.round(fr.owed) ? `<section class="card">
    <h2>받을 돈</h2>
    <dl class="kv">
      <div><dt>이번 달 회사 선결제</dt><dd class="n">${fmt(claimNow)}</dd></div>
      <div><dt>회사에서 받을 돈(누적)</dt><dd class="n ${claim.owed > claimNow + claimPrev + 1 ? "neg" : ""}">${fmt(claim.owed)}</dd></div>
      <div><dt>친구에게 받을 돈</dt><dd class="n ${fr.owed > 0 ? "neg" : ""}">${fmt(fr.owed)}</dd></div>
    </dl>
    ${claim.owed > claimNow + claimPrev + 1 ? `<p class="note" style="color:var(--bad)">회사에서 받을 돈이 이번 달+지난달 결제액보다 많아요. 청구를 빠뜨린 달이 있는지 확인하세요.</p>` : ""}
    ${fr.lent ? `<div class="row" style="margin-top:6px"><button id="goSplit">친구 정산 내역 보기</button></div>` : ""}
  </section>` : ""}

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
  ${tripHtml}`;
  $("#goFix")?.addEventListener("click", () => { S.lf = { ...S.lf, quick: "fix", big: "", sub: "" }; go("list"); });
  $("#goSplit")?.addEventListener("click", () => { S.lf = { ...S.lf, period: "all", quick: "split", big: "", sub: "" }; go("list"); });
  $("#allCats")?.addEventListener("click", () => { S.showAllCats = !S.showAllCats; renderHome(); });
  M().querySelectorAll(".subrow").forEach(b => b.onclick = () => { S.lf = { ...S.lf, quick: "all", big: b.dataset.big, sub: b.dataset.sub }; go("list"); });
  $("#tripList")?.addEventListener("click", () => { S.lf = { ...S.lf, period: "all", quick: "trip", big: "", sub: "" }; go("list"); });
  $("#tripEnd")?.addEventListener("click", () => { trip.done = true; save("settings"); toast("정산 끝으로 표시했어요. 출장 경비 분류는 그대로 남아요"); renderHome(); });
  $("#setupFile")?.addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; try{ toast(applyFile(await readJsonFile(f))); render(); }catch(err){ toast(err.message || "파일을 읽지 못했어요"); } });
  $("#setupManual")?.addEventListener("click", () => { S.settings.configured = true; save("settings"); go("settings"); });
}

/* ---------------- 달력·일별 ---------------- */
function dayPanel(ds){
  const list = allTx().filter(t => t.d === ds).sort((a, b) => (a.t || "").localeCompare(b.t || ""));
  const d = parseD(ds);
  return `<section class="card" id="dayPanel"><div class="row"><h2 style="margin:0">${d.getMonth()+1}/${d.getDate()} ${"일월화수목금토"[d.getDay()]} 내역 · 한도 반영 ${fmt(list.reduce((a, t) => a + counted(t), 0))}원</h2><span class="spacer"></span><button id="dayClose" aria-label="닫기">×</button></div>
    <div class="list">${list.map(txButton).join("") || `<p class="muted small">이날 내역이 없어요.</p>`}</div></section>`;
}
function renderCal(){
  const P = periodStats(S.key);
  const first = P.rows[0].d; const lead = first.getDay();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<div class="d out"></div>`);
  for (const r of P.rows){
    const day = !r.past ? "" : r.used > r.lim ? "over" : r.used > r.lim * S.settings.caution ? "near" : "good";
    const cls = [day, r.today ? "today" : "", S.pickDay === r.ds ? "picked" : "", r.dateAmt ? "dated" : ""].join(" ");
    cells.push(`<button class="d ${cls}" data-ds="${r.ds}" aria-label="${r.ds} 쓴 돈 ${fmt(r.used)}원, 한도 ${fmt(r.lim)}원"><span class="dn">${r.d.getDate()}${r.dateAmt ? '<i class="heart">♥</i>' : ""}</span><span class="sp">${r.past ? short(r.used) : ""}</span><span class="lm">${short(r.lim)}</span></button>`);
  }
  const W = 640, H = 170, maxY = Math.max(P.limit, ...P.rows.map(r => r.cum)) * 1.05 || 1;
  const x = i => 34 + i * (W - 44) / Math.max(1, P.rows.length - 1), y = v => H - 22 - v / maxY * (H - 34);
  const tgt = P.rows.map((r, i) => `${x(i)},${y(r.cumT)}`).join(" ");
  const pastRows = P.rows.filter(r => r.past);
  const used = pastRows.map((r, i) => `${x(i)},${y(r.cum)}`).join(" ");
  const last = pastRows[pastRows.length - 1];
  const ticks = [0, .5, 1].map(f => f * P.limit);
  const pick = S.pickDay && P.rows.some(r => r.ds === S.pickDay) ? S.pickDay : null;
  M().innerHTML = `
  <section class="card">
    <h2>${String(Math.floor(S.key / 100)).slice(2)}년 ${S.key % 100}월${S.settings.startDay > 1 ? ` <span class="muted small">(${P.s.getMonth()+1}/${P.s.getDate()}~${P.e.getMonth()+1}/${P.e.getDate()})</span>` : ""}</h2>
    <div class="cal">${["일","월","화","수","목","금","토"].map(d => `<div class="h">${d}</div>`).join("")}${cells.join("")}</div>
    <div class="legend" style="margin-top:10px"><span style="--c:var(--ok)">한도 안</span><span style="--c:var(--warn)">거의 다 씀</span><span style="--c:var(--bad)">그날 한도 초과</span><span style="--c:var(--pink)">♥ 데이트</span></div>
  </section>
  ${pick ? dayPanel(pick) : ""}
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
`;
  const open = ds => { S.pickDay = ds; renderCal(); $("#dayPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  M().querySelectorAll(".cal [data-ds]").forEach(el => el.onclick = () => open(el.dataset.ds));
  $("#dayClose")?.addEventListener("click", () => { S.pickDay = null; renderCal(); });
  if (pick) bindTx($("#dayPanel"));
}

/* ---------------- 내역 ---------------- */
function filtered(){
  const f = S.lf;
  let txs = f.period === "all" ? allTx() : periodStats(S.key).txs;
  if (f.quick === "fix") txs = txs.filter(needsFix);
  else if (f.quick === "date") txs = txs.filter(t => eff(t).big === DATE_BIG);
  else if (f.quick === "claim") txs = txs.filter(t => eff(t).type === "청구");
  else if (f.quick === "split") txs = txs.filter(t => t.split > 1 || t.settle);
  else if (f.quick === "trip") txs = txs.filter(t => t.sub === TRIP_SUB || t.sub === ADV_SUB);
  if (f.big){
    txs = txs.filter(t => {
      const e = eff(t);
      if (f.dateTrip && f.big === "여행" && e.big === DATE_BIG && /^데이트 여행/.test(e.sub)) return true;
      return (e.big === f.big || t.big === f.big) && (!f.sub || e.sub === f.sub || t.sub === f.sub);
    });
  }
  return txs.sort((a, b) => (b.d + b.t).localeCompare(a.d + a.t));
}
function renderList(){
  const f = S.lf, txs = filtered();
  const byDay = {}; txs.forEach(t => (byDay[t.d] ||= []).push(t));
  const fixN = (f.period === "all" ? allTx() : periodStats(S.key).txs).filter(needsFix).length;
  const subs = CAT[f.big]?.subs || [];
  const base = f.period === "all" ? allTx() : periodStats(S.key).txs;
  const qs = [["all", "전체"], ["fix", `분류 필요 ${fixN}`], ["date", "데이트"], ["claim", "회사 청구"], ["split", "친구 정산"], ["trip", "출장"]]
    .filter(([v]) => v === "all" || v === "fix" || v === f.quick || base.some({ date: t => eff(t).big === DATE_BIG, claim: t => eff(t).type === "청구", split: t => t.split > 1 || t.settle, trip: t => t.sub === TRIP_SUB || t.sub === ADV_SUB }[v]));
  M().innerHTML = `
  <section class="card">
    <div class="row qrow">${qs.map(([v, l]) => `<button class="q ${f.quick === v ? "on" : ""} ${v === "fix" && fixN ? "warnq" : ""}" data-q="${v}">${l}</button>`).join("")}
</div>
    <details class="more" ${f.big ? "open" : ""}><summary>대분류·소분류로 보기${f.big ? ` · <strong>${esc(f.big)}${f.sub ? " › " + esc(f.sub) : ""}</strong>` : ""}</summary>
      <div class="grid2" style="margin-top:8px">
        <label for="fB">대분류<select id="fB"><option value="">전체 대분류</option>${CATS.map(c => `<option ${c.big === f.big ? "selected" : ""}>${esc(c.big)}</option>`).join("")}</select></label>
        <label for="fS">소분류<select id="fS" ${f.big ? "" : "disabled"}><option value="">전체 소분류</option>${subs.map(s => `<option ${s.n === f.sub ? "selected" : ""}>${esc(s.n)}</option>`).join("")}</select></label>
      </div>
      ${f.big === "여행" ? `<label class="toggle" for="fDT" style="margin-top:8px"><input id="fDT" type="checkbox" ${f.dateTrip ? "checked" : ""}>데이트 여행도 포함</label>` : ""}
    </details>
    <div class="row sumrow"><span class="small" style="white-space:nowrap">${txs.length}건 · <strong class="n">${fmt(txs.reduce((a, t) => a + counted(t), 0))}</strong></span>
      <span class="spacer"></span>${f.big || f.quick !== "all" ? `<button id="fReset" class="q">필터 지우기</button>` : ""}<select id="fPer" aria-label="기간" class="mini"><option value="month">이번 달</option><option value="all">전체 기간</option></select><button id="addTx" class="q" aria-label="내역 직접 추가">+ 추가</button></div>
    <div class="list">${Object.entries(byDay).map(([d, list]) => `<div class="dayhead"><span>${f.period === "all" ? d.slice(2).replace(/-/g, "/") : d.slice(5).replace("-", "/")} ${"일월화수목금토"[parseD(d).getDay()]}</span><span class="n">${fmt(list.reduce((a, t) => a + counted(t), 0))}</span></div>${list.map(txButton).join("")}`).join("") || `<p class="muted small">표시할 내역이 없어요.</p>`}</div>
  </section>`;
  $("#fPer").value = f.period;
  $("#fPer").onchange = e => { f.period = e.target.value; renderList(); };
  M().querySelectorAll("[data-q]").forEach(b => b.onclick = () => { f.quick = b.dataset.q; renderList(); });
  $("#fB").onchange = e => { f.big = e.target.value; f.sub = ""; renderList(); };
  $("#fS").onchange = e => { f.sub = e.target.value; renderList(); };
  $("#fDT")?.addEventListener("change", e => { f.dateTrip = e.target.checked; renderList(); });
  $("#fReset")?.addEventListener("click", () => { S.lf = { period: f.period, quick: "all", big: "", sub: "", dateTrip: false }; renderList(); });
  $("#addTx").onclick = () => openEdit(null);
  bindTx(M());
}

/* ---------------- 편집 ---------------- */
function subOptions(big, cur){
  const subs = CAT[big]?.subs || [];
  return `<option value="">소분류 선택</option>` + subs.map(s => `<option ${s.n === cur ? "selected" : ""}>${esc(s.n)}</option>`).join("");
}
function openEdit(id){
  const isNew = !id;
  const t = isNew ? { id: uid(), d: ymd(new Date()), t: "", m: "", a: 0, bt: "지출", pay: "", memo: "", big: "", sub: "", src: "수동", date: false, ex: false } : allTx().find(x => x.id === id);
  if (!t) return;
  const ask = isAsk(t.m), trip = inTrip(t);
  const f = $("#dlgForm");
  f.innerHTML = `
    <div class="row"><strong tabindex="-1" autofocus style="outline:none">${isNew ? "내역 추가" : "내역 수정"}</strong><span class="spacer"></span>${!isNew ? `<span class="chip">${esc(t.bt)}${t.bsBig ? " · 뱅샐 " + esc(t.bsBig) : ""}</span>` : ""}</div>
    ${t.rule ? `<p class="small muted" style="margin:0">분류 근거 · ${esc(t.rule)}</p>` : ""}
    <div class="erow"><input id="eD" type="date" value="${t.d}" required aria-label="날짜"><input id="eA" type="number" inputmode="numeric" value="${t.a || ""}" required aria-label="금액" placeholder="금액"><button type="button" id="eNeg" title="부호 바꾸기">받은 돈 −</button></div>
    ${t.bt === "이체" ? `<div class="row small"><span class="muted">이 이체는</span><label class="toggle" for="eOut"><input id="eOut" type="radio" name="dir" value="out" ${t.dir === "out" ? "checked" : ""}>내가 보낸 돈</label><label class="toggle" for="eIn"><input id="eIn" type="radio" name="dir" value="in" ${t.dir === "in" ? "checked" : ""}>내가 받은 돈</label></div>` : ""}
    <input id="eM" value="${esc(t.m)}" required aria-label="내용(가맹점)" placeholder="내용(가맹점)" style="font-weight:600">
    <div class="grid2">
      <label for="eB" class="sr">대분류</label><select id="eB" aria-label="대분류"><option value="">대분류 선택</option>${CATS.map(c => `<option ${c.big === t.big ? "selected" : ""}>${esc(c.big)}</option>`).join("")}</select>
      <select id="eS" aria-label="소분류">${subOptions(t.big, t.sub)}</select>
    </div>
    <label class="toggle" for="eDate"><input id="eDate" type="checkbox" ${t.date ? "checked" : ""}>여자친구와 (데이트로 전환)</label>
    <details class="more" ${t.ex || t.split > 1 || t.settle ? "open" : ""}><summary>더보기 · 한도 제외, 친구와 나눠 냄</summary>
      <div style="display:grid;gap:10px;margin-top:8px">
        <label class="toggle" for="eEx"><input id="eEx" type="checkbox" ${t.ex ? "checked" : ""}>이번 달 한도에서 제외</label>
        <div class="grid2">
          <label for="eSplit">친구와 나눠 냄 (나 포함 인원)<input id="eSplit" type="number" min="1" inputmode="numeric" value="${t.split || ""}" placeholder="예: 3"></label>
          <label class="toggle" for="eSettle" style="align-self:end"><input id="eSettle" type="checkbox" ${t.settle ? "checked" : ""}>친구에게 정산 받은 돈</label>
        </div>
        <p class="small muted" id="eShare"></p>
      </div>
    </details>
    <input id="eMemo" value="${esc(t.memo)}" aria-label="메모" placeholder="메모">
    <label class="toggle" for="eLearn"><input id="eLearn" type="checkbox" ${ask || trip ? "" : "checked"} ${trip ? "disabled" : ""}>${ask ? "소분류만 학습 (매번 지정 가맹점이라 대분류는 매번 물어봐요)" : trip ? "출장 기간이라 학습하지 않아요" : "다음에도 이 가맹점은 이렇게 분류 (학습)"}</label>
    <p class="small muted" id="eHint" style="margin:0"></p>
    <div class="row">${isNew ? "" : `<button type="button" id="eDel" class="danger">삭제</button>`}<span class="spacer"></span><button type="button" id="eCancel">취소</button><button type="submit" class="primary">저장</button></div>`;
  const showShare = () => { const n = +$("#eSplit").value, a = +$("#eA").value; $("#eShare").textContent = n > 1 && a ? `내 몫 ${fmt(a / n)}원만 한도에 들어가고, ${fmt(a - a / n)}원은 ‘친구에게 받을 돈’으로 쌓여요. 받은 돈은 ‘정산 받은 돈’에 체크하세요.` : $("#eSettle").checked ? "정산 받은 돈은 한도에 영향 없이 ‘친구에게 받을 돈’에서 빠져요." : ""; };
  const hint = () => {
    const b = $("#eB").value, wasClaim = t.big === CLAIM_BIG, toPersonal = wasClaim && b && b !== CLAIM_BIG;
    if (toPersonal) $("#eLearn").checked = false;
    $("#eHint").textContent = toPersonal ? "회사 청구였던 내역을 개인으로 바꿀 때는 학습을 껐어요. 켜 두면 이 가맹점의 다음 결제도 전부 개인으로 잡혀요."
      : b === CLAIM_BIG ? "회사 청구: 내 한도에서 빠지고 ‘받을 돈’으로 쌓여요."
      : b === "수입" ? "수입은 금액을 양수로. 한도에는 영향이 없고 현금흐름에만 반영돼요."
      : "돌려받은 돈(환불·정산)은 같은 분류로 두고 ‘받은 돈 −’를 눌러 금액을 −로 바꾸세요.";
  };
  $("#eNeg").onclick = () => { const v = Number($("#eA").value) || 0; $("#eA").value = -v; showShare(); };
  $("#eB").onchange = () => { const b = $("#eB").value; $("#eS").innerHTML = subOptions(b, autoSub($("#eM").value, b)); hint(); };
  $("#eSplit").oninput = showShare; $("#eSettle").onchange = showShare; $("#eA").oninput = showShare;
  hint(); showShare();
  $("#eCancel").onclick = () => $("#dlg").close();
  $("#eDel")?.addEventListener("click", () => {
    const mk = monthOf(t.d); S.months[mk] = (S.months[mk] || []).filter(x => x.id !== t.id); saveMonths([mk]); $("#dlg").close(); toast("삭제했어요"); render();
  });
  f.onsubmit = ev => {
    ev.preventDefault();
    const oldMk = isNew ? null : monthOf(t.d);
    const dirEl = f.querySelector('input[name="dir"]:checked');
    const split = Math.round(+$("#eSplit").value || 0);
    const nt = { ...t, d: $("#eD").value, a: Number($("#eA").value), m: $("#eM").value.trim(), big: $("#eB").value, sub: $("#eS").value,
                 date: $("#eDate").checked, ex: $("#eEx").checked, memo: $("#eMemo").value.trim(), split: split > 1 ? split : undefined, settle: $("#eSettle").checked || undefined };
    if (!nt.d || !nt.m || !nt.a){ toast("날짜·내용·금액을 입력해 주세요"); return; }
    if (dirEl){
      const dirChanged = dirEl.value !== t.dir; nt.dir = dirEl.value;
      if (dirChanged) nt.a = signFor({ ...nt, a: Math.abs(nt.a) }, nt.big);
    }
    if (CAT[nt.big]?.type === "수입" && nt.bt !== "이체") nt.bt = "수입";
    if (nt.big && !["지출", "청구"].includes(typeOf(nt.big)) && nt.bt === "이체") nt.a = Math.abs(nt.a);
    const changedCat = isNew || nt.big !== t.big || nt.sub !== t.sub;
    if (changedCat || nt.dir !== t.dir){ nt.src = "수동"; nt.ask = false; nt.rule = changedCat ? "직접 고침" : t.rule; }
    if (isNew) nt.k = keyOf(nt) + "|m";
    const touched = [];
    if (oldMk){ S.months[oldMk] = S.months[oldMk].filter(x => x.id !== t.id); touched.push(oldMk); }
    const mk = monthOf(nt.d); (S.months[mk] ||= []).push(nt); S.months[mk].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t)); touched.push(mk);
    // 해외 카드 결제를 고치면 짝인 출금도 같이
    for (const [k, list] of Object.entries(S.months)) for (const w of list) if (w.pair === nt.id && w.src !== "수동"){ w.big = nt.big; w.sub = nt.sub; w.date = nt.date; touched.push(k); }
    let applied = 0;
    if ($("#eLearn").checked && !$("#eLearn").disabled && nt.big && changedCat){
      const key = mkey(nt.m);
      if (nt.sub) S.learnedSub[key + "|" + nt.big] = nt.sub;
      if (!ask){
        S.learned[key] = [nt.big, nt.sub];
        for (const [k, list] of Object.entries(S.months)) for (const x of list){
          if (x.id !== nt.id && mkey(x.m) === key && x.src !== "수동" && (x.big !== nt.big || x.sub !== nt.sub)){ x.big = nt.big; x.sub = nt.sub; x.src = "학습"; x.ask = false; x.rule = "학습: " + key; x.a = signFor(x, x.big); applied++; touched.push(k); }
        }
      }
      save("learned");
    }
    saveMonths(touched); $("#dlg").close();
    toast(applied ? `저장했어요 · 같은 가맹점 ${applied}건도 같이 분류` : "저장했어요"); render();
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
    <p class="note">기간이 겹쳐도 괜찮아요. 같은 내역은 건너뛰고, 예전에 들어온 이체에 ‘보낸/받은’ 방향이 없으면 이번 파일로 채워요. 설정의 ‘가져오지 않을 계좌’는 빼고 들어와요.</p>
  </section>
  ${p ? `<section class="card">
    <h2>미리보기 · ${esc(p.sheet)}</h2>
    <dl class="kv">
      <div><dt>새 내역</dt><dd class="n">${p.fresh.length}건</dd></div>
      <div><dt>중복 건너뜀</dt><dd class="n">${p.dup.length}건</dd></div>
      <div><dt>이체 방향 채움</dt><dd class="n">${p.dirFill.length}건</dd></div>
      <div><dt>제외 계좌</dt><dd class="n">${p.skipped.length}건</dd></div>
      <div><dt>분류 필요</dt><dd class="n ${p.fresh.filter(needsFix).length ? "neg" : ""}">${p.fresh.filter(needsFix).length}건</dd></div>
      <div><dt>학습·규칙으로 분류</dt><dd class="n">${p.fresh.filter(t => ["학습", "규칙", "출장", "짝"].includes(t.src)).length}건</dd></div>
    </dl>
    <div class="row" style="margin-top:10px"><button id="cancelImp">취소</button><span class="spacer"></span><button id="okImp" class="primary" ${p.fresh.length || p.dirFill.length ? "" : "disabled"}>저장</button></div>
    <div class="list" style="margin-top:8px">${p.fresh.slice(0, 40).map(t => `<div class="tx" style="cursor:default"><span class="m">${esc(t.d.slice(5))} ${esc(t.m)}</span><span class="a n">${fmt(t.a)}</span><span class="c">${chips(t)}</span></div>`).join("")}
    ${p.fresh.length > 40 ? `<p class="muted small">외 ${p.fresh.length - 40}건</p>` : ""}</div>
  </section>` : ""}
`;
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
    const p = S.pending; commitImport(p); S.pending = null;
    const ks = p.fresh.map(t => periodKey(t.d)); if (ks.length) S.key = Math.max(...ks);
    toast(`${p.fresh.length}건 저장${p.dirFill.length ? ` · 방향 ${p.dirFill.length}건 채움` : ""}`); go("home");
  });
}

/* ---------------- 설정 ---------------- */
const bigOpts = cur => CATS.map(c => `<option ${c.big === cur ? "selected" : ""}>${esc(c.big)}</option>`).join("");
const rowLine = (txt, attr) => `<div class="row small" style="padding:6px 0;border-top:1px solid var(--line)"><span>${txt}</span><span class="spacer"></span><button ${attr} class="danger">삭제</button></div>`;
function renderSettings(){
  const st = S.settings, pl = plan();
  const q = S.ruleQ.trim().toLowerCase(), off = new Set(st.disabledRules || []);
  const shown = RULES0.filter(r => !q || (r[0] + r[1] + r[2]).toLowerCase().includes(q));
  const sr = st.salary || {};
  M().innerHTML = `
  <section class="card">
    <h2>월 목표</h2>
    <div class="grid2">
      <label for="sInc">월 급여(실수령)<input id="sInc" type="number" inputmode="numeric" value="${st.income}"></label>
      <label for="sAvail">쓸 돈 상한(선택)<input id="sAvail" type="number" inputmode="numeric" value="${st.available}" placeholder="0 = 안 씀"></label>
    </div>
    <div class="calc">
      <div><span>월 급여</span><span class="n">${fmt(st.income)}</span></div>
      <div><span>− 고정 지출</span><span class="n">${fmt(pl.fixC)}</span></div>
      <div><span>− 정기 저축 <span class="muted">(저축률 ${st.income ? Math.round(pl.fixS / st.income * 100) : 0}%)</span></span><span class="n">${fmt(pl.fixS)}</span></div>
      ${st.available > 0 && st.available < pl.calc ? `<div class="muted"><span>= ${fmt(pl.calc)} → 상한 적용</span><span></span></div>` : ""}
      <div class="tot"><span>월 한도</span><span class="n">${fmt(pl.limit)}</span></div>
    </div>
  </section>
  <section class="card">
    <h2>고정비 · 정기 저축</h2>
    <div id="fixT" class="fixlist">
      ${["소비", "저축"].map(kind => { const items = st.fixed.map((f, i) => [f, i]).filter(([f]) => (f.kind || "소비") === kind); if (!items.length) return "";
        return `<div class="fxhead"><span>${kind === "소비" ? "고정 지출" : "정기 저축"}</span><span class="n">${fmt(items.reduce((a, [f]) => a + (+f.amt || 0), 0))}</span></div>` + items.map(([f, i]) => { const subs = CAT[kind === "저축" ? SAVE_BIG : "고정비(참고)"].subs; return `<details class="fx" ${S.fxOpen === i ? "open" : ""} data-fx="${i}">
        <summary><span><span class="fxn">${esc(f.name)}</span><span class="fxs">매월 ${f.day}일${f.sub && f.sub !== f.name ? " · " + esc(f.sub) : ""}</span></span><span class="n">${fmt(f.amt)}</span><span class="fxa" aria-hidden="true">›</span></summary>
        <div class="fxedit">
          <div class="row" style="flex-wrap:nowrap"><input data-i="${i}" data-k="name" value="${esc(f.name)}" aria-label="항목 이름"><button data-del="${i}" class="danger" aria-label="삭제" style="flex:none;white-space:nowrap">삭제</button></div>
          <div class="fixgrid">
            <label>일<input data-i="${i}" data-k="day" type="number" inputmode="numeric" value="${f.day}"></label>
            <label>금액<input data-i="${i}" data-k="amt" type="number" inputmode="numeric" value="${f.amt}"></label>
            <label>구분<select data-i="${i}" data-k="kind"><option ${f.kind === "소비" ? "selected" : ""}>소비</option><option ${f.kind === "저축" ? "selected" : ""}>저축</option></select></label>
            <label>소분류<select data-i="${i}" data-k="sub"><option value="">자동</option>${subs.map(x => `<option ${x.n === f.sub ? "selected" : ""}>${esc(x.n)}</option>`).join("")}</select></label>
          </div>
          ${kind === "저축" ? `<label>받는 계좌 (뱅샐에 연결된 적금이면 이름 일부)<input data-i="${i}" data-k="account" value="${esc(f.account || "")}" placeholder="예: 청년미래적금"></label>` : ""}
        </div></details>`; }).join(""); }).join("")}
    </div>
    <div class="row" style="margin-top:8px"><button id="addFix">+ 고정비 추가</button></div>
    <p class="note">결제일 ±2일에 같은 금액이 나가면 이 항목으로 분류해요. ‘받는 계좌’를 적으면(뱅샐에 연결된 적금 등) 돈이 그 계좌로 들어온 쪽만 저축으로 세고, 보내는 쪽은 ‘내 돈 이동’이 돼요.</p>
  </section>
  <section class="card">
    <h2>대분류 월 예산 · 합계 <span class="n">${fmt(CATS.filter(c => c.type === "지출" && c.inLimit).reduce((a, c) => a + (+st.budgets[c.big] || 0), 0))}</span> / 한도 <span class="n">${fmt(pl.limit)}</span></h2>
    <div class="grid2">${CATS.filter(c => c.type === "지출" && c.inLimit).map(c => `<label for="b-${esc(c.big)}">${esc(c.big)}<input id="b-${esc(c.big)}" data-b="${esc(c.big)}" type="number" value="${st.budgets[c.big] || 0}"></label>`).join("")}</div>
  </section>
  <section class="card">
    <h2>백업 · 저장 위치</h2>
    <p class="small muted">모든 내역과 설정은 이 폰 안에만 저장돼요(서버로 보내지 않음). 폰을 바꾸거나 앱을 지우기 전에 백업 파일을 받아 두세요.</p>
    <div class="row"><button id="bkOut" class="primary">백업 파일 받기</button>
    <label class="btn" for="bkIn" style="width:auto;color:inherit">설정·백업 파일 넣기<input id="bkIn" type="file" accept=".json,application/json" class="hidden"></label></div>
    <p class="small muted" id="bkInfo">${lsGet("lastBackup") ? "마지막 백업: " + esc(lsGet("lastBackup")) : "아직 백업한 적 없어요"}</p>
  </section>  <details class="adv" ${S.advOpen ? "open" : ""}><summary>고급 설정 <span class="small" style="font-weight:400">· 카드 실적, 출장, 규칙, 학습</span></summary>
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
    <h2>내 계좌·이름</h2>
    <div class="grid2">
      <label for="sSelf">내 이름(마스킹 포함, 쉼표로)<input id="sSelf" value="${esc(list2s(st.selfNames))}" placeholder="예: 홍길동, 홍*동"></label>
      <label for="sExcl">가져오지 않을 계좌(내 돈 아님)<input id="sExcl" value="${esc(list2s(st.excludeAccounts))}"></label>
      <label for="sAsk">매번 물어볼 가맹점 추가<input id="sAsk" value="${esc(list2s(st.askExtra))}"></label>
      <label for="sTravel">여행 전용 통장·카드(자동 한도 제외)<input id="sTravel" value="${esc(list2s(st.travelPays))}" placeholder="나중에 만들면 이름 입력"></label>
    </div>
    <p class="note">기본으로 매번 물어보는 가맹점: ${esc([...APP.ASK].join(", "))}</p>
  </section>
  <section class="card">
    <h2>급여 규칙</h2>
    <div class="grid3">
      <label for="sKw">입금 이름(회사)<input id="sKw" value="${esc(sr.kw || "")}"></label>
      <label for="sFrom">급여일 범위 시작<input id="sFrom" type="number" value="${sr.fromDay || 13}"></label>
      <label for="sTo">끝<input id="sTo" type="number" value="${sr.toDay || 15}"></label>
      <label for="sMin">급여 최소액<input id="sMin" type="number" value="${sr.min || 0}"></label>
      <label for="sAdv">출장 선입금 기준<input id="sAdv" type="number" value="${sr.advMin || 0}"></label>
    </div>
    <p class="note">급여일 범위의 ‘최소액 이상 첫 입금 1건’ = 급여. 최소액 미만 = 회사 환급(받을 돈에서 빠짐). 선입금 기준 이상(급여 제외) = 출장 선입금, 같은 달 두 번째 큰 입금 = 노란색 확인.</p>
  </section>
  <section class="card">
    <h2>금액 규칙 (가맹점 + 금액 범위)</h2>
    <div class="list">${(st.amountRules || []).map((r, i) => rowLine(`‘${esc(r.kw)}’ ${fmt(r.min)}~${r.max ? fmt(r.max) : "∞"}원${r.dir ? (r.dir === "in" ? " 받은 돈" : " 보낸 돈") : ""} → ${esc(r.big)}${r.sub ? " · " + esc(r.sub) : ""}${r.memo ? ` <span class="muted">메모 ${esc(r.memo)}</span>` : ""}${r.ask ? ' <span class="chip c-un">확인</span>' : ""}`, `data-ardel="${i}"`)).join("") || `<p class="muted small">없어요.</p>`}</div>
    <div class="grid3" style="margin-top:8px">
      <label for="aK">가맹점 포함<input id="aK"></label><label for="aMin">최소<input id="aMin" type="number"></label><label for="aMax">최대(비우면 ∞)<input id="aMax" type="number"></label>
      <label for="aB">대분류<select id="aB">${bigOpts("")}</select></label><label for="aS">소분류<select id="aS"></select></label><label for="aMemo">메모(빈 칸일 때)<input id="aMemo"></label>
    </div>
    <div class="row" style="margin-top:8px"><button id="addAR">금액 규칙 추가</button></div>
  </section>
  <section class="card">
    <h2>카드 실적</h2>
    <div class="list">${(st.cards || []).map((c, i) => rowLine(`${i + 1}. ${esc(c.name || c.match)} (결제수단에 ‘${esc(c.match)}’) · 목표 ${fmt(c.target)}원`, `data-cdel="${i}"`)).join("") || `<p class="muted small">없어요.</p>`}</div>
    <div class="grid3" style="margin-top:8px"><label for="cM">결제수단 이름 포함<input id="cM"></label><label for="cN">표시 이름<input id="cN"></label><label for="cT">월 목표<input id="cT" type="number" value="300000"></label></div>
    <div class="row" style="margin-top:8px"><button id="addCard">카드 추가</button><span class="small muted">위에 있는 카드부터 채우라고 알려줘요.</span></div>
  </section>
  <section class="card">
    <h2>출장 기간</h2>
    <div class="list">${(st.trips || []).map((t, i) => rowLine(`${esc(t.from)} ~ ${esc(t.to)}${t.done ? ' <span class="muted">정산 끝</span>' : ' <span class="chip c-claim">진행 중</span>'}`, `data-tdel="${i}"`)).join("") || `<p class="muted small">없어요.</p>`}</div>
    <div class="grid3" style="margin-top:8px"><label for="tF">시작<input id="tF" type="date"></label><label for="tT">끝<input id="tT" type="date"></label>
    <div class="row" style="align-self:end"><button id="tSave" class="primary">출장 추가</button></div></div>
    <p class="note">기간 안의 지출은 ‘회사 청구 · 출장 경비’로 자동 분류(학습 안 함). 지난 출장도 추가하면 그 기간이 바뀌어요. 홈 맨 아래 정산 칸은 ‘정산 끝’을 누를 때까지 보여요.</p>
    <label for="sClaim" style="margin-top:8px">회사 받을 돈 계산 시작일 (비우면 전체 기간)<input id="sClaim" type="date" value="${esc(st.claimSince || "")}"></label>
  </section>
  <section class="card">
    <h2>내 키워드 규칙</h2>
    <div class="grid3">
      <label for="rK">키워드(포함)<input id="rK" placeholder="예: 화로구이"></label>
      <label for="rB">대분류<select id="rB">${bigOpts("")}</select></label>
      <label for="rS">소분류<select id="rS"></select></label>
    </div>
    <div class="row" style="margin-top:8px"><button id="addRule">규칙 추가</button></div>
    <div class="list" style="margin-top:6px">${(st.rules || []).map((r, i) => rowLine(`‘${esc(r[0])}’ → ${esc(r[1])}${r[2] ? " · " + esc(r[2]) : ""}`, `data-rdel="${i}"`)).join("") || `<p class="muted small">아직 없어요.</p>`}</div>
  </section>
  <section class="card">
    <h2>기본 규칙 ${RULES0.length}개 · 끈 것 ${off.size}개</h2>
    <input id="rQ" placeholder="키워드·분류로 찾기" value="${esc(S.ruleQ)}" aria-label="기본 규칙 찾기">
    <div class="list rules">${!q ? `<p class="muted small" style="margin:6px 0 0">찾을 키워드를 입력하면 규칙이 나와요.</p>` : shown.slice(0, 60).map(r => `<div class="row small" style="padding:5px 0;border-top:1px solid var(--line);${off.has(r[0]) ? "opacity:.45" : ""}"><span>‘${esc(r[0].replace(/^re:/, "패턴 "))}’ → ${esc(r[1])}${r[2] ? " · " + esc(r[2]) : ""}${r[3] === "in" ? ' <span class="muted">(받은 돈만)</span>' : r[3] === "tr" ? ' <span class="muted">(이체만)</span>' : ""}</span><span class="spacer"></span><button data-tog="${esc(r[0])}">${off.has(r[0]) ? "켜기" : "끄기"}</button></div>`).join("") || `<p class="muted small">찾는 규칙이 없어요.</p>`}</div>
    <p class="note">키워드가 여러 개 걸리면 이름 앞쪽에 나온 것 → 더 긴 것이 이겨요. 이름 끝의 ‘○○점’과 괄호 안 글자는 비교하지 않아요.</p>
  </section>
  <section class="card">
    <details class="more"><summary><strong style="color:var(--ink)">학습한 가맹점 ${Object.keys(S.learned).length}개</strong> · 소분류 학습 ${Object.keys(S.learnedSub).length}개 · 눌러서 보기</summary>
    <div class="list">${Object.entries(S.learned).map(([k, v]) => `<div class="row small" style="padding:6px 0;border-top:1px solid var(--line)"><span>${esc(k)} → ${esc(v[0])}${v[1] ? " · " + esc(v[1]) : ""}</span><span class="spacer"></span><button data-ldel="${esc(k)}" class="danger">잊기</button></div>`).join("") || `<p class="muted small">내역에서 분류를 고치면 여기에 쌓여요.</p>`}</div></details>
  </section>
  <section class="card">
    <h2>전체 다시 분류</h2>
    <p class="small muted">규칙·고정비·급여 설정을 바꾼 뒤 누르면 모든 달을 다시 분류해요. 직접 고친 내역(수동)은 그대로 둬요.</p>
    <button id="reAll" class="primary">전체 다시 분류</button>
  </section>
  </details>`;
  const re = () => { S.advOpen = $(".adv")?.open; const y = window.scrollY; renderSettings(); window.scrollTo(0, y); };
  $("#bkOut").onclick = () => { const d = ymd(new Date()); downloadFile(`가계부_백업_${d}.json`, backupJson(), "application/json"); lsSet("lastBackup", d); $("#bkInfo").textContent = "마지막 백업: " + d; };
  $("#bkIn").onchange = async e => { const f = e.target.files[0]; if (!f) return; try{ toast(applyFile(await readJsonFile(f))); S.key = periodKey(ymd(new Date())); re(); }catch(err){ toast(err.message || "파일을 읽지 못했어요"); } };
  const num = (id, k, f = v => v) => { $(id).onchange = e => { st[k] = f(Number(e.target.value)); save("settings"); re(); }; };
  num("#sInc", "income"); num("#sAvail", "available"); num("#sStart", "startDay", v => Math.min(28, Math.max(1, Math.round(v) || 1)));
  num("#sFri", "friW"); num("#sWk", "wkndW"); num("#sCau", "caution", v => v / 100);
  const lst = (id, k) => { $(id).onchange = e => { st[k] = s2list(e.target.value); save("settings"); toast("저장했어요 · 적용하려면 ‘전체 다시 분류’"); }; };
  lst("#sSelf", "selfNames"); lst("#sExcl", "excludeAccounts"); lst("#sAsk", "askExtra"); lst("#sTravel", "travelPays");
  const salary = () => { st.salary = { kw: $("#sKw").value.trim(), fromDay: +$("#sFrom").value, toDay: +$("#sTo").value, min: +$("#sMin").value, advMin: +$("#sAdv").value || Infinity }; if (!st.salary.kw) st.salary = null; save("settings"); toast("저장했어요 · 적용하려면 ‘전체 다시 분류’"); };
  ["#sKw", "#sFrom", "#sTo", "#sMin", "#sAdv"].forEach(id => $(id).onchange = salary);
  M().querySelectorAll("details.fx > summary").forEach(sm => sm.onclick = () => { const d = sm.parentElement, i = +d.dataset.fx; S.fxOpen = d.open ? null : i; M().querySelectorAll("details.fx").forEach(o => o !== d && (o.open = false)); });
  M().querySelectorAll("#fixT [data-k]").forEach(el => el.onchange = e => { const i = +el.dataset.i, k = el.dataset.k; st.fixed[i][k] = ["name", "kind", "sub", "account"].includes(k) ? e.target.value : Number(e.target.value); if (k === "kind") st.fixed[i].sub = ""; save("settings"); re(); });
  M().querySelectorAll("[data-del]").forEach(el => el.onclick = () => { st.fixed.splice(+el.dataset.del, 1); S.fxOpen = null; save("settings"); re(); });
  $("#addFix").onclick = () => { st.fixed.push({ day: 1, name: "새 항목", amt: 0, kind: "소비", sub: "", account: "" }); S.fxOpen = st.fixed.length - 1; save("settings"); re(); };
  M().querySelectorAll("[data-b]").forEach(el => el.onchange = e => { st.budgets[el.dataset.b] = Number(e.target.value); save("settings"); re(); });
  const fillSubs = (bSel, sSel) => { $(sSel).innerHTML = `<option value="">(자동)</option>` + (CAT[$(bSel).value]?.subs || []).map(s => `<option>${esc(s.n)}</option>`).join(""); };
  $("#rB").onchange = () => fillSubs("#rB", "#rS"); fillSubs("#rB", "#rS");
  $("#aB").onchange = () => fillSubs("#aB", "#aS"); fillSubs("#aB", "#aS");
  $("#addRule").onclick = () => { const k = $("#rK").value.trim(); if (!k) return toast("키워드를 입력해 주세요"); (st.rules ||= []).push([k, $("#rB").value, $("#rS").value, ""]); save("settings"); toast("추가했어요 · 적용하려면 ‘전체 다시 분류’"); re(); };
  M().querySelectorAll("[data-rdel]").forEach(el => el.onclick = () => { st.rules.splice(+el.dataset.rdel, 1); save("settings"); re(); });
  $("#addAR").onclick = () => { const kw = $("#aK").value.trim(); if (!kw) return toast("가맹점 이름을 입력해 주세요");
    (st.amountRules ||= []).push({ kw, min: +$("#aMin").value || 0, max: +$("#aMax").value || 0, dir: "", big: $("#aB").value, sub: $("#aS").value, memo: $("#aMemo").value.trim(), ask: false }); save("settings"); toast("추가했어요 · 적용하려면 ‘전체 다시 분류’"); re(); };
  M().querySelectorAll("[data-ardel]").forEach(el => el.onclick = () => { st.amountRules.splice(+el.dataset.ardel, 1); save("settings"); re(); });
  $("#addCard").onclick = () => { const m = $("#cM").value.trim(); if (!m) return toast("결제수단 이름을 입력해 주세요"); (st.cards ||= []).push({ match: m, name: $("#cN").value.trim() || m, target: +$("#cT").value || 0 }); save("settings"); re(); };
  M().querySelectorAll("[data-cdel]").forEach(el => el.onclick = () => { st.cards.splice(+el.dataset.cdel, 1); save("settings"); re(); });
  $("#tSave").onclick = () => { const from = $("#tF").value, to = $("#tT").value; if (!from || !to || to < from) return toast("시작·끝 날짜를 확인해 주세요"); (st.trips ||= []).push({ from, to, done: to < ymd(new Date()) && from < ymd(new Date(Date.now() - 60 * 86400000)) }); const n = reclassifyAll(); saveAll(); toast(`출장 추가 · ${n}건 다시 분류`); re(); };
  M().querySelectorAll("[data-tdel]").forEach(el => el.onclick = () => { st.trips.splice(+el.dataset.tdel, 1); const n = reclassifyAll(); saveAll(); toast(`출장 삭제 · ${n}건 다시 분류`); re(); });
  $("#sClaim").onchange = e => { st.claimSince = e.target.value; save("settings"); toast("저장했어요"); };
  $("#rQ").oninput = e => { S.ruleQ = e.target.value; const pos = e.target.selectionStart; re(); const el = $("#rQ"); el.focus(); el.setSelectionRange(pos, pos); };
  M().querySelectorAll("[data-tog]").forEach(el => el.onclick = () => { const k = el.dataset.tog, s = new Set(st.disabledRules || []); s.has(k) ? s.delete(k) : s.add(k); st.disabledRules = [...s]; save("settings"); re(); });
  M().querySelectorAll("[data-ldel]").forEach(el => el.onclick = () => { delete S.learned[el.dataset.ldel]; save("learned"); re(); });
  $("#reAll").onclick = () => { const n = reclassifyAll(); saveAll(); toast(`다시 분류했어요 · 바뀐 내역 ${n}건`); re(); };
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
$("#prevM").onclick = () => { S.key = shiftKey(S.key, -1); S.pickDay = null; render(); };
$("#nextM").onclick = () => { S.key = shiftKey(S.key, 1); S.pickDay = null; render(); };
window.addEventListener("hashchange", () => { const v = location.hash.slice(1); if (["home","cal","list","import","settings"].includes(v) && v !== S.view){ S.view = v; render(); } });

(async function start(){
  const v = location.hash.slice(1); if (["home","cal","list","import","settings"].includes(v)) S.view = v;
  S.key = periodKey(ymd(new Date()));
  try{ loadAll(); }catch(e){ toast("저장된 내역을 불러오지 못했어요."); }
  try{ if (allTx().length || S.settings.configured){ const mg = migrate(); if (mg){ saveAll(); toast(`새 버전 적용 · 다시 분류 ${mg.changed}건${mg.removed ? ` · 제외 계좌 ${mg.removed}건 정리` : ""}`); } } else S.settings.dataVersion = DATA_VERSION; }catch(e){ console.error(e); toast("새 버전 적용 중 문제가 생겼어요. 백업 파일로 복원해 주세요."); }
  try{ navigator.storage?.persist?.(); }catch(e){}
  if ("serviceWorker" in navigator){
    // 새 버전이 올라오면 앱을 열 때 바로 바꿔 끼우고 한 번만 새로고침
    const had = !!navigator.serviceWorker.controller; let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded){ reloaded = true; location.reload(); } });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => r.update()).catch(() => {});
  }
  render();
})();
