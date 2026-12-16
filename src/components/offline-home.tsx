import AppIcon from "@/assets/icon.png";

const OfflineHome = () => (
  <section
    aria-labelledby="offline-home-title"
    className="flex h-full w-full items-center justify-center overflow-auto bg-sky-50 px-6 py-10 dark:bg-slate-950"
  >
    <div className="w-full max-w-sm rounded-2xl border border-sky-100 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-900">
      <img src={AppIcon} alt="" width={72} height={72} className="mx-auto mb-4 object-contain" />
      <p className="mb-2 text-sm font-semibold text-sky-800 dark:text-sky-300">
        VoceChat 第三方构建 · 非 RustDesk 官方客户端
      </p>
      <h1 id="offline-home-title" className="text-2xl font-semibold text-slate-900 dark:text-white">
        RustDesk (VoceChat)
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
        这是 VoceChat 聊天客户端，不提供远程桌面。此页不能登录，也不会收集账号或密码。
      </p>
    </div>
  </section>
);

export default OfflineHome;
