import { createFileRoute } from "@tanstack/react-router";
import { LoveVapeLogo } from "@/components/LoveVapeLogo";

export const Route = createFileRoute("/backup")({
  head: () => ({
    meta: [
      { title: "LoveVape — Мы на связи" },
      {
        name: "description",
        content: "Запасной аккаунт LoveVape — мы всегда остаёмся на связи.",
      },
    ],
  }),
  component: BackupContactPage,
});

function BackupContactPage() {
  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-background px-4 py-12 text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_50%_0%,oklch(0.66_0.27_355_/_0.2),transparent_55%),radial-gradient(ellipse_at_90%_100%,oklch(0.66_0.27_355_/_0.1),transparent_45%)]"
      />
      <section className="w-full max-w-2xl rounded-3xl border-white/10 bg-card/80 px-6 py-10 text-center shadow-[0_24px_100px_-40px_oklch(0.66_0.27_355_/_0.55)] backdrop-blur-xl sm:px-12 sm:py-14">
        <LoveVapeLogo className="mx-auto mb-8 h-20 w-auto rounded-2xl object-contain sm:h-24" />
        <h1 className="mb-6 text-2xl font-extrabold tracking-tight sm:text-3xl">
          Всем привет! 👋 На связи LoveVape ❤️
        </h1>
        <div className="space-y-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
          <p>
            Если вы перешли по данному QR-коду, значит, у нас возникли временные
            технические неполадки с основным аккаунтом.
          </p>
          <p>
            Для вашего удобства мы создали запасной аккаунт, через который вы
            всегда можете с нами связаться.
          </p>
          <p>Остаёмся на связи! Спасибо за понимание и что вы с нами! ❤️</p>
        </div>
        <p className="mt-8 text-lg font-bold text-foreground sm:text-xl">
          Ваша команда LoveVape
        </p>
      </section>
    </main>
  );
}
