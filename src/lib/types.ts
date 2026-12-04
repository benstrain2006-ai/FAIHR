export type Ats = "greenhouse" | "lever" | "ashby";

export interface Criteria {
  titles: string[];
  locations: string[];
  remoteOk: boolean;
  salaryMin?: number;
  seniority: string[];
  mustHave: string[];
  dealBreakers: string[];
}

export interface Company {
  id?: number;
  name: string;
  domain: string;
  ats?: Ats;
  boardToken?: string;
  about?: string | null;
}

export interface Posting {
  id?: number;
  companyId?: number;
  externalId: string;
  title: string;
  location: string | null;
  remote: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  description: string;
  applyUrl: string;
  postedAt: string | null;
}

export type EmailStatus = "valid" | "invalid" | "unknown" | "accept_all";

export interface Contact {
  id?: number;
  companyId?: number;
  fullName: string;
  title: string | null;
  email: string | null;
  emailStatus: EmailStatus | null;
  phone: string | null;
  linkedinUrl?: string | null;
  location: string | null;
  source: "pdl" | "hunter";
  rank?: number;
}

export type MatchStatus = "saved" | "applied" | "contacted" | "replied" | "interview" | "offer" | "rejected";

export interface Match {
  id?: number;
  userId: string;
  postingId: number;
  score: number;
  reasons: string;
  status: MatchStatus;
}
