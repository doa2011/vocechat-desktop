const bridge = window.voceQuickReply;
const field = document.querySelector("#text");
const send = document.querySelector("#send");
const status = document.querySelector("#status");
const cancel = document.querySelector("#cancel");
const form = document.querySelector("form");
let invalid = false;

bridge.details().then((details) => {
  if (!details) return;
  document.querySelector("#recipient").textContent = `回复：${details.title}`;
  document.querySelector("#preview").textContent = details.preview;
  field.disabled = false;
  field.focus();
});
field.addEventListener("input", () => { send.disabled = invalid || !field.value.trim(); });
cancel.addEventListener("click", () => bridge.close());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") bridge.close();
  if (event.ctrlKey && event.key === "Enter" && !event.isComposing && !send.disabled) {
    event.preventDefault();
    form.requestSubmit();
  }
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
    send.disabled = !field.value.trim();
  } else {
    invalid = true;
    status.textContent = result.status === "uncertain"
      ? "发送结果未知，请到原会话核对，避免重复发送。"
      : "该通知已失效，请从原会话回复。";
  }
});
