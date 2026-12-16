const bridge = window.voceQuickReply;
const field = document.querySelector("#text");
const send = document.querySelector("#send");
const status = document.querySelector("#status");
const cancel = document.querySelector("#cancel");
const form = document.querySelector("form");
let invalid = false;
let composing = false;
const updateSend = () => { send.disabled = invalid || field.disabled || !field.value.trim(); };

bridge.details().then((details) => {
  if (!details) { status.textContent = "该通知已失效。"; return; }
  document.querySelector("#recipient").textContent = details.title || "快捷回复";
  document.querySelector("#preview").textContent = details.preview;
  field.disabled = false;
  field.focus();
  updateSend();
}).catch(() => { status.textContent = "无法读取通知。"; });
field.addEventListener("input", updateSend);
field.addEventListener("compositionstart", () => { composing = true; });
field.addEventListener("compositionend", () => { composing = false; });
field.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || composing || event.isComposing || event.keyCode === 229) return;
  if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) return; // native textarea newline
  if (event.altKey || event.metaKey) return;
  event.preventDefault();
  if (event.ctrlKey) {
    const start = field.selectionStart;
    const end = field.selectionEnd;
    if (field.value.length - (end - start) < field.maxLength) {
      field.setRangeText("\n", start, end, "end");
      updateSend();
    }
    return;
  }
  if (!event.repeat && !send.disabled) form.requestSubmit();
});
cancel.addEventListener("click", () => bridge.close());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !composing && !event.isComposing && event.keyCode !== 229 && !cancel.disabled) bridge.close();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (send.disabled || !field.value.trim()) return;
  send.disabled = field.disabled = cancel.disabled = true;
  status.textContent = "发送中…";
  let result;
  try { result = await bridge.send(field.value); } catch { result = { status: "uncertain" }; }
  cancel.disabled = false;
  if (result.status === "sent") return bridge.close();
  field.disabled = false;
  if (result.status === "rejected") {
    status.textContent = "服务器未接受回复，可修改后重试。";
    updateSend();
    field.focus();
  } else {
    invalid = true;
    status.textContent = result.status === "uncertain"
      ? "发送结果未知，请到原会话核对，避免重复发送。"
      : "该通知已失效，请从原会话回复。";
  }
});
