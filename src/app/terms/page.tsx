import { policies } from "@content/policies";
import { PolicyPage } from "@/components/a/PolicyPage";
import { pageMetadata } from "@/lib/metadata";
import { withCraft } from "@/lib/cms/pages";

const policy = policies.terms;

export const metadata = pageMetadata({ title: policy.title, description: policy.description, path: "/terms" });

export default async function TermsPage() {
  await withCraft("site", "pagePhotos", "policies");
  return <PolicyPage policy={policy} />;
}
