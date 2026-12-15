import CloudIcon from "@/assets/icon.png";

const OfflineHome = () => (
  <section
    aria-labelledby="offline-home-title"
    className="flex h-full w-full items-center justify-center overflow-auto bg-sky-50 px-6 py-10 dark:bg-slate-950"
  >
    <div className="w-full max-w-sm rounded-2xl border border-sky-100 bg-white p-8 text-center shadow-xl dark:border-slate-700 dark:bg-slate-900">
      <img src={CloudIcon} alt="" width={72} height={72} className="mx-auto mb-4" />
      <p className="mb-2 text-sm font-semibold text-sky-800 dark:text-sky-300">
        静态演示 · 非微软官方页面
      </p>
      <h1 id="offline-home-title" className="text-2xl font-semibold text-slate-900 dark:text-white">
        OneDrive 登录预览
      </h1>
      <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
        此页仅作展示，不能登录，也不会收集账号或密码。
      </p>
    </div>
  </section>
);

export default OfflineHome;
