import { pageMetadata } from "@/lib/metadata";
import { SectionPage } from "@/components/library/SectionPage";
import { withCraft } from "@/lib/cms/pages";

export const metadata = pageMetadata({
  title: "Quest Kids",
  description: "Quest Kids weekly craft guides from Nairobi Chapel Ngong Road, to go with what children are learning at Quest.",
  path: "/resources/quest-kids",
});

/** "This week" is worked out from today's date, so re-render daily */
export const revalidate = 86400;

export default async function Page() {
  await withCraft("library", "site", "pagePhotos");
  return <SectionPage section="quest-kids" />;
}
