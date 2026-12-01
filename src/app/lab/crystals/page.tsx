import type { Metadata } from "next";
import CandidateStage from "@/components/lab/CandidateStage";

// Test-only: hero-crystal candidates for comparison (?c=<id>). Not linked,
// not in the sitemap, not indexed; its assets are git-ignored.
export const metadata: Metadata = {
  title: "Crystal candidates",
  robots: { index: false, follow: false },
};

export default function CrystalCandidatesPage() {
  return <CandidateStage />;
}
