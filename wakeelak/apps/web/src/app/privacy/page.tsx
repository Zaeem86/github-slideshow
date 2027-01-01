import { LegalPage, legalMetadata, type LegalSearch } from "@/components/LegalPage";

export const generateMetadata = legalMetadata("privacy");

export default function Page({ searchParams }: { searchParams: LegalSearch }) {
  return <LegalPage doc="privacy" searchParams={searchParams} />;
}
