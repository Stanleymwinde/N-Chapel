import { policies } from "@content/policies";
import { PolicyPage } from "@/components/a/PolicyPage";
import { pageMetadata } from "@/lib/metadata";
import { withCraft } from "@/lib/cms/pages";

const policy = policies.safeguarding;

export const metadata = pageMetadata({ title: policy.title, description: policy.description, path: "/safeguarding" });

export default async function SafeguardingPage() {
  await withCraft("site", "pagePhotos", "policies");
  return <PolicyPage policy={policy} />;
}
