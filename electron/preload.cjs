// 화면에 열어 주는 함수 목록. 화면은 Node를 직접 만지지 못하고 이것만 부른다.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

async function call(channel, ...args) {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

contextBridge.exposeInMainWorld("gf", {
  listProjects: () => call("projects:list"),
  getProject: (id) => call("projects:get", id),
  saveProject: (pj) => call("projects:save", pj),
  deleteProject: (id) => call("projects:delete", id),
  getSettings: () => call("settings:get"),
  saveSettings: (s) => call("settings:save", s),
  pickFolder: () => call("dialog:pickFolder"),
  scan: (p) => call("scan", p),
  ai: (task, payload) => call("ai", task, payload),
  image: (args) => call("image", args),
  imageDataUrl: (url) => call("image:dataUrl", url),
  saveFile: (opts) => call("file:save", opts),
  openJson: () => call("file:openJson"),
  savePdf: (name) => call("pdf", name),
  showInFolder: (p) => call("shell:show", p),
  // 끌어다 놓은 파일·폴더의 실제 경로
  pathForFile: (file) => webUtils.getPathForFile(file),
  onMenu: (fn) => ipcRenderer.on("menu", (_e, cmd) => fn(cmd)),
});
