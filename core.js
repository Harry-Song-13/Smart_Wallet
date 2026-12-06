/* 가계부 핵심 로직 (화면 없음) — 분류·학습키·계산·데이터 이전
   개인 숫자·이름은 여기 없음. 전부 설정(settings)에서 읽음. */
const CATS = APP.CATS, RULES0 = APP.RULES;
const CAT = Object.fromEntries(CATS.map(c => [c.big, c]));
const SUBRULES = APP.SUBRULES, DEFAULT_SUB = APP.DEFAULT_SUB;
const DATE_BIG = "연애·데이트", CLAIM_BIG = "회사 청구(선결제)", CLAIM_IN = "교통비 지원금 입금";
const TRIP_SUB = "출장 경비", ADV_SUB = "출장비 선입금", SAVE_BIG = "저축·투자", MOVE_BIG = "내 돈 이동";
const DATA_VERSION = 3;

// 뱅크샐러드 대분류 → 내 분류 (규칙·학습에 안 걸릴 때만)
const BS_MAP = {
  "식비":["식비","외식(혼밥·식당)"], "카페/간식":["식비","커피"], "카페·간식":["식비","커피"],
  "술/유흥":["친구·동료","친구 술자리"], "생활":["생활","생필품"], "온라인쇼핑":["생활",""],
  "패션/쇼핑":["쇼핑·뷰티",""], "뷰티/미용":["쇼핑·뷰티",""], "교통":["교통","대중교통(교통카드 충전)"],
  "자동차":["교통","주유"], "주거/통신":["고정비(참고)",""], "의료/건강":["건강·운동",""],
  "금융":["금융·기타",""], "문화/여가":["취미·자기계발",""], "여행/숙박":["여행",""], "교육/학습":["취미·자기계발",""],
  "경조/선물":["가족·경조사",""], "반려동물":["금융·기타","기타 지출"]
};
const BS_SUB = {"커피/음료":["식비","커피"],"베이커리":["식비","디저트·베이커리"],"배달":["식비","배달·포장"],
  "편의점":["식비","편의점"],"마트":["식비","장보기·식재료"],"택시":[CLAIM_BIG,"업무 택시"],"대중교통":["교통","대중교통(교통카드 충전)"],
  "주유":["교통","주유"],"주차":["교통","주차·통행료"],"영화":["취미·자기계발","영화·공연(개인)"],"게임":["취미·자기계발","게임 캐시·충전"],
  "숙박":["여행","숙소"],"숙박비":["여행","숙소"],"항공":["여행","항공"],"병원":["건강·운동","병원·진료"],"약국":["건강·운동","약국"],
  "헤어":["쇼핑·뷰티","헤어컷·펌"],"화장품":["쇼핑·뷰티","스킨케어·화장품"],"의류":["쇼핑·뷰티",""],"신발":["쇼핑·뷰티","신발"]};

const DEFAULT_SETTINGS = {
  configured: false, dataVersion: DATA_VERSION,
  income: 0, available: 0, startDay: 1, friW: 1.2, wkndW: 1.5, caution: 0.9,
  fixed: [],            // {day, name, amt, kind:"소비"|"저축", sub, account}
  budgets: {}, rules: [],
  selfNames: [],        // 내 이름(마스킹 포함) — 이 이름끼리 오간 이체는 '내 돈 이동'
  excludeAccounts: [],  // 가져오지 않을 계좌(내 돈이 아닌 통장)
  askExtra: [],         // 매번 물어볼 가맹점 추가
  amountRules: [],      // {kw, min, max, dir, big, sub, memo, ask}
  salary: null,         // {kw, fromDay, toDay, min, advMin}
  cards: [],            // {match, name, target}
  trips: [],            // [{from, to, done}] 출장 기간들
  claimSince: "",       // 회사 받을 돈 계산 시작일(비우면 전체)
  travelPays: [],       // 여행 전용 통장·카드(결제수단 이름) → 자동 한도 제외
  disabledRules: []     // 끈 기본 규칙 키워드
};
const S = { settings: structuredClone(DEFAULT_SETTINGS), learned: {}, learnedSub: {}, months: {} };

const fmt = n => (Math.round(n) || 0).toLocaleString("ko-KR");
const norm = s => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseD = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };
const dayDiff = (a, b) => Math.round((parseD(a) - parseD(b)) / 86400000);

/* ---------- 이름 정리 ---------- */
// 바뀌는 숫자 지우기: 날짜·N회차·한글 옆 짧은 숫자(카드 뒷자리·월·순번). 8자리 이상 숫자, 영문 뒤 숫자(GS25)는 유지
function stripNums(x){
  return x.replace(/\d+\s*회차/g, " ")
    .replace(/(^|[^0-9A-Za-z])20\d{2}[.\-\/]?(0[1-9]|1[0-2])([.\-\/]?\d{1,2})?(?!\d)/g, "$1 ")
    .replace(/(^|[^0-9A-Za-z])\d{1,2}[.\/]\d{1,2}(?!\d)/g, "$1 ")
    .replace(/(^|[^0-9A-Za-z])\d{1,7}(?=[가-힣\s,]|$)/g, (m, p) => p + " ")
    .replace(/([가-힣])\d{1,7}(?!\d)/g, "$1");
}
// 학습 키: 괄호·주식회사·결제대행 앞머리·마지막 '○○점'·바뀌는 숫자·공백 제거
function mkey(s){
  let x = String(s || "").replace(/[\(（][^\)）]*[\)）]/g, " ");
  if (x.includes("*")){
    const i = x.lastIndexOf("*"), pre = x.slice(0, i).trim(), post = x.slice(i + 1).trim();
    if (/^[A-Za-z0-9\-]+$/.test(post) && /\d/.test(post) && /[A-Za-z]/.test(pre)) x = pre;      // AIRBNB * HMABC123
    else if (/^[A-Za-z0-9 .\-_]+$/.test(pre) && /[A-Za-z]{2}/.test(pre) && post) x = post;        // KCP*가맹점 → 가맹점
    // 그 외(김*규 같은 마스킹 이름)는 그대로
  }
  x = stripNums(x.replace(/주식회사/g, " ")).replace(/[,]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  const parts = x.split(" ").filter(Boolean);
  if (parts.length > 1 && /점$/.test(parts[parts.length - 1])) parts.pop();
  return parts.join("");
}
// 예전 학습 키를 새 규칙으로 다시 정리
function rekey(k){ return mkey(k); }
// 규칙 비교용 이름: 괄호 내용·(주)·주식회사·마지막 지점명 제거 → '병원점' 같은 지점명에 안 걸림
function matchName(s){
  let x = String(s || "").replace(/[\(（][^\)）]*[\)）]/g, "").replace(/주식회사/g, " ").replace(/\s+/g, " ").trim();
  const parts = x.split(" ");
  if (parts.length > 1 && /점$/.test(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}

/* ---------- 거래 성격 ---------- */
const typeOf = big => big ? (CAT[big]?.type || "지출") : "지출";
const isIn = tx => tx.bt === "수입" || (tx.bt === "이체" && tx.dir === "in");
const isOut = tx => tx.bt === "지출" || (tx.bt === "이체" && tx.dir === "out");
const hasAny = (s, list) => (list || []).some(k => k && String(s || "").includes(k));
function isSelf(tx){ return hasAny(tx.m, S.settings.selfNames); }
function isExcludedPay(pay){ return hasAny(pay, S.settings.excludeAccounts); }
function isAsk(m){
  const n = matchName(m).toUpperCase();
  if ((APP.ASK_EXCEPT || []).some(k => String(m).toUpperCase().includes(k.toUpperCase()))) return false;
  return [...(APP.ASK || []), ...(S.settings.askExtra || [])].some(k => k && n.includes(k.toUpperCase()));
}
function inTrip(tx){ return (S.settings.trips || []).some(t => t.from && t.to && tx.d >= t.from && tx.d <= t.to); }
function activeTrip(){ return [...(S.settings.trips || [])].filter(t => !t.done).sort((a, b) => b.from.localeCompare(a.from))[0] || null; }
function isFee(tx){ return /수수료/.test(tx.m) || /수수료/.test(tx.bsSub || ""); }

/* ---------- 규칙 ---------- */
function rulesAll(){
  const off = new Set(S.settings.disabledRules || []);
  return [...(S.settings.rules || []).map(r => [r[0], r[1], r[2], r[3] || "", "내 규칙"]), ...RULES0.filter(r => !off.has(r[0])).map(r => [...r, "기본 규칙"])];
}
function ruleOk(opt, tx){
  if (opt === "in") return isIn(tx);
  if (opt === "tr") return tx.bt === "이체";
  return true;
}
// 가장 앞에 나온 키워드 → 같으면 긴 키워드 → 같으면 먼저 적힌 규칙(내 규칙 우선)
function keywordHit(tx){
  const name = matchName(tx.m), low = name.toLowerCase(), raw = String(tx.m || "");
  let best = null;
  for (const [kw, big, sub, opt, from] of rulesAll()){
    if (!kw || !CAT[big] || !ruleOk(opt, tx)) continue;
    let pos = -1, len = kw.length;
    if (kw.startsWith("re:")){ try{ const m = new RegExp(kw.slice(3), "i").exec(name) || new RegExp(kw.slice(3), "i").exec(raw); if (m){ pos = m.index; len = m[0].length; } }catch(e){} }
    else pos = low.indexOf(kw.toLowerCase());
    if (pos < 0) continue;
    if (!best || pos < best.pos || (pos === best.pos && len > best.len)) best = { pos, len, kw, big, sub, from };
  }
  return best;
}
// 저축 계좌가 뱅샐에 연결돼 있으면(돈이 들어오는 쪽이 보이면) 그쪽만 저축으로 셈
const SAVE_PAY = { "주택청약": /청약/, "청년미래적금": /청년미래적금|청년도약/, "ISA": /ISA/i };
function savingsFromPay(tx){
  if (tx.bt !== "이체" || tx.dir === "out") return null;
  for (const f of S.settings.fixed || []) if (f.kind === "저축" && f.account && String(tx.pay).includes(f.account)) return f.sub || f.name;
  for (const [sub, re] of Object.entries(SAVE_PAY)) if (re.test(tx.pay)) return sub;
  return null;
}

/* ---------- 전체 문맥(급여 1건, 연결된 저축 계좌) ---------- */
function buildCtx(rows){
  const st = S.settings, ctx = { salaryIds: new Set(), savePays: new Set() };
  for (const t of rows) for (const [sub, re] of Object.entries(SAVE_PAY)) if (t.bt === "이체" && re.test(t.pay)) ctx.savePays.add(sub);
  for (const f of st.fixed || []) if (f.kind === "저축" && f.account && rows.some(t => String(t.pay).includes(f.account))) ctx.savePays.add(f.sub || f.name);
  const sr = st.salary;
  if (sr && sr.kw){
    const first = {};
    for (const t of [...rows].sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t))){
      if (!isIn(t) || !t.m.replace(/\s/g, "").includes(sr.kw.replace(/\s/g, "")) || t.src === "수동") continue;
      const day = +t.d.slice(8), amt = Math.abs(t.a);
      if (amt >= sr.min && day >= sr.fromDay && day <= sr.toDay && !first[t.d.slice(0, 7)]){ first[t.d.slice(0, 7)] = 1; ctx.salaryIds.add(t.id); }
    }
  }
  return ctx;
}

/* ---------- 분류 ---------- */
// 순서: 수동 > 학습 > (제외 계좌는 가져올 때 뺌) > 날짜·금액 규칙 > 충전 > 매번 지정 > 출장 > 키워드 > 뱅샐 > 미분류
function classify0(tx, ctx){
  const st = S.settings, abs = Math.abs(tx.a), name = tx.m.replace(/\s/g, "");
  const L = S.learned[mkey(tx.m)];
  if (L && !isAsk(tx.m)) return { big: L[0], sub: L[1], src: "학습", rule: "학습: " + mkey(tx.m) };

  // 날짜·금액 규칙
  const sr = st.salary;
  if (sr && sr.kw && isIn(tx) && name.includes(sr.kw.replace(/\s/g, ""))){
    if (ctx.salaryIds.has(tx.id)) return { big: "수입", sub: "급여", src: "규칙", rule: `급여 규칙: ${sr.fromDay}~${sr.toDay}일 첫 ${fmt(sr.min)}원 이상` };
    if (abs < sr.min) return { big: CLAIM_BIG, sub: CLAIM_IN, src: "규칙", rule: `회사 입금 ${fmt(sr.min)}원 미만 → 환급` };
    if (abs >= sr.advMin) return { big: CLAIM_BIG, sub: ADV_SUB, src: "규칙", rule: `회사 입금 ${fmt(sr.advMin)}원 이상 → 출장 선입금(확인)`, ask: true };
    return { big: "수입", sub: "급여", src: "규칙", rule: "급여일 밖·같은 달 두 번째 큰 입금 → 확인", ask: true };
  }
  for (const r of st.amountRules || []){
    if (!r.kw || !name.toUpperCase().includes(r.kw.replace(/\s/g, "").toUpperCase())) continue;
    if (abs < (+r.min || 0) || abs > (+r.max || Infinity)) continue;
    if (r.dir === "in" && !isIn(tx)) continue;
    if (r.dir === "out" && isIn(tx)) continue;
    return { big: r.big, sub: r.sub || "", src: "규칙", rule: `금액 규칙 ‘${r.kw}’ ${fmt(r.min)}~${r.max ? fmt(r.max) : "∞"}`, memo: r.memo || "", ask: !!r.ask };
  }
  // 고정비 목록: 결제일 ±2일 + 같은 금액
  const fx = fixedMatch(tx, ctx);
  if (fx) return fx;
  const sv = savingsFromPay(tx);
  if (sv) return { big: SAVE_BIG, sub: sv, src: "규칙", rule: "저축 계좌로 들어온 돈" };

  // 충전(페이·지역화폐) — 인천e음 같은 '매번 지정'은 제외
  if (/충전/.test(tx.m) && !/인천이음|코나아이/.test(tx.m) && (tx.bt === "이체" || /페이|머니|pay|money|충전 내역/i.test(tx.m)))
    return { big: MOVE_BIG, sub: "페이·지역화폐 충전", src: "규칙", rule: "충전" };

  if (isAsk(tx.m)) return { big: "", sub: "", src: "매번 지정", rule: "매번 지정 가맹점", ask: true };

  if (inTrip(tx) && tx.bt === "지출" && !isFee(tx)) return { big: CLAIM_BIG, sub: TRIP_SUB, src: "출장", rule: "출장 기간" };

  const k = keywordHit(tx);
  if (k){
    // 저축 키워드인데 받는 계좌가 연결돼 있으면 이쪽은 '보내는 쪽'
    if (k.big === SAVE_BIG && ctx.savePays.has(k.sub) && !savingsFromPay(tx)) return { big: MOVE_BIG, sub: "저축 보내는 쪽", src: "규칙", rule: `‘${k.kw}’ 보내는 쪽(받는 계좌 연결됨)` };
    return { big: k.big, sub: k.sub, src: "규칙", rule: `${k.from} ‘${k.kw}’` };
  }
  if (tx.bt === "이체"){
    if (isSelf(tx) || /내계좌/.test(tx.bsBig || "")) return { big: MOVE_BIG, sub: "내 계좌 간 이체", src: "뱅샐", rule: "내 이름·내 계좌 이체" };
    return { big: "", sub: "", src: "미분류", rule: "누구에게 보낸/받은 돈인지 확인" };
  }
  if (tx.bt === "수입") return { big: "수입", sub: "기타 수입", src: "뱅샐", rule: "뱅샐 수입" };
  const bs = BS_SUB[tx.bsSub] || BS_MAP[tx.bsBig];
  if (bs) return { big: bs[0], sub: bs[1], src: "뱅샐", rule: `뱅샐 ${tx.bsBig}${tx.bsSub ? "/" + tx.bsSub : ""}` };
  return { big: "", sub: "", src: "미분류", rule: "" };
}
function fixedMatch(tx, ctx){
  const day = +tx.d.slice(8), abs = Math.abs(tx.a);
  const hits = (S.settings.fixed || []).filter(f => {
    if (!f.amt || +f.amt !== abs) return false;
    const dd = Math.abs(day - f.day); if (Math.min(dd, 31 - dd) > 2) return false;
    if (f.kind === "저축"){
      if (tx.bt !== "이체" || isIn(tx)) return false;
      if (f.account && ctx.savePays.has(f.sub || f.name)) return false; // 받는 계좌가 보이면 그쪽에서 셈
      return true;
    }
    if (/충전|취소|입금/.test(tx.m) || isSelf(tx)) return false;
    return isOut(tx) || (tx.bt === "이체" && !tx.dir);
  });
  if (!hits.length) return null;
  if (hits.length > 1) return { big: "", sub: "", src: "미분류", rule: "고정비 여러 개와 같은 금액 → 직접 선택", ask: true };
  const f = hits[0];
  return f.kind === "저축"
    ? { big: SAVE_BIG, sub: f.sub || f.name, src: "규칙", rule: `고정비 ‘${f.name}’ ${f.day}일 ±2` }
    : { big: "고정비(참고)", sub: f.sub || "기타 고정비", src: "규칙", rule: `고정비 ‘${f.name}’ ${f.day}일 ±2` };
}
function autoSub(m, big){
  if (!big) return "";
  const k = mkey(m);
  if (S.learnedSub[k + "|" + big]) return S.learnedSub[k + "|" + big];
  let hit = ""; const n = matchName(m).toLowerCase();
  for (const [kw, b, s] of SUBRULES) if (b === big && n.includes(kw.toLowerCase())) hit = s;
  return hit || DEFAULT_SUB[big] || "";
}
// 금액 부호: 지출 분류는 나간 돈 +, 돌아온 돈 −
function signFor(tx, big){
  const t = typeOf(big), abs = Math.abs(tx.a);
  if (t === "지출" || t === "청구"){
    if (tx.bt === "수입") return t === "청구" ? abs : -abs;
    if (tx.bt === "이체") return tx.dir === "in" ? (t === "청구" ? abs : -abs) : abs;
    return tx.a;
  }
  return abs;
}
function applyClass(tx, c){
  tx.big = c.big; tx.sub = c.sub || (c.big ? autoSub(tx.m, c.big) : ""); tx.src = c.src; tx.rule = c.rule || "";
  tx.ask = !!c.ask;
  if (c.memo && !tx.memo) tx.memo = c.memo;
  tx.a = signFor(tx, tx.big);
}

/* ---------- 해외승인출금 ↔ 카드 내역 짝 맞추기 ---------- */
function pairOverseas(rows){
  const keep = new Set(rows.filter(w => w.src === "수동" && w.pair).map(w => w.pair));
  for (const t of rows){ if (t.cardOnly && !keep.has(t.id)) t.cardOnly = false; if (t.src !== "수동") t.pair = undefined; }
  const bank = p => String(p || "").replace(/\s/g, "").slice(0, 2).toUpperCase();
  const foreign = c => /[A-Za-z]{3}/.test(c.m) || /해외/.test((c.bsBig || "") + (c.bsSub || ""));
  const cards = rows.filter(t => t.bt === "지출" && t.a > 0 && !/통장/.test(t.pay) && foreign(t));
  for (const w of rows.filter(t => /해외(승인)?(대금)?출금/.test(t.m))){
    w.dir = "out";
    if (w.src === "수동" && w.pair) continue;
    let best = null;
    for (const c of cards){
      if (c.cardOnly || bank(c.pay) !== bank(w.pay)) continue;
      const dd = dayDiff(w.d, c.d); if (dd < 0 || dd > 2) continue;
      const diff = Math.abs(Math.abs(c.a) - Math.abs(w.a)) / Math.abs(w.a); if (diff > 0.05) continue;
      if (!best || diff < best.diff) best = { c, diff };
    }
    if (!best){ if (w.src !== "수동"){ w.ask = true; w.rule = "짝인 해외 카드 결제를 못 찾음 → 카드 내역과 겹치는지 확인"; } continue; }
    const c = best.c; c.cardOnly = true; w.pair = c.id;
    if (w.src !== "수동"){ w.big = c.big; w.sub = c.sub; w.date = c.date; w.src = "짝"; w.rule = `해외 카드 결제 ‘${c.m}’(${c.pay})와 짝`; w.a = Math.abs(w.a); w.ask = false; }
  }
}

/* ---------- 전체 다시 분류 ---------- */
function reclassifyAll(){
  const rows = allTx(), ctx = buildCtx(rows);
  const sig = t => [t.big, t.sub, t.a, !!t.ask].join("|");
  const before = new Map(rows.map(t => [t.id, sig(t)]));
  for (const t of rows){ if (t.src === "수동" || t.src === "예전 분류") continue; applyClass(t, classify0(t, ctx)); }
  pairOverseas(rows);
  return rows.filter(t => before.get(t.id) !== sig(t)).length;
}

/* ---------- 집계 ---------- */
function allTx(){ return Object.values(S.months).flat(); }
function monthOf(d){ return d.slice(0,4) + d.slice(5,7); }
function eff(tx){
  let big = tx.big, sub = tx.sub;
  const t = CAT[big]?.type;
  if (tx.date && big !== DATE_BIG && (t === "지출" || t === "청구" || !big)){
    const m = CAT[big]?.subs.find(x => x.n === sub)?.d;
    sub = m || "기타 데이트 지출"; big = DATE_BIG;
  }
  return { big, sub, type: typeOf(big) };
}
function share(tx){ return tx.split > 1 ? tx.a / tx.split : tx.a; }
function autoEx(tx){ return hasAny(tx.pay, S.settings.travelPays); }
function counted(tx){
  const e = eff(tx);
  if (!tx.big && tx.bt === "이체") return 0; // 누구와 주고받은 돈인지 정하기 전까지는 한도에 안 넣음
  if (e.type !== "지출" || tx.ex || tx.settle || tx.cardOnly || autoEx(tx) || !(CAT[e.big]?.inLimit ?? true)) return 0;
  return share(tx);
}
function needsFix(tx){ return !tx.big || !tx.sub || tx.ask || needsDir(tx); }
function needsDir(tx){ const t = typeOf(tx.big); return tx.bt === "이체" && !tx.dir && (t === "지출" || t === "청구") && tx.src !== "수동"; }

function plan(){
  const st = S.settings;
  const fixC = st.fixed.filter(f => f.kind === "소비").reduce((a, f) => a + (+f.amt || 0), 0);
  const fixS = st.fixed.filter(f => f.kind === "저축").reduce((a, f) => a + (+f.amt || 0), 0);
  const calc = st.income - fixC - fixS;
  const limit = st.available > 0 ? Math.min(calc, st.available) : calc;
  return { fixC, fixS, calc, limit };
}
function friendsOwed(rows){
  const lent = rows.filter(t => t.split > 1).reduce((a, t) => a + t.a - share(t), 0);
  const got = rows.filter(t => t.settle).reduce((a, t) => a + Math.abs(t.a), 0);
  return { lent, got, owed: lent - got };
}
function claimOwed(rows){
  const since = S.settings.claimSince || ""; rows = rows.filter(t => t.d >= since);
  const paid = rows.filter(t => eff(t).type === "청구" && ![CLAIM_IN, TRIP_SUB, ADV_SUB].includes(t.sub)).reduce((a, t) => a + t.a, 0);
  const got = rows.filter(t => t.big === CLAIM_BIG && t.sub === CLAIM_IN).reduce((a, t) => a + Math.abs(t.a), 0);
  return { paid, got, owed: paid - got };
}
function cardUsage(rows, ym){
  return (S.settings.cards || []).map(c => {
    const used = rows.filter(t => t.d.slice(0, 7) === ym && t.bt === "지출" && String(t.pay).includes(c.match)).reduce((a, t) => a + t.a, 0);
    return { ...c, used };
  });
}

/* ---------- 데이터 이전 (v1 → v2) ---------- */
const OLD_SAVE = { "청년도약계좌": [SAVE_BIG, "청년미래적금"], "ISA": [SAVE_BIG, "ISA"], "코인": [SAVE_BIG, "주식·코인 투자"],
  "추가 주식 이체": [SAVE_BIG, "주식·코인 투자"], "유럽 여행 자금": [SAVE_BIG, "유럽 여행 자금"], "주택청약": [SAVE_BIG, "주택청약"],
  "내 계좌 간 이체·페이 충전": [MOVE_BIG, "내 계좌 간 이체"], "카드대금 결제": [MOVE_BIG, "카드대금 결제"] };
const merge = big => (APP.MERGE || {})[big] || big;
const mapOld = (big, sub) => big === "저축·이체" ? (OLD_SAVE[sub] || [MOVE_BIG, "내 계좌 간 이체"]) : [merge(big), sub];
function guessDir(t){
  if (t.bt !== "이체" || t.dir) return t.dir;
  if (t.big === "수입" || t.sub === CLAIM_IN) return "in";
  if (/해외(승인)?(대금)?출금|회차|출금|카드대금/.test(t.m)) return "out";
  if (/^(입금 내역|충전 내역)$|송금 취소|체크취소|당첨금|ATM입금|입금$/.test(t.m)) return "in";
  return undefined;
}
function migrate(){
  const st = S.settings, v = st.dataVersion || 1; let removed = 0;
  if (v >= DATA_VERSION) return null;
  if (v < 2){
    st.fixed = (st.fixed || []).map(f => ({ ...f, name: f.name === "청년도약계좌" ? "청년미래적금" : f.name === "코인" ? "주식·코인 투자" : f.name }));
    for (const k of Object.keys(S.months)){
      const before = S.months[k].length;
      S.months[k] = S.months[k].filter(t => !isExcludedPay(t.pay));
      removed += before - S.months[k].length;
      for (const t of S.months[k]){ t.dir = guessDir(t); [t.big, t.sub] = mapOld(t.big, t.sub); if (t.big && typeOf(t.big) === "지출") t.prev = [t.big, t.sub]; }
    }
    if (st.trip){ st.trips = [{ ...st.trip, done: false }]; delete st.trip; }
  } else {
    for (const t of allTx()) [t.big, t.sub] = mapOld(t.big, t.sub);
  }
  // 대분류 이름 바꾸기·합치기(규칙·학습·예산 포함)
  st.rules = (st.rules || []).map(r => { const [b, s] = mapOld(r[1], r[2]); return [r[0], b, s, r[3] || ""]; });
  st.amountRules = (st.amountRules || []).map(r => ({ ...r, big: mapOld(r.big, r.sub)[0] }));
  const B = {}; for (const [k, val] of Object.entries(st.budgets || {})){ const nk = merge(k); B[nk] = (B[nk] || 0) + (+val || 0); } st.budgets = B;
  const L = {}, LS = {};
  for (const [k, val] of Object.entries(S.learned)){ const nk = v < 2 ? rekey(k) : k; if (nk.replace(/\*/g, "").length < 2) continue; L[nk] = mapOld(val[0], val[1]); }
  for (const [k, val] of Object.entries(S.learnedSub)){ const [mk, big] = k.split("|"); const nk = v < 2 ? rekey(mk) : mk; if (nk.replace(/\*/g, "").length < 2) continue; const [b, sb] = mapOld(big, val); LS[nk + "|" + b] = sb; }
  S.learned = L; S.learnedSub = LS;
  st.dataVersion = DATA_VERSION;
  const changed = reclassifyAll();
  for (const t of allTx()){ if (t.prev && t.src === "매번 지정"){ [t.big, t.sub] = t.prev; t.src = "예전 분류"; t.ask = false; t.rule = "예전 분류 유지(새 내역부터 매번 지정)"; t.a = signFor(t, t.big); } delete t.prev; }
  return { removed, changed };
}

if (typeof module !== "undefined") module.exports = { S, activeTrip, CATS, CAT, mkey, matchName, classify0, buildCtx, applyClass, reclassifyAll, migrate, counted, eff, needsFix, needsDir, plan, friendsOwed, claimOwed, cardUsage, allTx, keywordHit, DEFAULT_SETTINGS, isExcludedPay, pairOverseas };
