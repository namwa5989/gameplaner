// 게임 프로젝트 폴더를 훑어서 AI에게 보여줄 요약을 만든다.
// 엔진 판별 → 파일 통계 → 중요한 설정 파일 → 핵심 스크립트 일부 순서.
import fs from "node:fs/promises";
import path from "node:path";

const SKIP_DIRS = new Set([
  "library", "temp", "logs", "obj", "bin", "build", "builds", "node_modules", ".git",
  ".godot", ".import", ".vs", ".vscode", ".idea", "usersettings", "memorycaptures",
  "intermediate", "saved", "deriveddatacache", "binaries", "dist", ".next", ".cache",
  "__pycache__", "venv", ".venv", "packagecache", "recordings",
]);

const SCRIPT_EXT = new Set([
  ".cs", ".gd", ".gdscript", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".py", ".lua",
  ".cpp", ".h", ".hpp", ".c", ".rs", ".go", ".java", ".kt", ".shader", ".hlsl", ".gdshader",
]);

const KEY_FILES = [
  "ProjectSettings/ProjectVersion.txt",
  "Packages/manifest.json",
  "project.godot",
  "package.json",
  "Cargo.toml",
  "README.md",
  "README.txt",
  "readme.md",
  "index.html",
];

// 이름에 이런 말이 있으면 게임의 뼈대일 가능성이 높다.
const IMPORTANT_WORDS = [
  "game", "manager", "player", "main", "controller", "level", "stage", "battle", "combat",
  "enemy", "inventory", "dialogue", "dialog", "story", "quest", "save", "ui", "hud", "state",
  "world", "map", "card", "turn", "spawn", "score",
];

const MAX_WALK = 30000;
const MAX_SCRIPT_FILES = 24;
const MAX_FILE_CHARS = 6000;
const MAX_TOTAL_CHARS = 90000;

export async function scanProject(inputPath) {
  const root = path.resolve(String(inputPath || "").trim().replace(/^"|"$/g, ""));
  let st;
  try {
    st = await fs.stat(root);
  } catch {
    throw new Error(`경로를 찾을 수 없어요: ${root}`);
  }

  if (st.isFile()) {
    const text = await readText(root, MAX_TOTAL_CHARS);
    return {
      root,
      engine: guessEngineFromFile(root),
      stats: { files: 1, byExt: { [path.extname(root).toLowerCase() || "(없음)"]: 1 } },
      topDirs: [],
      keyFiles: [],
      scripts: [{ path: path.basename(root), chars: text.length, content: text }],
      notes: ["파일 하나만 분석했어요."],
    };
  }

  const all = [];
  const dirCounts = new Map();
  let truncatedWalk = false;

  async function walk(dir, rel, depth) {
    if (all.length >= MAX_WALK) { truncatedWalk = true; return; }
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (all.length >= MAX_WALK) { truncatedWalk = true; return; }
      const relPath = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name.toLowerCase()) || e.name.startsWith(".")) continue;
        await walk(path.join(dir, e.name), relPath, depth + 1);
      } else if (e.isFile()) {
        if (e.name.endsWith(".meta") || e.name.endsWith(".import") || e.name.endsWith(".uid")) continue;
        all.push(relPath);
        const top = relPath.split("/").slice(0, Math.min(2, relPath.split("/").length - 1)).join("/") || "(루트)";
        dirCounts.set(top, (dirCounts.get(top) || 0) + 1);
      }
    }
  }
  await walk(root, "", 0);

  const byExt = {};
  for (const f of all) {
    const ext = path.extname(f).toLowerCase() || "(없음)";
    byExt[ext] = (byExt[ext] || 0) + 1;
  }

  const engine = await detectEngine(root, all);

  const keyFiles = [];
  for (const k of KEY_FILES) {
    const full = path.join(root, k);
    try {
      const s = await fs.stat(full);
      if (s.isFile()) keyFiles.push({ path: k, content: await readText(full, 4000) });
    } catch { /* 없음 */ }
  }
  for (const f of all.filter((f) => f.toLowerCase().endsWith(".uproject")).slice(0, 1)) {
    keyFiles.push({ path: f, content: await readText(path.join(root, f), 4000) });
  }

  // 스크립트 고르기: 서드파티·에디터 폴더는 뒤로, 이름이 중요해 보이면 앞으로.
  const candidates = all.filter((f) => SCRIPT_EXT.has(path.extname(f).toLowerCase()));
  // 엔진의 주 언어와 게임 코드 폴더를 앞으로.
  const mainExt = engine.startsWith("Unity") ? [".cs"] : engine.startsWith("Godot") ? [".gd", ".cs"] : engine.startsWith("Unreal") ? [".cpp", ".h"] : null;
  const mainDir = engine.startsWith("Unity") ? "assets/" : engine.startsWith("Unreal") ? "source/" : null;
  const scored = [];
  for (const f of candidates) {
    const lower = f.toLowerCase();
    let score = 0;
    const base = path.basename(lower);
    for (const w of IMPORTANT_WORDS) if (base.includes(w)) score += 3;
    if (mainExt?.includes(path.extname(lower))) score += 5;
    if (mainDir && lower.startsWith(mainDir)) score += 3;
    if (/(^|\/)(plugins|addons|thirdparty|third_party|vendor|packages|textmesh ?pro|editor|tests?|reference|samples?|examples?|tools)(\/|$)/.test(lower)) score -= 10;
    if (lower.includes("/scripts/") || lower.startsWith("scripts/") || lower.includes("/src/") || lower.startsWith("src/")) score += 2;
    score -= f.split("/").length * 0.2;
    scored.push({ f, score });
  }
  scored.sort((a, b) => b.score - a.score);

  const scripts = [];
  let total = keyFiles.reduce((n, k) => n + k.content.length, 0);
  for (const { f } of scored) {
    if (scripts.length >= MAX_SCRIPT_FILES || total >= MAX_TOTAL_CHARS) break;
    const text = await readText(path.join(root, f), Math.min(MAX_FILE_CHARS, MAX_TOTAL_CHARS - total));
    if (!text.trim()) continue;
    scripts.push({ path: f, chars: text.length, content: text });
    total += text.length;
  }

  const topDirs = [...dirCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([dir, count]) => ({ dir, count }));

  const notes = [];
  if (truncatedWalk) notes.push(`파일이 너무 많아 처음 ${MAX_WALK}개까지만 셌어요.`);
  if (candidates.length > scripts.length) notes.push(`스크립트 ${candidates.length}개 중 중요해 보이는 ${scripts.length}개 일부만 AI에 보냈어요.`);

  return {
    root,
    engine,
    stats: { files: all.length, scriptFiles: candidates.length, byExt: topN(byExt, 15) },
    topDirs,
    keyFiles,
    scripts,
    notes,
  };
}

async function detectEngine(root, files) {
  const has = async (p) => { try { await fs.stat(path.join(root, p)); return true; } catch { return false; } };
  if (await has("ProjectSettings/ProjectVersion.txt") || (await has("Assets") && await has("ProjectSettings"))) {
    let ver = "";
    try { ver = (await fs.readFile(path.join(root, "ProjectSettings/ProjectVersion.txt"), "utf8")).match(/m_EditorVersion:\s*(.+)/)?.[1] || ""; } catch {}
    return ver ? `Unity ${ver.trim()}` : "Unity";
  }
  if (await has("project.godot")) {
    let ver = "";
    try { ver = (await fs.readFile(path.join(root, "project.godot"), "utf8")).match(/config\/features=PackedStringArray\("([\d.]+)/)?.[1] || ""; } catch {}
    return ver ? `Godot ${ver}` : "Godot";
  }
  if (files.some((f) => f.toLowerCase().endsWith(".uproject"))) return "Unreal Engine";
  if (files.some((f) => f.toLowerCase().endsWith(".rpy"))) return "Ren'Py";
  if (await has("package.json")) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(root, "package.json"), "utf8"));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      for (const n of ["phaser", "pixi.js", "three", "babylonjs", "@babylonjs/core", "kaboom", "excalibur", "playcanvas", "cocos"]) {
        if (deps && deps[n]) return `웹 (${n})`;
      }
    } catch {}
    return "웹 / Node";
  }
  if (await has("index.html")) return "웹 (HTML)";
  if (files.some((f) => f.endsWith(".py"))) return "Python (pygame 등)";
  return "알 수 없음";
}

function guessEngineFromFile(file) {
  const ext = path.extname(file).toLowerCase();
  return { ".cs": "Unity/C#", ".gd": "Godot", ".js": "웹", ".ts": "웹", ".html": "웹 (HTML)", ".py": "Python", ".lua": "Lua" }[ext] || "알 수 없음";
}

async function readText(file, limit) {
  try {
    const fh = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(Math.max(0, Math.min(limit * 3, 400000)));
      const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
      const slice = buf.subarray(0, bytesRead);
      if (slice.includes(0)) return ""; // 바이너리
      let text = slice.toString("utf8");
      if (text.length > limit) text = text.slice(0, limit) + "\n…(이하 생략)";
      return text;
    } finally {
      await fh.close();
    }
  } catch {
    return "";
  }
}

function topN(obj, n) {
  return Object.fromEntries(Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n));
}

// AI에게 보낼 글로 바꾼다.
export function scanToText(scan) {
  if (!scan) return "";
  const lines = [];
  lines.push(`[프로젝트 경로] ${scan.root}`);
  lines.push(`[엔진 추정] ${scan.engine}`);
  lines.push(`[파일 수] ${scan.stats.files} (스크립트 ${scan.stats.scriptFiles ?? "?"})`);
  lines.push(`[확장자] ${Object.entries(scan.stats.byExt).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  if (scan.topDirs?.length) lines.push(`[폴더] ${scan.topDirs.map((d) => `${d.dir}(${d.count})`).join(", ")}`);
  for (const k of scan.keyFiles || []) lines.push(`\n--- 설정 파일: ${k.path} ---\n${k.content}`);
  for (const s of scan.scripts || []) lines.push(`\n--- 스크립트: ${s.path} ---\n${s.content}`);
  if (scan.notes?.length) lines.push(`\n[메모] ${scan.notes.join(" / ")}`);
  return lines.join("\n");
}
