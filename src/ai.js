// AI 호출: Claude(공식 SDK) · OpenAI · Gemini · 오프라인 예시.
// 모든 응답은 아래 JSON 스키마 모양으로 돌려받는다.
import Anthropic from "@anthropic-ai/sdk";

// ───────────────────────── 스키마 ─────────────────────────
const str = { type: "string" };
const strArr = { type: "array", items: { type: "string" } };
const obj = (properties) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const SCHEMAS = {
  blueprint: obj({
    concept: str,
    pitch: str,
    target: str,
    projectRead: str,
    coreLoop: strArr,
    systems: {
      type: "array",
      items: obj({ name: str, why: str, priority: { type: "string", enum: ["필수", "권장", "나중"] } }),
    },
    graphics: obj({
      style: str,
      why: str,
      palette: strArr,
      references: strArr,
      imagePrompt: str,
    }),
    risks: strArr,
    criteria: { type: "array", items: obj({ id: str, question: str }) },
    firstProto: obj({ goal: str, build: strArr, test: strArr }),
  }),
  evaluate: obj({
    scores: { type: "array", items: obj({ id: str, score: { type: "integer" }, reason: str }) },
    summary: str,
    keep: strArr,
    fix: strArr,
    decision: { type: "string", enum: ["계속", "방향 전환", "중단"] },
    nextGoal: str,
    nextBuild: strArr,
  }),
};

const SYSTEM = [
  "너는 인디 게임 개발자를 돕는 시니어 게임 디자이너다.",
  "모든 글은 한국어로 쓰고, 숫자는 아라비아 숫자로 쓴다.",
  "막연한 칭찬 대신 바로 만들 수 있는 구체적인 제안을 한다.",
  "기본 전제는 1~3명이 몇 주 안에 프로토타입을 만드는 규모다.",
  "프로젝트 파일이 주어지면 실제 코드에 있는 것과 없는 것을 구분해서 말한다. 없는 기능을 있다고 쓰지 않는다.",
].join("\n");

// ───────────────────────── 프롬프트 ─────────────────────────
function blueprintPrompt({ idea, projectText }) {
  return `아래 게임 아이디어로 게임의 기틀을 짜 줘.

[게임 이름] ${idea.name || "(미정)"}
[장르] ${idea.genre || "(미정)"}
[핵심 시스템] ${idea.core || "(미정)"}
[차별점] ${idea.unique || "(미정)"}
${idea.extra ? `[추가 메모] ${idea.extra}` : ""}

${projectText ? `[이미 있는 프로젝트 분석 자료]\n${projectText}\n` : "[이미 있는 프로젝트] 없음 — 아이디어 단계\n"}
채울 항목:
- concept: 한 줄 콘셉트 (40자 안팎)
- pitch: 플레이어가 무엇을 하고 왜 재미있는지 3문장
- target: 주 타깃 플레이어와 비슷한 게임 2~3개
- projectRead: 프로젝트 자료가 있으면 지금 구현된 것 / 비어 있는 것 / 엔진 상태를 4~6문장으로. 자료가 없으면 빈 문자열
- coreLoop: 핵심 루프 3~5단계 (짧은 동사구)
- systems: 추천 시스템 6~9개. name, why(이 게임에 왜 필요한지 1~2문장), priority(필수/권장/나중). 필수는 3개 이하
- graphics: style(그래픽 방향 이름), why(장르·규모·차별점과 맞는 이유), palette(#RRGGBB 5개), references(참고할 키워드·작품 4~6개), imagePrompt(키 아트 한 장을 그릴 영어 프롬프트. 장면·구도·조명·색·화풍을 구체적으로, 화면 안 글자 금지)
- risks: 만들다 막히기 쉬운 지점 3~4개
- criteria: 모든 프로토타입을 같은 기준으로 매길 평가 질문 5개. id는 c1~c5, question은 "예/아니오가 아니라 1~5점으로 답할 수 있는" 질문
- firstProto: 1차 프로토타입. goal(검증할 가설 하나), build(만들 것 3~6개, 작게), test(확인 방법 2~4개)`;
}

function evaluatePrompt({ project, round, history, buildText }) {
  const bp = project.blueprint || {};
  const crit = (bp.criteria || []).map((c) => `${c.id}: ${c.question}`).join("\n");
  const prev = (history || [])
    .map((r) => `- ${r.no}차: 목표 "${r.goal}" / 결정 ${r.decision || "-"} / 내 평균 ${avg(r.myScores)} / AI 평균 ${avg(r.aiEval?.scores)}${r.aiEval?.summary ? ` / AI 요약: ${r.aiEval.summary}` : ""}`)
    .join("\n");
  const mine = (bp.criteria || [])
    .map((c) => `${c.id}: ${round.myScores?.[c.id] ?? "미입력"}점`)
    .join(", ");
  return `게임 "${project.idea?.name}"의 ${round.no}차 프로토타입을 평가해 줘.

[게임 콘셉트] ${bp.concept || ""}
[핵심 루프] ${(bp.coreLoop || []).join(" → ")}
[평가 기준]
${crit}

[지난 차수]
${prev || "없음 (이번이 첫 평가)"}

[이번 ${round.no}차]
- 목표: ${round.goal || ""}
- 만든 것: ${round.built || ""}
- 바뀐 점 / 해 보고 느낀 점: ${round.notes || ""}
- 개발자가 매긴 점수: ${mine}
- 개발자 메모: ${round.myMemo || ""}

${buildText ? `[이번 차수 프로젝트 파일 분석]\n${buildText}\n` : ""}
채울 항목:
- scores: 기준마다 1~5 정수 점수와 이유. 개발자 점수를 그대로 따라 하지 말고, 자료로 판단한 독립 점수를 매긴다. 직접 플레이할 수 없으니 근거가 부족하면 3점 근처로 두고 이유에 "근거 부족"이라고 쓴다
- summary: 이번 차수 총평 2~3문장 (개발자 점수와 크게 다르면 그 이유도)
- keep: 지켜야 할 좋은 점 2~3개
- fix: 다음 차수에 고칠 점 2~4개 (가장 중요한 것부터)
- decision: 계속 / 방향 전환 / 중단 중 하나
- nextGoal: ${round.no + 1}차에서 검증할 가설 하나
- nextBuild: ${round.no + 1}차에 만들 것 3~5개 (작게)`;
}

function avg(scores) {
  if (!scores) return "-";
  const vals = Array.isArray(scores) ? scores.map((s) => s.score) : Object.values(scores);
  const nums = vals.map(Number).filter((n) => n >= 1 && n <= 5);
  return nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : "-";
}

// ───────────────────────── 호출 ─────────────────────────
export async function runTask(task, payload, settings) {
  const schema = SCHEMAS[task];
  if (!schema) throw new Error(`모르는 작업: ${task}`);
  const prompt = task === "blueprint" ? blueprintPrompt(payload) : evaluatePrompt(payload);
  const provider = settings?.provider || "offline";

  let result;
  if (provider === "claude") result = await callClaude(prompt, schema, settings);
  else if (provider === "openai") result = await callOpenAI(prompt, schema, settings);
  else if (provider === "gemini") result = await callGemini(prompt, schema, settings);
  else result = task === "blueprint" ? offlineBlueprint(payload) : offlineEvaluate(payload);

  return normalize(task, result);
}

const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5|opus-5-5|sonnet-5-5)$/;
const EFFORT_MODELS = /^claude-(opus-[45]|sonnet-5|fable|haiku-5|mythos)/;

async function callClaude(prompt, schema, s) {
  // 키를 비워 두면 SDK가 ANTHROPIC_API_KEY 또는 `ant auth login` 프로필을 찾아 쓴다.
  const client = new Anthropic(s.claudeKey ? { apiKey: s.claudeKey } : {});
  const model = s.claudeModel || "claude-opus-5-5";
  const params = {
    model,
    max_tokens: 32000,
    system: SYSTEM,
    messages: [{ role: "user", content: prompt }],
    output_config: { format: { type: "json_schema", schema } },
  };
  if (EFFORT_MODELS.test(model)) params.output_config.effort = "medium";
  if (FALLBACK_MODELS.test(model)) {
    // 안전 분류기가 거절하면 서버가 알맞은 모델로 다시 답하게 한다.
    params.betas = ["server-side-fallback-2026-07-01"];
    params.fallbacks = "default";
  }
  const stream = client.beta.messages.stream(params);
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") {
    throw new Error(`Claude가 이 요청을 거절했어요 (${msg.stop_details?.category || "분류 없음"}).`);
  }
  if (msg.stop_reason === "max_tokens") throw new Error("답이 너무 길어 중간에 잘렸어요. 입력을 줄여 다시 시도해 주세요.");
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return parseJson(text);
}

async function callOpenAI(prompt, schema, s) {
  if (!s.openaiKey) throw new Error("설정에서 OpenAI API 키를 넣어 주세요.");
  const res = await fetch(`${s.openaiBase || "https://api.openai.com/v1"}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${s.openaiKey}` },
    body: JSON.stringify({
      model: s.openaiModel || "gpt-5",
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema } },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI 오류 ${res.status}: ${data.error?.message || "알 수 없음"}`);
  return parseJson(data.choices?.[0]?.message?.content || "");
}

async function callGemini(prompt, schema, s) {
  if (!s.geminiKey) throw new Error("설정에서 Gemini API 키를 넣어 주세요.");
  const model = s.geminiModel || "gemini-2.5-pro";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: `${prompt}\n\n다음 JSON 스키마에 맞는 JSON만 출력해:\n${JSON.stringify(schema)}` }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini 오류 ${res.status}: ${data.error?.message || "알 수 없음"}`);
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  return parseJson(text);
}

function parseJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("AI 답을 JSON으로 읽지 못했어요. 다시 시도해 주세요.");
  }
}

// 모델마다 조금씩 다른 답을 같은 모양으로 맞춘다.
function normalize(task, r) {
  const arr = (v) => (Array.isArray(v) ? v : []);
  if (task === "blueprint") {
    const g = r.graphics || {};
    return {
      concept: r.concept || "",
      pitch: r.pitch || "",
      target: r.target || "",
      projectRead: r.projectRead || "",
      coreLoop: arr(r.coreLoop),
      systems: arr(r.systems).map((x) => ({ name: x.name || "", why: x.why || "", priority: ["필수", "권장", "나중"].includes(x.priority) ? x.priority : "권장" })),
      graphics: {
        style: g.style || "",
        why: g.why || "",
        palette: arr(g.palette).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 6),
        references: arr(g.references),
        imagePrompt: g.imagePrompt || "",
      },
      risks: arr(r.risks),
      criteria: arr(r.criteria).slice(0, 6).map((c, i) => ({ id: `c${i + 1}`, question: c.question || "" })),
      firstProto: { goal: r.firstProto?.goal || "", build: arr(r.firstProto?.build), test: arr(r.firstProto?.test) },
    };
  }
  return {
    scores: arr(r.scores).map((s) => ({ id: s.id, score: Math.max(1, Math.min(5, Math.round(Number(s.score) || 3))), reason: s.reason || "" })),
    summary: r.summary || "",
    keep: arr(r.keep),
    fix: arr(r.fix),
    decision: ["계속", "방향 전환", "중단"].includes(r.decision) ? r.decision : "계속",
    nextGoal: r.nextGoal || "",
    nextBuild: arr(r.nextBuild),
  };
}

// ───────────────────────── 오프라인 예시 (키 없이 화면 흐름 확인용) ─────────────────────────
function offlineBlueprint({ idea, projectText }) {
  const name = idea.name || "이름 없는 게임";
  const genre = idea.genre || "장르 미정";
  return {
    concept: String(idea.unique || idea.core || "핵심 재미를 찾는 중").slice(0, 60),
    pitch: `플레이어는 ${idea.core || "핵심 행동"}을 반복하며 성장한다. ${idea.unique || "차별점"}이 매 판을 다르게 만든다. (오프라인 예시라 실제 분석이 아니에요. 설정에서 AI를 고르면 진짜 기틀을 짜 줘요.)`,
    target: `${genre}를 좋아하는 코어 인디 플레이어`,
    projectRead: projectText ? `프로젝트 파일 ${projectText.length}자를 읽었어요. 오프라인 모드에서는 내용을 해석하지 않아요.` : "",
    coreLoop: ["탐색한다", "선택한다", "결과를 확인한다", "강해져서 다시 도전한다"],
    systems: [
      { name: idea.core || "핵심 시스템", why: "입력한 핵심 시스템이 게임의 중심이에요.", priority: "필수" },
      { name: "짧은 판 구조", why: "프로토타입에서 재미를 빨리 확인하려면 5분 안에 한 판이 끝나야 해요.", priority: "필수" },
      { name: "피드백 연출", why: "행동 결과가 눈과 귀로 바로 보여야 손맛이 생겨요.", priority: "권장" },
      { name: "저장·불러오기", why: "체험판 단계에서는 없어도 돼요.", priority: "나중" },
    ],
    graphics: {
      style: "단순한 실루엣 + 제한된 색",
      why: "적은 인원으로도 통일감을 내기 쉬워요.",
      palette: ["#1d1b26", "#3d3a50", "#c9a66b", "#e8e2d0", "#a63d40"],
      references: ["실루엣 아트", "제한 팔레트", "인디 2D"],
      imagePrompt: `Key art for an indie ${genre} game titled "${name}", dramatic lighting, limited color palette, silhouette-driven composition, no text`,
    },
    risks: ["범위가 커져서 프로토타입이 끝나지 않음", "핵심 재미가 아닌 부가 기능부터 만듦", "평가 기준 없이 감으로 판단함"],
    criteria: [
      { id: "c1", question: "핵심 재미가 30초 안에 느껴지는가?" },
      { id: "c2", question: "조작이 설명 없이 이해되는가?" },
      { id: "c3", question: "한 판 더 하고 싶은가?" },
      { id: "c4", question: "차별점이 플레이 중에 실제로 드러나는가?" },
      { id: "c5", question: "화면만 보고 무슨 게임인지 알 수 있는가?" },
    ],
    firstProto: {
      goal: `${idea.core || "핵심 시스템"}만으로도 재미있는가`,
      build: ["회색 상자 화면 1개", "핵심 행동 1개", "성공/실패 판정", "다시 하기 버튼"],
      test: ["3명에게 설명 없이 시켜 보기", "한 판 더 하겠냐고 묻기"],
    },
  };
}

function offlineEvaluate({ project, round }) {
  const crit = project.blueprint?.criteria || [];
  const scores = crit.map((c) => {
    const mine = Number(round.myScores?.[c.id]);
    const s = mine >= 1 && mine <= 5 ? Math.max(1, Math.min(5, mine + (c.id.endsWith("2") ? -1 : 0))) : 3;
    return { id: c.id, score: s, reason: "오프라인 예시 점수예요 (개발자 점수를 바탕으로 만든 가짜 값)." };
  });
  return {
    scores,
    summary: `${round.no}차 오프라인 평가 예시예요. 설정에서 AI를 고르면 진짜 평가가 나와요.`,
    keep: ["이번 차수 목표가 하나로 좁혀져 있음"],
    fix: ["가장 낮은 점수 기준부터 개선", "다음 차수 목표를 더 작게"],
    decision: "계속",
    nextGoal: `${round.no + 1}차: 가장 낮은 기준을 1점 올리기`,
    nextBuild: ["낮은 점수 항목 개선 1개", "테스트 인원 2명 늘리기"],
  };
}
