import { getTranslations } from "next-intl/server";
import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { routing } from "@/i18n/routing";

export default async function LocalePage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();

  const t = await getTranslations({ locale, namespace: "HomePage" });

  return (
    <main className="simple-home">
      <a className="simple-home-button" href={`/${locale}/reservierung`}>
        {t("reserve")}
      </a>
    </main>
  );
}
