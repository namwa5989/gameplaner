// 키 아트 한 장 그리기: Gemini 이미지(나노바나나 계열) · OpenAI 이미지 · 오프라인 예시.
import fs from "node:fs/promises";
import path from "node:path";

export async function generateImage({ prompt, palette }, settings, outDir) {
  const provider = settings?.imageProvider || "offline";
  const full = `${prompt}\n\nColor palette: ${(palette || []).join(", ")}. Wide 16:9 composition. No text, no letters, no logos, no watermark.`;

  let bytes, ext;
  if (provider === "gemini") ({ bytes, ext } = await geminiImage(full, settings));
  else if (provider === "openai") ({ bytes, ext } = await openaiImage(full, settings));
  else ({ bytes, ext } = offlineImage(prompt, palette));

  await fs.mkdir(outDir, { recursive: true });
  const name = `art-${Date.now()}.${ext}`;
  await fs.writeFile(path.join(outDir, name), bytes);
  return name;
}

async function geminiImage(prompt, s) {
  if (!s.geminiKey) throw new Error("설정에서 Gemini API 키를 넣어 주세요.");
  const model = s.geminiImageModel || "gemini-2.5-flash-image";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": s.geminiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini 이미지 오류 ${res.status}: ${data.error?.message || "알 수 없음"}`);
  const part = (data.candidates?.[0]?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
  const inline = part?.inlineData || part?.inline_data;
  if (!inline?.data) throw new Error("Gemini가 그림을 돌려주지 않았어요. 프롬프트를 바꿔 다시 시도해 주세요.");
  const mime = inline.mimeType || inline.mime_type || "image/png";
  return { bytes: Buffer.from(inline.data, "base64"), ext: mime.includes("jpeg") ? "jpg" : "png" };
}

async function openaiImage(prompt, s) {
  if (!s.openaiKey) throw new Error("설정에서 OpenAI API 키를 넣어 주세요.");
  const res = await fetch(`${s.openaiBase || "https://api.openai.com/v1"}/images/generations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${s.openaiKey}` },
    body: JSON.stringify({ model: s.openaiImageModel || "gpt-image-1", prompt, size: "1536x1024", n: 1 }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI 이미지 오류 ${res.status}: ${data.error?.message || "알 수 없음"}`);
  const item = data.data?.[0];
  if (item?.b64_json) return { bytes: Buffer.from(item.b64_json, "base64"), ext: "png" };
  if (item?.url) {
    const img = await fetch(item.url);
    return { bytes: Buffer.from(await img.arrayBuffer()), ext: "png" };
  }
  throw new Error("OpenAI가 그림을 돌려주지 않았어요.");
}

// 키 없이도 화면을 확인할 수 있게 팔레트로 그린 자리 채움 그림.
function offlineImage(prompt, palette) {
  const p = palette?.length >= 3 ? palette : ["#1d1b26", "#3d3a50", "#c9a66b", "#e8e2d0", "#a63d40"];
  const esc = (t) => String(t).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${p[1]}"/></linearGradient></defs>
<rect width="1600" height="900" fill="url(#g)"/>
<circle cx="1180" cy="300" r="170" fill="${p[2]}" opacity="0.9"/>
<path d="M0 700 L260 520 L460 640 L720 430 L980 610 L1240 480 L1600 660 L1600 900 L0 900 Z" fill="${p[1]}" opacity="0.85"/>
<path d="M0 790 L320 650 L640 760 L960 640 L1300 770 L1600 700 L1600 900 L0 900 Z" fill="${p[0]}"/>
<rect x="760" y="560" width="26" height="80" fill="${p[4] || p[3]}"/>
<circle cx="773" cy="545" r="16" fill="${p[4] || p[3]}"/>
<text x="40" y="860" font-family="sans-serif" font-size="22" fill="${p[3] || "#fff"}" opacity="0.6">오프라인 예시 그림 — ${esc(String(prompt).slice(0, 90))}</text>
</svg>`;
  return { bytes: Buffer.from(svg, "utf8"), ext: "svg" };
}
