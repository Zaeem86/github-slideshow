import { LegalPage, legalMetadata, type LegalSearch } from "@/components/LegalPage";

export const generateMetadata = legalMetadata("terms");

export default function Page({ searchParams }: { searchParams: LegalSearch }) {
  return <LegalPage doc="terms" searchParams={searchParams} />;
}
