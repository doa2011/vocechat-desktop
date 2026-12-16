import AppIcon from "@/assets/icon.png";

const OfflineHome = () => (
  <section
    aria-labelledby="offline-home-title"
    className="flex h-full w-full items-center justify-center overflow-auto bg-indigo-50 px-6 py-10 dark:bg-slate-950"
  >
    <div className="w-full max-w-lg rounded-3xl border border-indigo-100 bg-white px-8 py-10 text-center shadow-md dark:border-slate-700 dark:bg-slate-900">
      <img src={AppIcon} alt="" width={72} height={72} className="mx-auto mb-5" />
      <h1 id="offline-home-title" className="text-3xl font-semibold text-indigo-950 dark:text-white">
        欢迎使用云笺
      </h1>
      <p className="mt-3 text-base text-slate-700 dark:text-slate-300">
        连接自己的聊天服务器，收发消息。
      </p>
      <p className="mt-4 text-sm leading-6 text-slate-600 dark:text-slate-400">
        请从左侧选择已配置的服务器，或使用「＋」添加。账号登录在您选择的服务器页面进行。
      </p>
    </div>
  </section>
);

export default OfflineHome;
