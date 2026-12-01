import { pageMetadata } from "@/lib/metadata";
import { SectionPage } from "@/components/library/SectionPage";
import { withCraft } from "@/lib/cms/pages";

export const metadata = pageMetadata({
  title: "Prayer & fasting",
  description: "Prayer and fasting guides from Nairobi Chapel Ngong Road for adults, youth, children and families.",
  path: "/resources/prayer-fasting",
});

/** "This week" is worked out from today's date, so re-render daily */
export const revalidate = 86400;

export default async function Page() {
  await withCraft("library", "site", "pagePhotos");
  return <SectionPage section="prayer-fasting" />;
}
