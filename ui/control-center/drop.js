"use strict";

// ───────────────────────── drop a .fwz on the window to install it ─────────────────────────

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");

document.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dropping"); }
});
document.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dropping");
  const files = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter((f) => /\.(fwz|zip|fwtheme|fwdesk)$/i.test(f.name));
  if (!files.length) return toast(t("只能打開 .fwz 組件、.fwtheme 主題或 .fwdesk 桌面方案檔案"));
  host.postMessageWithAdditionalObjects({ m: "package.drop" }, files);
});
