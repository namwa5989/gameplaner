<img src="build/icon.png" width="96" align="left" alt="">

# GameForge — 게임 기획 대장간

<br clear="left">

게임 만드는 사람을 위한 오픈소스 데스크톱 보조 도구예요.

1. **아이디어** — 게임 이름 · 장르 · 핵심 시스템 · 차별점 4칸을 적어요.
   이미 만든 게임이 있으면 폴더를 끌어다 놓거나 경로를 붙여 넣으세요. Unity · Godot · Unreal · 웹 · Ren'Py 프로젝트를 알아보고, 중요한 스크립트를 골라 AI에게 보여 줘요.
2. **기틀** — AI가 콘셉트, 핵심 루프, 추천 시스템(필수/권장/나중), 그래픽 방향과 팔레트, 위험 요소, 평가 기준 5개, 1차 프로토타입 계획을 짜 줘요. 키 아트도 한 장 뽑을 수 있어요.
3. **프로토타입 1~10차** — 차수마다 만든 것과 느낀 점을 적고, 같은 기준으로 **내 점수**와 **AI 점수**를 나란히 매겨요. AI가 다음 차수 목표를 제안하고, 점수 변화는 그래프로 보여요.
4. **기획서 한 장** — 지금까지의 내용을 A4 한 장으로 정리해서 PDF나 HTML로 저장해요.

## 실행

Node.js 20 이상이 필요해요.

```powershell
npm install
npm start
```

윈도우 설치 파일 만들기 (`release/` 폴더에 생겨요):

```powershell
npm run dist
```

맥은 `npm run dist:mac`, 리눅스는 `npm run dist:linux`를 쓰세요.

## AI 연결

**⚙ AI 설정**에서 고르세요. 처음에는 키 없이 흐름을 볼 수 있는 **오프라인 예시**로 시작해요.

| 용도 | 고를 수 있는 것 | 기본 모델 (바꿀 수 있음) |
|---|---|---|
| 글 (기틀·평가) | Claude · OpenAI · Gemini | `claude-opus-5-5` · `gpt-5` · `gemini-2.5-pro` |
| 그림 (키 아트) | Gemini 이미지(나노바나나 계열) · OpenAI 이미지 | `gemini-2.5-flash-image` · `gpt-image-1` |

- API 키는 OS 보안 저장소(윈도우 DPAPI, 맥 키체인)로 암호화해서 이 컴퓨터에만 저장돼요. 화면 쪽 코드는 키 값을 볼 수 없어요.
- Claude 키 칸을 비워 두면 `ANTHROPIC_API_KEY` 환경 변수나 `ant auth login` 로그인을 써요.
- 프로젝트 폴더를 분석하면 고른 스크립트 일부(최대 약 9만 자)가 고른 AI 회사로 보내져요. 보내기 싫은 코드는 분석하지 말고 필요한 부분만 붙여 넣으세요.

## 데이터 위치

프로젝트는 `%APPDATA%\GameForge\data\projects\*.json`에 저장돼요 (메뉴 **파일 › 데이터 폴더 열기**). 지운 프로젝트는 `trash`로 옮겨져요. 환경 변수 `GAMEFORGE_USER_DATA`로 위치를 바꿀 수 있어요.

## 구조

```
electron/main.js      창·메뉴·저장·IPC (Node 쪽)
electron/preload.cjs  화면에 열어 주는 함수 목록 (window.gf)
renderer/             화면 (HTML·CSS·JS)
src/scan.js           게임 프로젝트 폴더 분석
src/ai.js             AI 호출·프롬프트·JSON 스키마·오프라인 예시
src/image.js          키 아트 생성
tools/make_icon.py    아이콘 생성기 (python tools/make_icon.py)
```

`npm run check`로 키 없이 분석·기틀·평가 흐름을 점검할 수 있어요.

## 라이선스

MIT
