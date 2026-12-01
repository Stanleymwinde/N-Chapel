import { policies } from "@content/policies";
import { PolicyPage } from "@/components/a/PolicyPage";
import { pageMetadata } from "@/lib/metadata";
import { withCraft } from "@/lib/cms/pages";

const policy = policies.privacy;

export const metadata = pageMetadata({ title: policy.title, description: policy.description, path: "/privacy" });

export default async function PrivacyPage() {
  await withCraft("site", "pagePhotos", "policies");
  return <PolicyPage policy={policy} />;
}
