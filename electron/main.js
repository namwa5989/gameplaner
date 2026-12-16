// GameForge 메인 프로세스: 창·메뉴, 파일 저장, 폴더 분석, AI·그림 호출을 맡는다.
// 화면(renderer)은 preload가 열어 준 window.gf 함수로만 이쪽을 부른다.
import { app, BrowserWindow, ipcMain, dialog, Menu, shell, protocol, net, safeStorage } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { scanProject, scanToText } from "../src/scan.js";
import { runTask } from "../src/ai.js";
import { generateImage } from "../src/image.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = () => path.join(app.getPath("userData"), "data");
const PROJECTS = () => path.join(DATA(), "projects");
const IMAGES = () => path.join(DATA(), "images");
const TRASH = () => path.join(DATA(), "trash");
const SETTINGS = () => path.join(app.getPath("userData"), "settings.json");

const KEY_FIELDS = ["claudeKey", "openaiKey", "geminiKey"];
const safeId = (id) => (/^[a-z0-9-]{4,64}$/i.test(String(id)) ? String(id) : null);

// 그림은 gfimg://이름 으로 화면에 보여 준다.
protocol.registerSchemesAsPrivileged([{ scheme: "gfimg", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// 데이터 위치를 바꾸고 싶으면(휴대용 실행·시험용) GAMEFORGE_USER_DATA에 폴더를 준다.
if (process.env.GAMEFORGE_USER_DATA) app.setPath("userData", process.env.GAMEFORGE_USER_DATA);

let win;

// ───────────────── 설정 (API 키는 OS 보안 저장소로 암호화) ─────────────────
async function loadSettingsRaw() {
  try { return JSON.parse(await fs.readFile(SETTINGS(), "utf8")); } catch { return {}; }
}
function decrypt(v) {
  if (!v) return "";
  if (v.startsWith("enc:")) {
    try { return safeStorage.decryptString(Buffer.from(v.slice(4), "base64")); } catch { return ""; }
  }
  return v.startsWith("plain:") ? v.slice(6) : "";
}
function encrypt(v) {
  if (!v) return "";
  return safeStorage.isEncryptionAvailable()
    ? "enc:" + safeStorage.encryptString(v).toString("base64")
    : "plain:" + v;
}
async function loadSettings() {
  const raw = await loadSettingsRaw();
  const s = { ...raw };
  for (const k of KEY_FIELDS) s[k] = decrypt(raw[k]);
  return s;
}
// 화면에는 키 값 대신 "저장됨" 여부만 보낸다.
async function publicSettings() {
  const raw = await loadSettingsRaw();
  const s = { ...raw };
  for (const k of KEY_FIELDS) { s[k] = ""; s[`${k}Saved`] = Boolean(raw[k]); }
  s.encrypted = safeStorage.isEncryptionAvailable();
  return s;
}
async function saveSettings(incoming) {
  const raw = await loadSettingsRaw();
  for (const [k, v] of Object.entries(incoming || {})) {
    if (KEY_FIELDS.includes(k)) {
      if (v === null) delete raw[k];           // 지우기
      else if (v) raw[k] = encrypt(String(v).trim()); // 새 값
      // 빈 문자열이면 기존 키 유지
    } else if (!k.endsWith("Saved") && k !== "encrypted") {
      raw[k] = v;
    }
  }
  await fs.mkdir(path.dirname(SETTINGS()), { recursive: true });
  await fs.writeFile(SETTINGS(), JSON.stringify(raw, null, 2));
  return publicSettings();
}

// ───────────────── 프로젝트 저장 ─────────────────
async function listProjects() {
  await fs.mkdir(PROJECTS(), { recursive: true });
  const list = [];
  for (const f of await fs.readdir(PROJECTS())) {
    if (!f.endsWith(".json")) continue;
    try {
      const pj = JSON.parse(await fs.readFile(path.join(PROJECTS(), f), "utf8"));
      list.push({ id: pj.id, name: pj.idea?.name || "(이름 없음)", genre: pj.idea?.genre || "", updated: pj.updated || 0, rounds: pj.rounds?.length || 0 });
    } catch { /* 깨진 파일은 건너뜀 */ }
  }
  return list.sort((a, b) => b.updated - a.updated);
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; }
    catch (err) { console.error(channel, err); return { ok: false, error: err?.message || String(err) }; }
  });
}

function registerIpc() {
  handle("projects:list", listProjects);
  handle("projects:get", async (id) => {
    if (!safeId(id)) throw new Error("잘못된 id");
    return JSON.parse(await fs.readFile(path.join(PROJECTS(), `${id}.json`), "utf8"));
  });
  handle("projects:save", async (pj) => {
    const id = safeId(pj?.id);
    if (!id) throw new Error("잘못된 id");
    pj.updated = Date.now();
    await fs.mkdir(PROJECTS(), { recursive: true });
    const file = path.join(PROJECTS(), `${id}.json`);
    await fs.writeFile(file + ".tmp", JSON.stringify(pj, null, 2));
    await fs.rename(file + ".tmp", file);
    return pj.updated;
  });
  handle("projects:delete", async (id) => {
    if (!safeId(id)) throw new Error("잘못된 id");
    const { response } = await dialog.showMessageBox(win, {
      type: "warning", buttons: ["휴지통으로", "취소"], defaultId: 1, cancelId: 1,
      message: "이 게임 프로젝트를 지울까요?", detail: "데이터 폴더의 trash로 옮겨져서 나중에 되살릴 수 있어요.",
    });
    if (response !== 0) return false;
    await fs.mkdir(TRASH(), { recursive: true });
    await fs.rename(path.join(PROJECTS(), `${id}.json`), path.join(TRASH(), `${id}-${Date.now()}.json`));
    return true;
  });

  handle("settings:get", publicSettings);
  handle("settings:save", saveSettings);

  handle("dialog:pickFolder", async () => {
    const r = await dialog.showOpenDialog(win, { title: "게임 프로젝트 폴더 고르기", properties: ["openDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  });

  handle("scan", (p) => scanProject(p));

  handle("ai", async (task, payload) => {
    const settings = await loadSettings();
    if (task === "blueprint") {
      const parts = [];
      if (payload.scan) parts.push(scanToText(payload.scan));
      if (payload.pasted?.trim()) parts.push(`--- 붙여 넣은 코드·문서 ---\n${payload.pasted.slice(0, 60000)}`);
      payload.projectText = parts.join("\n\n");
    }
    if (task === "evaluate" && payload.round?.scan) payload.buildText = scanToText(payload.round.scan);
    return runTask(task, payload, settings);
  });

  handle("image", async ({ prompt, palette }) => {
    if (!prompt?.trim()) throw new Error("그림 프롬프트가 비어 있어요.");
    const name = await generateImage({ prompt, palette }, await loadSettings(), IMAGES());
    return `gfimg://art/${name}`;
  });

  handle("image:dataUrl", async (url) => {
    const name = path.basename(new URL(url).pathname);
    const buf = await fs.readFile(path.join(IMAGES(), name));
    const mime = name.endsWith(".svg") ? "image/svg+xml" : name.endsWith(".jpg") ? "image/jpeg" : "image/png";
    return `data:${mime};base64,${buf.toString("base64")}`;
  });

  handle("file:save", async ({ title, defaultName, filters, content }) => {
    const r = await dialog.showSaveDialog(win, { title, defaultPath: defaultName, filters });
    if (r.canceled || !r.filePath) return null;
    await fs.writeFile(r.filePath, content, "utf8");
    return r.filePath;
  });

  handle("file:openJson", async () => {
    const r = await dialog.showOpenDialog(win, { title: "프로젝트 불러오기", properties: ["openFile"], filters: [{ name: "GameForge 프로젝트", extensions: ["json"] }] });
    if (r.canceled) return null;
    return JSON.parse(await fs.readFile(r.filePaths[0], "utf8"));
  });

  handle("pdf", async (defaultName) => {
    const r = await dialog.showSaveDialog(win, { title: "기획서 PDF로 저장", defaultPath: defaultName, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (r.canceled || !r.filePath) return null;
    const pdf = await win.webContents.printToPDF({ printBackground: true, pageSize: "A4", margins: { marginType: "default" } });
    await fs.writeFile(r.filePath, pdf);
    return r.filePath;
  });

  handle("shell:show", (p) => shell.showItemInFolder(p));
  handle("shell:openData", () => shell.openPath(DATA()));
}

// ───────────────── 메뉴 ─────────────────
function buildMenu() {
  const send = (cmd) => () => win?.webContents.send("menu", cmd);
  const template = [
    {
      label: "파일",
      submenu: [
        { label: "새 게임", accelerator: "CmdOrCtrl+N", click: send("new") },
        { label: "프로젝트 불러오기…", accelerator: "CmdOrCtrl+O", click: send("import") },
        { label: "프로젝트 내보내기 (.json)…", accelerator: "CmdOrCtrl+Shift+E", click: send("export") },
        { type: "separator" },
        { label: "기획서 PDF로 저장…", accelerator: "CmdOrCtrl+P", click: send("pdf") },
        { type: "separator" },
        { label: "데이터 폴더 열기", click: () => shell.openPath(DATA()) },
        { type: "separator" },
        { role: "quit", label: "끝내기" },
      ],
    },
    {
      label: "편집",
      submenu: [
        { role: "undo", label: "실행 취소" }, { role: "redo", label: "다시 실행" }, { type: "separator" },
        { role: "cut", label: "잘라내기" }, { role: "copy", label: "복사" }, { role: "paste", label: "붙여넣기" }, { role: "selectAll", label: "모두 선택" },
      ],
    },
    {
      label: "보기",
      submenu: [
        { label: "① 아이디어", accelerator: "CmdOrCtrl+1", click: send("tab:idea") },
        { label: "② 기틀", accelerator: "CmdOrCtrl+2", click: send("tab:blueprint") },
        { label: "③ 프로토타입", accelerator: "CmdOrCtrl+3", click: send("tab:proto") },
        { label: "④ 기획서 한 장", accelerator: "CmdOrCtrl+4", click: send("tab:sheet") },
        { type: "separator" },
        { role: "zoomIn", label: "크게" }, { role: "zoomOut", label: "작게" }, { role: "resetZoom", label: "원래 크기" },
        { type: "separator" },
        { role: "togglefullscreen", label: "전체 화면" },
        { role: "toggleDevTools", label: "개발자 도구" },
      ],
    },
    {
      label: "설정",
      submenu: [{ label: "AI 설정…", accelerator: "CmdOrCtrl+,", click: send("settings") }],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: "#15141b",
    title: "GameForge",
    icon: path.join(ROOT, "electron", "icon.png"),
    show: false,
    webPreferences: {
      preload: path.join(ROOT, "electron", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.once("ready-to-show", () => win.show());
  // 바깥 링크는 기본 브라우저로, 창 안에서 다른 페이지로 넘어가지 않게.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(ROOT, "renderer", "index.html"));
}

async function selfCheck() {
  // 키 없이 흐름 점검: 이 폴더를 분석하고 오프라인 기틀을 만든다.
  const scan = await scanProject(ROOT);
  const bp = await runTask("blueprint", { idea: { name: "점검", genre: "퍼즐", core: "블록 밀기", unique: "시간 되감기" }, projectText: scanToText(scan) }, { provider: "offline" });
  const ev = await runTask("evaluate", { project: { idea: { name: "점검" }, blueprint: bp }, round: { no: 1, goal: bp.firstProto.goal, myScores: { c1: 4, c2: 3 } }, history: [] }, { provider: "offline" });
  console.log(`엔진 추정: ${scan.engine}, 파일 ${scan.stats.files}개, 기준 ${bp.criteria.length}개, 평가 점수 ${ev.scores.length}개 — 점검 통과`);
}

app.whenReady().then(async () => {
  if (process.argv.includes("--self-check")) {
    try { await selfCheck(); app.exit(0); } catch (e) { console.error(e); app.exit(1); }
    return;
  }
  protocol.handle("gfimg", (req) => {
    const name = path.basename(new URL(req.url).pathname);
    return net.fetch(pathToFileURL(path.join(IMAGES(), name)).toString());
  });
  registerIpc();
  buildMenu();
  createWindow();
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
