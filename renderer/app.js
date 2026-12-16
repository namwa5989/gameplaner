// GameForge 화면. 상태는 cur(열린 프로젝트) 하나, 바뀌면 자동 저장.
const gf = window.gf;
const $ = (s, el = document) => el.querySelector(s);
const MAX_ROUNDS = 10;

let projects = [];
let cur = null;
let tab = "idea";
let openRound = null;
let settings = {};
let busy = new Set();

// ───────────────── 도우미 ─────────────────
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const lines = (t) => String(t || "").split("\n").map((s) => s.replace(/^[-•·\s]+/, "").trim()).filter(Boolean);
const list = (arr) => (arr?.length ? `<ul class="clean">${arr.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="muted">없음</p>`);
const avg = (vals) => {
  const n = vals.map(Number).filter((v) => v >= 1 && v <= 5);
  return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null;
};
const myAvg = (r) => avg(Object.values(r.myScores || {}));
const aiAvg = (r) => avg((r.aiEval?.scores || []).map((s) => s.score));
const fmt = (n) => (n == null ? "-" : n.toFixed(1));

// progress=true면 작업이 끝날 때까지 떠 있다가 withBusy가 닫는다.
function toast(msg, err = false, progress = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show" + (err ? " err" : "");
  toast.progress = progress;
  clearTimeout(toast.timer);
  if (!progress) toast.timer = setTimeout(() => (t.className = ""), err ? 6000 : 2400);
}
function closeProgressToast() {
  if (toast.progress) { $("#toast").className = ""; toast.progress = false; }
}

function getPath(obj, p) { return p.split(".").reduce((o, k) => (o == null ? o : o[k]), obj); }
function setPath(obj, p, v) {
  const keys = p.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys.at(-1)] = v;
}

let saveTimer;
function save() {
  if (!cur) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      cur.updated = await gf.saveProject(cur);
      const item = projects.find((p) => p.id === cur.id);
      if (item) { item.name = cur.idea.name || "(이름 없음)"; item.genre = cur.idea.genre; item.rounds = cur.rounds.length; item.updated = cur.updated; }
      renderSide();
    } catch (e) { toast(`저장 실패: ${e.message}`, true); }
  }, 350);
}

async function withBusy(key, fn) {
  if (busy.has(key)) return;
  busy.add(key);
  render();
  try { await fn(); closeProgressToast(); }
  catch (e) { toast(e.message, true); }
  finally { busy.delete(key); render(); }
}
const isBusy = (k) => busy.has(k);
const btn = (action, label, cls = "", extra = "") =>
  `<button data-action="${action}" class="${cls}${isBusy(action) ? " busy" : ""}" ${isBusy(action) ? "disabled" : ""} ${extra}>${label}</button>`;

function newProjectData() {
  return {
    id: crypto.randomUUID(),
    created: Date.now(),
    idea: { name: "", genre: "", core: "", unique: "", extra: "" },
    source: { path: "", scan: null, pasted: "" },
    blueprint: null,
    art: { prompt: "", url: "", history: [] },
    rounds: [],
  };
}

// ───────────────── 옆 막대 ─────────────────
function renderSide() {
  $("#projectList").innerHTML = projects.length
    ? projects.map((p) => `
      <button class="proj ${cur?.id === p.id ? "on" : ""}" data-open="${p.id}">
        <b>${esc(p.name || "(이름 없음)")}</b>
        <small>${esc(p.genre || "장르 미정")} · ${p.rounds ? `${p.rounds}차 진행` : "기획 중"}</small>
      </button>`).join("")
    : `<p class="muted" style="font-size:13px;padding:0 6px">아직 게임이 없어요.</p>`;
  const prov = { offline: "오프라인 예시", claude: "Claude", openai: "OpenAI", gemini: "Gemini" };
  $("#aiBadge").textContent = `글: ${prov[settings.provider || "offline"]} · 그림: ${prov[settings.imageProvider || "offline"]}`;
}

// ───────────────── 본문 ─────────────────
function render() {
  renderSide();
  const main = $("#main");
  const scrollTop = main.scrollTop;
  if (!cur) {
    main.innerHTML = `<div class="empty-state">
      <h2>GameForge에 오신 걸 환영해요</h2>
      <p>게임 이름·장르·핵심 시스템·차별점을 적으면 AI가 기틀을 짜 주고,<br>1차부터 10차까지 프로토타입을 함께 평가해요.</p>
      <p style="margin-top:20px"><button class="primary" data-action="new">+ 새 게임 시작하기</button></p>
    </div>`;
    return;
  }
  const hasBp = Boolean(cur.blueprint);
  const tabs = [
    ["idea", "① 아이디어", true],
    ["blueprint", "② 기틀", hasBp],
    ["proto", `③ 프로토타입${cur.rounds.length ? ` (${cur.rounds.length}/${MAX_ROUNDS})` : ""}`, hasBp],
    ["sheet", "④ 기획서 한 장", hasBp],
  ];
  if (!hasBp && tab !== "idea") tab = "idea";
  const page = { idea: pageIdea, blueprint: pageBlueprint, proto: pageProto, sheet: pageSheet }[tab]();
  main.innerHTML = `
    <div class="top">
      <div class="row">
        <div>
          <h1>${esc(cur.idea.name || "이름 없는 게임")}</h1>
          <div class="sub">${esc(cur.idea.genre || "장르 미정")}${cur.blueprint?.concept ? ` — ${esc(cur.blueprint.concept)}` : ""}</div>
        </div>
        <div class="spacer"></div>
        <button class="ghost small" data-action="export">내보내기</button>
        <button class="ghost small danger" data-action="delete">삭제</button>
      </div>
      <div class="tabs">${tabs.map(([k, label, ok]) => `<button class="tab ${tab === k ? "on" : ""}" data-tab="${k}" ${ok ? "" : "disabled"}>${label}</button>`).join("")}</div>
    </div>
    <div class="page">${page}</div>`;
  main.scrollTop = scrollTop;
}

// ① 아이디어
function field(bind, label, hint, multiline = false, ph = "") {
  const v = esc(getPath(cur, bind) || "");
  return `<label class="field"><span>${label}</span>${hint ? `<small>${hint}</small>` : ""}
    ${multiline ? `<textarea data-bind="${bind}" rows="3" placeholder="${esc(ph)}">${v}</textarea>` : `<input type="text" data-bind="${bind}" value="${v}" placeholder="${esc(ph)}">`}</label>`;
}

function scanSummary(scan) {
  if (!scan) return "";
  const ext = Object.entries(scan.stats.byExt).slice(0, 8).map(([k, v]) => `${esc(k)} ${v}`).join(" · ");
  return `<div class="scan">
    <div><b>${esc(scan.engine)}</b> · 파일 ${scan.stats.files}개 · 스크립트 ${scan.stats.scriptFiles ?? 0}개</div>
    <div class="muted">${ext}</div>
    ${scan.scripts?.length ? `<div style="margin-top:6px">AI가 읽을 파일: ${scan.scripts.slice(0, 10).map((s) => `<code>${esc(s.path)}</code>`).join(", ")}${scan.scripts.length > 10 ? ` 외 ${scan.scripts.length - 10}개` : ""}</div>` : ""}
    ${scan.notes?.length ? `<div class="muted" style="margin-top:4px">${scan.notes.map(esc).join(" / ")}</div>` : ""}
  </div>`;
}

function pageIdea() {
  return `
  <div class="card stack">
    <h3>게임 아이디어 <small>4칸만 채우면 돼요</small></h3>
    <div class="grid2">
      ${field("idea.name", "게임 이름", "", false, "예: 잿빛 등대")}
      ${field("idea.genre", "장르", "", false, "예: 로그라이트 덱빌딩")}
    </div>
    ${field("idea.core", "핵심 시스템", "플레이어가 가장 많이 하는 행동은 무엇인가요?", true, "예: 등대 불빛을 돌려 안개 속 적을 드러내고 카드로 공격한다")}
    ${field("idea.unique", "차별점", "비슷한 게임과 무엇이 다른가요?", true, "예: 빛이 닿은 곳만 카드 효과가 2배가 된다")}
    ${field("idea.extra", "추가 메모 (선택)", "목표 플랫폼, 개발 인원, 기간, 좋아하는 레퍼런스 등", true)}
  </div>

  <div class="card" id="dropZone">
    <h3>이미 만든 게임이 있나요? <small>선택 — Unity · Godot · Unreal · 웹 · Ren'Py</small></h3>
    <p class="muted" style="margin:0 0 10px">폴더를 이 상자에 끌어다 놓거나 고르면 AI가 파일을 열어 보고 현재 상태까지 반영해요.</p>
    <div class="row">
      <input type="text" data-bind="source.path" value="${esc(cur.source.path)}" placeholder="D:\\MyGame 처럼 경로를 붙여 넣어도 돼요" style="flex:1">
      ${btn("pickSource", "폴더 고르기")}
      ${btn("scanSource", "분석")}
    </div>
    ${scanSummary(cur.source.scan)}
    <details style="margin-top:12px" ${cur.source.pasted ? "open" : ""}>
      <summary class="muted">코드나 기획 메모를 직접 붙여 넣기</summary>
      <textarea data-bind="source.pasted" rows="6" style="margin-top:8px" placeholder="스크립트, 기존 기획서, 패치 노트 등">${esc(cur.source.pasted)}</textarea>
    </details>
  </div>

  <div class="row end" style="margin-top:16px">
    ${cur.blueprint ? `<span class="muted">다시 누르면 기틀을 새로 짜요 (프로토타입 기록은 그대로)</span>` : ""}
    ${btn("blueprint", cur.blueprint ? "기틀 다시 짜기" : "완료 — AI 기틀 짜기", "primary")}
  </div>`;
}

// ② 기틀
function pageBlueprint() {
  const b = cur.blueprint;
  const g = b.graphics;
  const art = cur.art.url
    ? `<img class="art" src="${esc(cur.art.url)}" alt="키 아트">`
    : `<div class="art empty">아직 그림이 없어요</div>`;
  return `
  <div class="card">
    <div class="hero">${esc(b.concept)}</div>
    <p>${esc(b.pitch)}</p>
    <p class="muted" style="margin:0">타깃 · ${esc(b.target)}</p>
  </div>
  ${b.projectRead ? `<div class="card"><h3>현재 프로젝트 읽기</h3><p style="margin:0">${esc(b.projectRead)}</p></div>` : ""}
  <div class="card">
    <h3>핵심 루프</h3>
    <div class="loop">${b.coreLoop.map((s) => `<span>${esc(s)}</span>`).join("<i>→</i>")}<i>↺</i></div>
  </div>
  <div class="card">
    <h3>추천 시스템 <small>필수부터 만들어요</small></h3>
    ${b.systems.map((s) => `<div class="sys"><div class="pri ${esc(s.priority)}">${esc(s.priority)}</div><b>${esc(s.name)}</b><p style="margin:0">${esc(s.why)}</p></div>`).join("")}
  </div>
  <div class="grid2" style="margin-top:16px">
    <div class="card" style="margin:0">
      <h3>그래픽 추천 · ${esc(g.style)}</h3>
      <p style="margin-top:0">${esc(g.why)}</p>
      <div class="palette">${g.palette.map((c) => `<div style="background:${esc(c)}"><span>${esc(c)}</span></div>`).join("")}</div>
      <p class="muted" style="margin-top:28px">참고 · ${g.references.map(esc).join(", ")}</p>
    </div>
    <div class="card" style="margin:0">
      <h3>키 아트 한 장</h3>
      ${art}
      <label class="field" style="margin-top:10px"><small>그림 프롬프트 (영어, 고쳐도 돼요)</small>
        <textarea data-bind="art.prompt" rows="4">${esc(cur.art.prompt)}</textarea></label>
      <div class="row end" style="margin-top:8px">${btn("image", cur.art.url ? "다시 뽑기" : "그림 뽑기", "primary")}</div>
    </div>
  </div>
  <div class="grid2" style="margin-top:16px">
    <div class="card" style="margin:0"><h3>막히기 쉬운 곳</h3>${list(b.risks)}</div>
    <div class="card" style="margin:0"><h3>평가 기준 <small>모든 차수에 똑같이 써요</small></h3>
      ${b.criteria.map((c) => `<div style="margin-bottom:8px"><b class="muted">${esc(c.id)}</b> <input type="text" data-bind="blueprint.criteria.${b.criteria.indexOf(c)}.question" value="${esc(c.question)}"></div>`).join("")}
    </div>
  </div>
  <div class="card">
    <h3>1차 프로토타입 제안</h3>
    <p style="margin-top:0"><b>검증할 것:</b> ${esc(b.firstProto.goal)}</p>
    <div class="grid2"><div><b>만들 것</b>${list(b.firstProto.build)}</div><div><b>확인 방법</b>${list(b.firstProto.test)}</div></div>
    <div class="row end" style="margin-top:12px">
      ${cur.rounds.length ? `<button data-tab="proto">프로토타입 기록 보기 →</button>` : `<button class="primary" data-action="startRound">이걸로 1차 시작</button>`}
    </div>
  </div>`;
}

// ③ 프로토타입
function chart(rounds, light = false) {
  const n = Math.max(rounds.length, 3);
  const W = 640, H = 200, L = 34, R = 16, T = 14, B = 28;
  const x = (i) => L + (n === 1 ? 0 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + ((5 - v) * (H - T - B)) / 4;
  const grid = [1, 2, 3, 4, 5].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${light ? "#d9cfbb" : "#36323f"}"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("");
  const xs = Array.from({ length: n }, (_, i) => `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${i + 1}차</text>`).join("");
  const line = (fn, color) => {
    const pts = rounds.map((r, i) => [i, fn(r)]).filter(([, v]) => v != null);
    if (!pts.length) return "";
    return `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts.map(([i, v]) => `${x(i)},${y(v)}`).join(" ")}"/>` +
      pts.map(([i, v]) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${color}"/>`).join("");
  };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" width="100%">${grid}${xs}${line(myAvg, "#e0a458")}${line(aiAvg, "#7fb7a4")}</svg>`;
}

function pageProto() {
  const rs = cur.rounds;
  if (!rs.length) {
    return `<div class="card empty-state" style="padding:48px"><h2>아직 프로토타입이 없어요</h2>
      <p>기틀의 1차 제안으로 시작해요.</p><button class="primary" data-action="startRound">1차 시작</button></div>`;
  }
  const last = rs.at(-1);
  const canNext = rs.length < MAX_ROUNDS && last.decision !== "중단";
  return `
  <div class="card">
    <div class="row"><h3 style="margin:0">평균 점수 변화</h3><div class="spacer"></div>
      <div class="legend"><span><i style="background:var(--mine)"></i>내 평가</span><span><i style="background:var(--ai)"></i>AI 평가</span></div></div>
    ${chart(rs)}
  </div>
  ${rs.map((r, i) => roundCard(r, i)).reverse().join("")}
  <div class="row end" style="margin-top:16px">
    ${rs.length >= MAX_ROUNDS ? `<span class="muted">10차까지 모두 마쳤어요. ④ 기획서 한 장에서 정리해 보세요.</span>` : ""}
    ${last.decision === "중단" ? `<span class="muted">마지막 차수에서 '중단'을 골랐어요.</span>` : ""}
    ${canNext ? `<button class="primary" data-action="nextRound">${rs.length + 1}차 만들기</button>` : ""}
  </div>`;
}

function roundCard(r, i) {
  const open = openRound === i;
  const crit = cur.blueprint.criteria;
  const ai = r.aiEval;
  const aiScore = (id) => ai?.scores.find((s) => s.id === id);
  const decision = r.decision ? `<span class="badge ${esc(r.decision.split(" ")[0])}">${esc(r.decision)}</span>` : "";
  const head = `<header data-toggle="${i}">
      <div class="no">${r.no}차</div>
      <div class="goal">${esc(r.goal || "목표 미정")}</div>
      <span class="muted" style="font-size:13px">나 ${fmt(myAvg(r))} · AI ${fmt(aiAvg(r))}</span>
      ${decision}<span class="muted">${open ? "▲" : "▼"}</span></header>`;
  if (!open) return `<div class="card round">${head}</div>`;
  const k = `eval:${i}`;
  return `<div class="card round">${head}
    <div class="body stack">
      ${field(`rounds.${i}.goal`, "이번 차수에서 검증할 것", "", false)}
      ${field(`rounds.${i}.built`, "만든 것", "한 줄에 하나씩", true)}
      ${field(`rounds.${i}.notes`, "해 보고 느낀 점 · 테스트 결과", "누가 해 봤는지, 어디서 막혔는지, 몇 판 더 했는지", true)}
      <div>
        <label class="field"><span>이번 빌드 폴더 (선택)</span><small>고르면 AI가 이번 차수 파일까지 읽고 평가해요</small></label>
        <div class="row" style="margin-top:6px">
          <input type="text" data-bind="rounds.${i}.path" value="${esc(r.path || "")}" style="flex:1" placeholder="${esc(cur.source.path || "프로젝트 폴더")}">
          ${btn(`pickRound:${i}`, "폴더 고르기")}${btn(`scanRound:${i}`, "분석")}
        </div>
        ${scanSummary(r.scan)}
      </div>
      <div>
        <b>점수</b> <span class="muted">1 = 전혀 아니다 · 5 = 매우 그렇다</span>
        ${crit.map((c) => {
          const mine = r.myScores?.[c.id];
          const a = aiScore(c.id);
          return `<div class="scoreRow"><div>${esc(c.question)}${a ? `<div class="muted" style="font-size:13px">AI: ${esc(a.reason)}</div>` : ""}</div>
            <div class="dots">${[1, 2, 3, 4, 5].map((v) => `<button data-score="${i}:${c.id}:${v}" class="${mine === v ? "on" : ""}">${v}</button>`).join("")}</div>
            <div class="aiScore">${a ? `AI ${a.score}` : ""}</div></div>`;
        }).join("")}
      </div>
      ${field(`rounds.${i}.myMemo`, "내 총평", "", true)}
      <div class="row">
        <span class="muted">결정</span>
        ${["계속", "방향 전환", "중단"].map((d) => `<button class="small ${r.decision === d ? "primary" : ""}" data-decide="${i}:${d}">${d}</button>`).join("")}
        <div class="spacer"></div>
        ${i === cur.rounds.length - 1 && i > 0 ? `<button class="ghost small danger" data-action="dropRound">이 차수 지우기</button>` : ""}
        ${btn(k, ai ? "AI 다시 평가" : "AI 평가 받기", "primary")}
      </div>
      ${ai ? `<div class="aiBox">
        <h4>AI 평가 · ${esc(ai.decision)} 추천</h4>
        <p style="margin-top:0">${esc(ai.summary)}</p>
        <div class="grid2"><div><b>지킬 것</b>${list(ai.keep)}</div><div><b>고칠 것</b>${list(ai.fix)}</div></div>
        <p style="margin-bottom:4px"><b>${r.no + 1}차 제안:</b> ${esc(ai.nextGoal)}</p>${list(ai.nextBuild)}
      </div>` : ""}
    </div></div>`;
}

// ④ 기획서 한 장
function sheetHtml(imgSrc) {
  const b = cur.blueprint;
  const rs = cur.rounds;
  const last = rs.at(-1);
  const must = b.systems.filter((s) => s.priority !== "나중");
  const later = b.systems.filter((s) => s.priority === "나중");
  return `<article class="sheet">
    <div class="tag">${esc(cur.idea.genre || "")}</div>
    <h1>${esc(cur.idea.name || "이름 없는 게임")}</h1>
    <p style="font-size:17px;margin:6px 0 0"><b>${esc(b.concept)}</b></p>
    ${imgSrc ? `<img class="art" src="${esc(imgSrc)}" alt="">` : ""}
    <p>${esc(b.pitch)}</p>
    <div class="cols">
      <div>
        <h2>핵심 루프</h2><div class="loop">${b.coreLoop.map((s) => `<span>${esc(s)}</span>`).join("<i>→</i>")}</div>
        <h2>차별점</h2><p style="margin:0">${esc(cur.idea.unique)}</p>
        <h2>타깃</h2><p style="margin:0">${esc(b.target)}</p>
        <h2>그래픽 · ${esc(b.graphics.style)}</h2>
        <div class="palette">${b.graphics.palette.map((c) => `<div style="background:${esc(c)};height:26px"></div>`).join("")}</div>
        <p class="muted" style="margin:0">${b.graphics.references.map(esc).join(", ")}</p>
      </div>
      <div>
        <h2>시스템</h2>
        ${must.map((s) => `<div style="margin-bottom:4px"><span class="pri ${esc(s.priority)}" style="display:inline-block;width:40px;margin-right:6px">${esc(s.priority)}</span>${esc(s.name)}</div>`).join("")}
        ${later.length ? `<p class="muted" style="margin:6px 0 0">나중: ${later.map((s) => esc(s.name)).join(", ")}</p>` : ""}
        <h2>위험 요소</h2>${list(b.risks)}
      </div>
    </div>
    <h2>프로토타입 진행 ${rs.length ? `· ${rs.length}차까지` : ""}</h2>
    ${rs.length ? `
      <div class="cols">
        <div>${chart(rs, true)}<p class="muted" style="margin:0;font-size:12px">주황 = 개발자 평균 · 초록 = AI 평균</p></div>
        <div>
          <p style="margin:0"><b>${last.no}차:</b> ${esc(last.goal)}</p>
          <p style="margin:4px 0">결정: ${esc(last.decision || "미정")} · 나 ${fmt(myAvg(last))} / AI ${fmt(aiAvg(last))}</p>
          ${last.aiEval ? `<p style="margin:4px 0"><b>다음:</b> ${esc(last.aiEval.nextGoal)}</p>${list(last.aiEval.fix.slice(0, 3))}` : ""}
        </div>
      </div>` : `<p><b>1차 목표:</b> ${esc(b.firstProto.goal)}</p>${list(b.firstProto.build)}`}
    <p class="muted" style="margin-top:20px;font-size:12px">GameForge로 만든 기획서 · ${new Date().toLocaleDateString("ko-KR")}</p>
  </article>`;
}

function pageSheet() {
  return `<div class="row no-print" style="margin-bottom:16px">
      <span class="muted">한 장짜리 기획서예요. PDF로 저장해서 팀이나 퍼블리셔에게 보내세요.</span><div class="spacer"></div>
      ${btn("saveHtml", "HTML로 저장")}${btn("pdf", "PDF로 저장", "primary")}
    </div>${sheetHtml(cur.art.url)}`;
}

// ───────────────── 동작 ─────────────────
async function openProject(id) {
  try {
    cur = await gf.getProject(id);
    cur.rounds ??= [];
    cur.art ??= { prompt: "", url: "", history: [] };
    cur.source ??= { path: "", scan: null, pasted: "" };
    tab = cur.blueprint ? (cur.rounds.length ? "proto" : "blueprint") : "idea";
    openRound = cur.rounds.length ? cur.rounds.length - 1 : null;
    render();
  } catch (e) { toast(e.message, true); }
}

async function newProject() {
  cur = newProjectData();
  tab = "idea";
  openRound = null;
  projects.unshift({ id: cur.id, name: "(이름 없음)", genre: "", rounds: 0, updated: Date.now() });
  await gf.saveProject(cur);
  render();
  $("[data-bind='idea.name']")?.focus();
}

function newRound(goal, built) {
  const no = cur.rounds.length + 1;
  cur.rounds.push({ no, goal, built, notes: "", path: "", scan: null, myScores: {}, myMemo: "", aiEval: null, decision: "", created: Date.now() });
  openRound = cur.rounds.length - 1;
  tab = "proto";
  save();
  render();
}

const actions = {
  new: newProject,
  async export() {
    const p = await gf.saveFile({ title: "프로젝트 내보내기", defaultName: `${cur.idea.name || "game"}.gameforge.json`, filters: [{ name: "GameForge 프로젝트", extensions: ["json"] }], content: JSON.stringify(cur, null, 2) });
    if (p) toast(`저장했어요: ${p}`);
  },
  async delete() {
    if (await gf.deleteProject(cur.id)) {
      projects = projects.filter((p) => p.id !== cur.id);
      cur = null;
      render();
    }
  },
  pickSource: () => withBusy("pickSource", async () => {
    const p = await gf.pickFolder();
    if (p) { cur.source.path = p; await scanSource(); }
  }),
  scanSource: () => withBusy("scanSource", scanSource),
  blueprint: () => withBusy("blueprint", async () => {
    const { name, genre, core, unique } = cur.idea;
    if (!name.trim() || !genre.trim() || !core.trim() || !unique.trim()) throw new Error("게임 이름·장르·핵심 시스템·차별점 4칸을 모두 채워 주세요.");
    toast("AI가 기틀을 짜는 중이에요. 30초~2분쯤 걸려요.", false, true);
    const bp = await gf.ai("blueprint", { idea: cur.idea, scan: cur.source.scan, pasted: cur.source.pasted });
    cur.blueprint = bp;
    cur.art.prompt = bp.graphics.imagePrompt;
    tab = "blueprint";
    save();
  }),
  image: () => withBusy("image", async () => {
    toast("그림을 그리는 중이에요.", false, true);
    const url = await gf.image({ prompt: cur.art.prompt, palette: cur.blueprint.graphics.palette });
    if (cur.art.url) cur.art.history.push(cur.art.url);
    cur.art.url = url;
    save();
  }),
  startRound: () => newRound(cur.blueprint.firstProto.goal, cur.blueprint.firstProto.build.join("\n")),
  nextRound: () => {
    const ai = cur.rounds.at(-1)?.aiEval;
    newRound(ai?.nextGoal || "", (ai?.nextBuild || []).join("\n"));
  },
  dropRound: () => {
    if (!confirm(`${cur.rounds.length}차 기록을 지울까요?`)) return;
    cur.rounds.pop();
    openRound = cur.rounds.length - 1;
    save();
    render();
  },
  pdf: () => withBusy("pdf", async () => {
    if (tab !== "sheet") { tab = "sheet"; render(); await new Promise((r) => setTimeout(r, 200)); }
    const p = await gf.savePdf(`${cur.idea.name || "game"} 기획서.pdf`);
    if (p) { toast("PDF로 저장했어요."); gf.showInFolder(p); }
  }),
  saveHtml: () => withBusy("saveHtml", async () => {
    const img = cur.art.url ? await gf.imageDataUrl(cur.art.url) : "";
    const css = await (await fetch("style.css")).text();
    const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>${esc(cur.idea.name)} 기획서</title><style>${css} body{display:block;background:#ddd;padding:30px} .sheet{margin:0 auto}</style></head><body>${sheetHtml(img)}</body></html>`;
    const p = await gf.saveFile({ title: "기획서 HTML로 저장", defaultName: `${cur.idea.name || "game"} 기획서.html`, filters: [{ name: "HTML", extensions: ["html"] }], content: html });
    if (p) toast(`저장했어요: ${p}`);
  }),
};

async function scanSource() {
  if (!cur.source.path.trim()) throw new Error("경로를 넣거나 폴더를 골라 주세요.");
  cur.source.scan = await gf.scan(cur.source.path);
  save();
  toast(`${cur.source.scan.engine} 프로젝트로 보여요.`);
}

async function scanRound(i) {
  const r = cur.rounds[i];
  const p = (r.path || cur.source.path || "").trim();
  if (!p) throw new Error("빌드 폴더를 골라 주세요.");
  r.path = p;
  r.scan = await gf.scan(p);
  save();
}

async function evalRound(i) {
  const r = cur.rounds[i];
  toast("AI가 평가하는 중이에요.", false, true);
  const ev = await gf.ai("evaluate", {
    project: { idea: cur.idea, blueprint: cur.blueprint },
    round: r,
    history: cur.rounds.slice(0, i).map((x) => ({ no: x.no, goal: x.goal, decision: x.decision, myScores: x.myScores, aiEval: x.aiEval && { scores: x.aiEval.scores, summary: x.aiEval.summary } })),
  });
  r.aiEval = ev;
  if (!r.decision) r.decision = ev.decision;
  save();
}

// ───────────────── 이벤트 ─────────────────
document.addEventListener("input", (e) => {
  const bind = e.target.dataset?.bind;
  if (!bind || !cur) return;
  setPath(cur, bind, e.target.value);
  save();
  if (bind === "idea.name" || bind === "idea.genre") {
    const h = $(".top h1"); if (h && bind === "idea.name") h.textContent = e.target.value || "이름 없는 게임";
    const item = projects.find((p) => p.id === cur.id);
    if (item) { item.name = cur.idea.name || "(이름 없음)"; item.genre = cur.idea.genre; renderSide(); }
  }
});

document.addEventListener("click", (e) => {
  const t = e.target.closest("button, header[data-toggle]");
  if (!t) return;
  const d = t.dataset;
  if (d.open) return openProject(d.open);
  if (d.tab) { tab = d.tab; render(); $("#main").scrollTop = 0; return; }
  if (d.toggle != null) { const i = Number(d.toggle); openRound = openRound === i ? null : i; return render(); }
  if (d.score) {
    const [i, cid, v] = d.score.split(":");
    const r = cur.rounds[Number(i)];
    r.myScores ??= {};
    r.myScores[cid] = r.myScores[cid] === Number(v) ? undefined : Number(v);
    save(); return render();
  }
  if (d.decide) {
    const [i, dec] = d.decide.split(":");
    const r = cur.rounds[Number(i)];
    r.decision = r.decision === dec ? "" : dec;
    save(); return render();
  }
  const a = d.action;
  if (!a) return;
  if (a.startsWith("eval:")) return withBusy(a, () => evalRound(Number(a.slice(5))));
  if (a.startsWith("scanRound:")) return withBusy(a, () => scanRound(Number(a.slice(10))));
  if (a.startsWith("pickRound:")) return withBusy(a, async () => {
    const i = Number(a.slice(10));
    const p = await gf.pickFolder();
    if (p) { cur.rounds[i].path = p; await scanRound(i); }
  });
  actions[a]?.();
});

// 폴더 끌어다 놓기: 아이디어 화면이면 원본 프로젝트, 펼친 차수가 있으면 그 차수 빌드로.
document.addEventListener("dragover", (e) => { e.preventDefault(); });
document.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (!file || !cur) return;
  const p = gf.pathForFile(file);
  if (!p) return;
  if (tab === "proto" && openRound != null) {
    cur.rounds[openRound].path = p;
    withBusy(`scanRound:${openRound}`, () => scanRound(openRound));
  } else {
    tab = "idea";
    cur.source.path = p;
    withBusy("scanSource", scanSource);
  }
});

$("#newBtn").onclick = newProject;
$("#importBtn").onclick = importProject;
$("#settingsBtn").onclick = openSettings;

async function importProject() {
  try {
    const pj = await gf.openJson();
    if (!pj) return;
    if (!pj.idea) throw new Error("GameForge 프로젝트 파일이 아니에요.");
    pj.id = crypto.randomUUID();
    await gf.saveProject(pj);
    projects = await gf.listProjects();
    await openProject(pj.id);
    toast("불러왔어요.");
  } catch (e) { toast(e.message, true); }
}

gf.onMenu((cmd) => {
  if (cmd === "new") return newProject();
  if (cmd === "import") return importProject();
  if (cmd === "settings") return openSettings();
  if (!cur) return;
  if (cmd === "export") return actions.export();
  if (cmd === "pdf" && cur.blueprint) return actions.pdf();
  if (cmd.startsWith("tab:")) { const t = cmd.slice(4); if (t === "idea" || cur.blueprint) { tab = t; render(); } }
});

// ───────────────── 설정 창 ─────────────────
function openSettings() {
  const s = settings;
  const dlg = $("#settings");
  const keyField = (k, label) => `<label class="field"><span>${label}</span>
    <div class="row"><input type="password" name="${k}" placeholder="${s[`${k}Saved`] ? "저장됨 — 바꿀 때만 입력" : "붙여 넣기"}" style="flex:1" autocomplete="off">
    ${s[`${k}Saved`] ? `<button type="button" class="small ghost danger" data-clear="${k}">지우기</button>` : ""}</div></label>`;
  const text = (k, label, ph) => `<label class="field"><span>${label}</span><input type="text" name="${k}" value="${esc(s[k] || "")}" placeholder="${esc(ph)}"></label>`;
  dlg.innerHTML = `<form method="dialog" id="setForm">
    <h2>AI 설정</h2>
    <p class="muted" style="margin:0">키는 이 컴퓨터에만 ${s.encrypted ? "OS 보안 저장소로 암호화해서" : ""} 저장되고, 고른 AI 회사로만 보내져요.</p>
    <fieldset><legend>글 AI (기틀·평가)</legend>
      <label class="field"><span>사용할 AI</span><select name="provider">
        ${[["offline", "오프라인 예시 (키 없이 화면 확인)"], ["claude", "Claude (Anthropic)"], ["openai", "OpenAI"], ["gemini", "Google Gemini"]].map(([v, l]) => `<option value="${v}" ${(s.provider || "offline") === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      ${keyField("claudeKey", "Claude API 키")}
      <small class="muted" style="margin-top:-6px">비워 두면 ANTHROPIC_API_KEY 환경 변수나 <code>ant auth login</code> 로그인을 써요.</small>
      ${text("claudeModel", "Claude 모델", "claude-opus-5-5")}
      ${keyField("openaiKey", "OpenAI API 키")}
      ${text("openaiModel", "OpenAI 글 모델", "gpt-5")}
      ${keyField("geminiKey", "Gemini API 키")}
      ${text("geminiModel", "Gemini 글 모델", "gemini-2.5-pro")}
    </fieldset>
    <fieldset><legend>그림 AI (키 아트)</legend>
      <label class="field"><span>사용할 AI</span><select name="imageProvider">
        ${[["offline", "오프라인 예시 그림"], ["gemini", "Gemini 이미지 (나노바나나 계열)"], ["openai", "OpenAI 이미지"]].map(([v, l]) => `<option value="${v}" ${(s.imageProvider || "offline") === v ? "selected" : ""}>${l}</option>`).join("")}
      </select></label>
      ${text("geminiImageModel", "Gemini 그림 모델", "gemini-2.5-flash-image")}
      ${text("openaiImageModel", "OpenAI 그림 모델", "gpt-image-1")}
      <small class="muted">모델 이름은 각 회사 문서의 최신 이름으로 바꿔 넣을 수 있어요. 키는 위 칸을 같이 써요.</small>
    </fieldset>
    <div class="row end" style="margin-top:18px"><button value="cancel" class="ghost">닫기</button><button value="ok" class="primary">저장</button></div>
  </form>`;
  const clears = new Set();
  dlg.querySelectorAll("[data-clear]").forEach((b) => (b.onclick = () => { clears.add(b.dataset.clear); b.closest(".row").querySelector("input").placeholder = "저장할 때 지워져요"; b.remove(); }));
  dlg.onclose = async () => {
    if (dlg.returnValue !== "ok") return;
    const data = Object.fromEntries(new FormData($("#setForm")).entries());
    for (const k of clears) if (!data[k]) data[k] = null;
    try { settings = await gf.saveSettings(data); renderSide(); toast("설정을 저장했어요."); }
    catch (e) { toast(e.message, true); }
  };
  dlg.showModal();
}

// ───────────────── 시작 ─────────────────
(async () => {
  try {
    [projects, settings] = await Promise.all([gf.listProjects(), gf.getSettings()]);
  } catch (e) { toast(e.message, true); }
  if (projects[0]) await openProject(projects[0].id);
  else render();
})();
