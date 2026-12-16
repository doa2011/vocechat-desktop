const api = window.voceShortcutSettings;
const field = document.querySelector("#accelerator");
const status = document.querySelector("#status");
const controls = [field, ...document.querySelectorAll("button")];
let defaultKey = "Alt+S";
let saving = false;
function describe(details) {
  if (!details.accelerator) return "全局快捷键已禁用。";
  return details.active ? "当前生效：" + details.active : details.accelerator + " 未能注册，可能被占用。";
}
api.details().then((details) => {
  if (!details) return;
  defaultKey = details.defaultAccelerator;
  field.value = details.accelerator;
  status.textContent = describe(details);
  controls.forEach((el) => { el.disabled = false; });
  field.focus();
}).catch(() => { status.textContent = "无法读取快捷键设置。"; });
async function setShortcut(value) {
  if (saving) return;
  saving = true;
  controls.forEach((el) => { el.disabled = true; });
  try {
    const result = await api.save(value);
    if (!result) throw new Error("Settings unavailable");
    if (result.status === "ok") {
      field.value = result.details.accelerator;
      status.textContent = describe(result.details);
    } else {
      const reason = result.status === "conflict" ? "新快捷键无法注册，可能已被占用。"
        : result.status === "invalid" ? "格式无效，请输入 Alt+S 这样带修饰键的组合。"
        : "无法保存，设置未改动。";
      status.textContent = reason + " " + describe(result.details);
    }
  } catch { status.textContent = "无法保存快捷键设置。"; }
  finally {
    controls.forEach((el) => { el.disabled = false; });
    saving = false;
  }
}
document.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); void setShortcut(field.value); });
document.querySelector("#disable").addEventListener("click", () => { void setShortcut(""); });
document.querySelector("#reset").addEventListener("click", () => { void setShortcut(defaultKey); });
