import { LegalPage, legalMetadata, type LegalSearch } from "@/components/LegalPage";

export const generateMetadata = legalMetadata("cookies");

export default function Page({ searchParams }: { searchParams: LegalSearch }) {
  return <LegalPage doc="cookies" searchParams={searchParams} />;
}
