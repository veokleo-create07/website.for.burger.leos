import { ReservationPage } from "./reservierung/page";

export default function LocalePage({ params }: PageProps<"/[locale]">) {
  return <ReservationPage params={params} />;
}
