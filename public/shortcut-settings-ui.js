const api = window.voceShortcutSettings;
const notificationState = document.querySelector("#notification-state");
const showNotificationState = (enabled) => {
  notificationState.textContent = "弹窗通知：" + (enabled ? "已开启" : "已关闭");
};
let notificationStateUpdated = false;
api.onNotificationState((enabled) => {
  notificationStateUpdated = true;
  showNotificationState(enabled);
});

function describe(details) {
  if (!details.accelerator) return "全局快捷键已禁用。";
  return details.active ? "当前生效：" + details.active : details.accelerator + " 未能注册，可能被占用。";
}

const rows = Array.from(document.querySelectorAll("form[data-shortcut]"), (form) => {
  const action = form.dataset.shortcut;
  const field = form.querySelector("input");
  const status = form.querySelector(".shortcut-status");
  const controls = [field, ...form.querySelectorAll("button")];
  const enable = (enabled) => controls.forEach((el) => { el.disabled = !enabled; });
  let defaultKey;
  let saving = false;
  async function setShortcut(value) {
    if (!defaultKey || saving) return;
    saving = true;
    enable(false);
    try {
      const result = await api.save(action, value);
      if (!result) throw new Error("Settings unavailable");
      if (result.status === "ok") {
        field.value = result.details.accelerator;
        status.textContent = describe(result.details);
      } else {
        const reason = result.status === "conflict" ? "新快捷键无法注册，可能已被占用。"
          : result.status === "invalid" ? "格式无效，请输入 Alt+X 这样带修饰键的组合。"
          : "无法保存，设置未改动。";
        status.textContent = reason + " " + describe(result.details);
      }
    } catch { status.textContent = "无法保存快捷键设置。"; }
    finally {
      enable(true);
      saving = false;
    }
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); void setShortcut(field.value); });
  form.querySelector("[data-disable]").addEventListener("click", () => { void setShortcut(""); });
  form.querySelector("[data-reset]").addEventListener("click", () => { void setShortcut(defaultKey); });
  return { action, field, status, init(details) {
    defaultKey = details.defaultAccelerator;
    field.value = details.accelerator;
    status.textContent = describe(details);
    enable(true);
  } };
});
api.details().then((details) => {
  if (!details) throw new Error("Settings unavailable");
  for (const row of rows) row.init(details[row.action]);
  if (!notificationStateUpdated) showNotificationState(details.showToasts);
  rows[0]?.field.focus();
}).catch(() => {
  for (const row of rows) row.status.textContent = "无法读取快捷键设置。";
  if (!notificationStateUpdated) notificationState.textContent = "无法读取弹窗通知状态。";
});
