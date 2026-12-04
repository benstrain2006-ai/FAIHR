import { NextResponse } from "next/server";
import { authorizedCron } from "@/lib/cron";
import { env } from "@/lib/env";
import { adminClient } from "@/lib/supabase/admin";
import { supabasePipelineStore } from "@/lib/store/supabase";
import { runPipeline, limitsFromEnv } from "@/lib/pipeline";
import { ingestAll } from "@/lib/jobs/ingest";
import { scoreFit } from "@/lib/match/score";
import { pdlProvider, fetchCompanyAbout } from "@/lib/contacts/pdl";
import { hunterFindEmail, verifyEmail } from "@/lib/contacts/hunter";
import { tailorResume } from "@/lib/drafts/resume";
import { draftCoverLetter, draftOutreach } from "@/lib/drafts/draft";

export const maxDuration = 800;

export async function GET(req: Request) {
  if (!authorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const pdlKey = env("PDL_API_KEY");
  const hunterKey = env("HUNTER_API_KEY");
  const result = await runPipeline({
    store: supabasePipelineStore(adminClient()),
    now: () => new Date(),
    limits: limitsFromEnv(process.env),
    ingest: (companies, store) => ingestAll({ companies, store }),
    score: (resume, p, c) => scoreFit(resume, p, c),
    contactDeps: {
      provider: pdlProvider(pdlKey),
      findEmail: (name, domain) => hunterFindEmail(hunterKey, name, domain),
      verify: (email) => verifyEmail(hunterKey, email),
    },
    fetchAbout: (domain) => fetchCompanyAbout(pdlKey, domain),
    tailor: (resume, p) => tailorResume(resume, p),
    coverLetter: (resume, p, name) => draftCoverLetter(resume, p, name),
    draft: (i) => draftOutreach(i),
  });
  return NextResponse.json(result);
}
