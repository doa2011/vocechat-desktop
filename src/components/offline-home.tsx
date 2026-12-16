import AppIcon from "@/assets/icon.png";

const OfflineHome = () => (
  <section
    aria-labelledby="offline-home-title"
    className="flex h-full w-full items-center justify-center overflow-auto bg-indigo-50 px-6 py-10 dark:bg-slate-950"
  >
    <div className="w-full max-w-sm rounded-3xl border border-indigo-100 bg-white px-8 py-8 text-center shadow-md dark:border-slate-700 dark:bg-slate-900">
      <img src={AppIcon} alt="" width={72} height={72} className="mx-auto mb-4" />
      <h1 id="offline-home-title" className="text-3xl font-semibold text-indigo-950 dark:text-white">
        欢迎使用云笺
      </h1>
    </div>
  </section>
);

export default OfflineHome;
