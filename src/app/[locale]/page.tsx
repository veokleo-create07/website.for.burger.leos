import { getTranslations } from "next-intl/server";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";

export default async function LocalePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const t = await getTranslations({ locale, namespace: "HomePage" });

  return (
    <main className="simple-home" aria-labelledby="simple-home-title">
      <div className="simple-home-content">
        <p className="simple-home-kicker">{t("location")}</p>
        <h1 id="simple-home-title" className="simple-home-title">
          {t("simpleTitle")}
        </h1>
        <p className="simple-home-description">{t("description")}</p>
        <a className="simple-home-button" href={`/${locale}/reservierung`}>
          {t("reserve")}
        </a>
      </div>
    </main>
  );
}
