import type {
  Application,
  ApplicationStatus,
  ChatMessage,
  ChatMode,
  ChatSession,
  ChatSessionDetail,
  DigestPreview,
  GeneratedStory,
  InboxStatus,
  InboxSyncApplyPayload,
  InboxSyncApplyResult,
  InboxSyncCandidatesResult,
  LlmConfig,
  PipelineEvent,
  PostMessageResult,
  PricingWindow,
  ProviderInfo,
  ProviderTestResult,
  RankedJob,
  RemindersStatus,
  ResumeVersion,
  Run,
  RunCompare,
  SavedAnswer,
  StatsResponse,
} from "./types";

// Empty by default so every request is same-origin. Dev used to point straight
// at http://127.0.0.1:8000, which is a different origin from localhost:3000 —
// and a SameSite=Lax session cookie is not sent cross-origin, so auth would
// silently never work. next.config.ts rewrites /api to the API instead.
// Production is already same-origin behind Traefik.
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "";

export type OnboardingStatus = {
  onboarded: boolean;
  marked_complete: boolean;
  can_run: boolean;
  /** True while this account still holds values filled from the sample. */
  sample_data: boolean;
  /** What the journey has captured so far, before any LLM has touched it. */
  intake: {
    notes: boolean;
    resume_text: boolean;
    drafts: number;
  };
  steps: {
    provider: boolean;
    contact: boolean;
    resume: boolean;
    bio: boolean;
    stories: number;
  };
};

/** One part of the profile. `partial` means a draft exists. */
export type ProfilePart = {
  id: string;
  label: string;
  hint: string;
  state: "empty" | "partial" | "filled";
};

export type ProfileStrength = {
  phase: "formation" | "depth";
  filled: number;
  partial: number;
  total: number;
  score: number;
  parts: ProfilePart[];
  next: { id: string; label: string; hint: string } | null;
  /** `gaps` is a capped sample, so `covered + gaps` falls short of `total`. */
  coverage: { covered: string[]; gaps: string[]; total: number };
};

/** One job. `bullets_all` is the full pool the tailor selects from per job. */
export type ExperienceEntry = {
  company: string;
  role: string;
  location?: string;
  start_date?: string;
  end_date?: string;
  bullets_all: string[];
};

export type ProjectEntry = {
  name: string;
  tech?: string;
  link?: string;
  bullets_all: string[];
};

export type EducationEntry = {
  school: string;
  degree: string;
  location?: string;
  start_date?: string;
  end_date?: string;
  gpa?: string;
  coursework?: string[];
};

export type MasterProfile = {
  identity_titles: string[];
  seniority: "student" | "new-grad" | "professional";
};

/**
 * The master resume as the structured editor sees it. Hand-written against
 * MASTER_RESUME_SCHEMA; the server validates, so drift shows up as a 400 with a
 * named field rather than a corrupt file. `skills` is a mapping — canonical
 * since PR #57, never the old {group, items} list.
 */
export type MasterResume = {
  profile?: MasterProfile;
  summary_options?: string[];
  core_skills?: string[];
  ats_adjacent_skills?: string[];
  skills?: Record<string, string[]>;
  experience?: ExperienceEntry[];
  projects?: ProjectEntry[];
  education?: EducationEntry[];
};

/**
 * One story, as the structured editor sees it: frontmatter fields plus the
 * prose body. The three tag lists are what `reference_loader._score` actually
 * weighs, which is why they get a picker instead of a line of YAML.
 */
export type StoryDoc = {
  title: string;
  tags: string[];
  role_fit: string[];
  company_fit: string[];
  one_liner: string;
  body: string;
};

/** One `**Label:** a, b, c` block of the committed stories/_INDEX.md taxonomy. */
export type TagGroup = {
  label: string;
  /** The frontmatter list this group feeds: tags, role_fit or company_fit. */
  field: string;
  tags: string[];
};

/** One scraper's on/off switch, keyed by its `sources.<key>` block. */
export type SourceToggle = { key: string; enabled: boolean };

/**
 * The four config.yaml sections the /config forms own. `llm` is edited on
 * /workflows, `inbox` by the Gmail card, `user` during onboarding, `pricing`
 * only in the raw YAML — none of them appear here.
 */
export type SearchTargets = { keywords: string[]; job_type: import("./job-types").JobType };

export type ConfigSections = {
  search: {
    keywords: string[];
    job_type: import("./job-types").JobType;
    min_match_score: number;
    max_jobs_per_day: number;
    remote_ok: boolean;
    onsite_cities: string[];
    countries: string[];
  };
  sources: {
    toggles: SourceToggle[];
    greenhouse_extra_companies: string[];
  };
  output: {
    produce_pdf: boolean;
    font_name: string;
    base_font_size: number;
    margins_inches: number;
  };
  reminders: {
    digest_enabled: boolean;
    digest_to: string;
    deadline_window_days: number;
    follow_up_days: number;
  };
};

export type ProviderSetup = {
  id: string;
  label: string;
  recommended: boolean;
  why: string;
  model: string;
  /** Deep link to the page where the key is created. */
  console_url: string;
  signup_url: string | null;
  /** Where to add credit, for providers that are prepaid. */
  billing_url: string | null;
  docs_url: string | null;
  steps: string[];
  key_shape: { prefix: string; min_len: number };
  /** Plain description of a valid key, so "did I copy the right thing?" has an answer. */
  key_hint: string;
  /** The provider shows the full key only once, at creation. */
  shown_once: boolean;
  cost_note: string;
  needs_key: boolean;
  verified_on: string;
  /** Set once the steps are old enough that only the deep link is trustworthy. */
  stale: boolean;
};

export type IntakeThread = { label: string; kind: "company" | "topic" | "phrase" };

export type JobPreview = {
  state: "idle" | "running" | "ready" | "error";
  total: number;
  matched: number;
  sources_ok: number;
  sources_total: number;
  sample: { title: string; company: string; location: string; url: string }[];
  error: string | null;
};

export type EnrichStep = { id: string; label: string; part: string };

export type EnrichStepResult = {
  id: string;
  done: boolean;
  skipped: boolean;
  part: string;
  result: unknown;
};

/** Thrown on any non-2xx so callers can branch on the status code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Where to send someone whose session has expired. Set by AuthGate so this
 * module does not have to import the router (it is called from plain functions,
 * not components).
 */
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

/** Paths where a 401 is the answer, not a session problem. */
const AUTH_PATHS = [
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/demo",
  "/api/auth/me",
];

async function http<T>(path: string, init?: RequestInit): Promise<T> {
  // A multipart body must set its own Content-Type: the boundary is generated
  // by the browser, so forcing application/json here makes the upload
  // unparseable on the server.
  const isForm =
    typeof FormData !== "undefined" && init?.body instanceof FormData;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    // Send the session cookie. Without this the API sees every request as
    // anonymous and 401s it.
    credentials: "include",
    headers: {
      ...(isForm ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.text();
      if (res.headers.get("content-type")?.includes("text/html") || body.trimStart().startsWith("<")) {
        detail = "The service is temporarily unavailable. Please retry in a moment.";
      } else {
        try {
          const payload = JSON.parse(body) as { detail?: unknown };
          if (typeof payload.detail === "string") {
            detail = payload.detail.slice(0, 500);
          } else if (Array.isArray(payload.detail)) {
            detail = payload.detail.map((item: { msg?: unknown }) =>
              typeof item?.msg === "string" ? item.msg : "Invalid input",
            ).join("; ").slice(0, 500);
          } else {
            detail = "The request failed. Please retry.";
          }
        } catch {
          detail = body.slice(0, 500);
        }
      }
    } catch {}
    if (!detail) detail = "The request failed. Please retry.";
    if (res.status === 401 && !AUTH_PATHS.some((p) => path.startsWith(p))) {
      onUnauthorized?.();
    }
    throw new ApiError(
      res.status,
      detail,
      `${res.status} ${res.statusText}: ${detail}`,
    );
  }
  return res.json() as Promise<T>;
}

/**
 * What GET /api/secrets reports: which API keys are stored, never their values.
 * `readable: false` means the row exists but could not be decrypted — the
 * server's encryption key was rotated or lost, and the user must re-enter it.
 */
export type StoredSecrets = {
  key_configured: boolean;
  detail?: string;
  secrets: { name: string; readable: boolean; preview: string | null }[];
};

export type CurrentUser = {
  id: number;
  email: string;
  is_owner: boolean;
  /** The shared demo account: its AI responses are simulated, not live calls. */
  is_demo: boolean;
  created_at: string;
};

export type DeploymentVersion = {
  version: string;
  revision: string;
};

export type RecordedApplicationAnswer = {
  question: string;
  answer: string;
  source: "extension" | "mcp";
  recorded_at: string;
};

export type McpConnection = {
  id: string;
  name: string;
  can_write: boolean;
  created_at: string;
  expires_at: string;
};

export const api = {
  listMcpConnections: () => http<McpConnection[]>("/api/mcp-connections"),
  createMcpConnection: (body: { name: string; can_write: boolean }) =>
    http<McpConnection & { token: string }>("/api/mcp-connections", {
      method: "POST",
      body: JSON.stringify(body),
      cache: "no-store",
    }),
  revokeMcpConnection: (id: string) =>
    http<{ revoked: boolean }>(`/api/mcp-connections/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listJobs: (params: import('./types').FeedQuery = {}) => {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined) qs.set(key, String(value));
    return http<{ items: import('./types').FeedJob[]; next_offset: number | null }>(`/api/jobs?${qs}`);
  },
  discoveryStatus: () => http<import('./types').DiscoveryStatus>('/api/jobs/discovery'),
  setDiscovery: (enabled: boolean) => http<import('./types').DiscoveryStatus>('/api/jobs/discovery', { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  updateJob: (id: number, body: { saved?: boolean; dismissed?: boolean; applied?: boolean }) => http<{ ok: boolean }>(`/api/jobs/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  generateJob: (id: number) => http<{ run_id: number }>(`/api/jobs/${id}/generate`, { method: 'POST' }),
  // `demo` tells the unauthenticated login page whether to offer the demo.
  health: () => http<{ ok: boolean; demo: boolean }>("/api/health"),
  version: () => http<DeploymentVersion>("/api/version"),

  me: () => http<CurrentUser>("/api/auth/me"),
  login: (email: string, password: string) =>
    http<CurrentUser>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  signup: (email: string, password: string) =>
    http<CurrentUser>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  demoLogin: () =>
    http<CurrentUser>("/api/auth/demo", { method: "POST" }),
  logout: () => http<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  changePassword: (current_password: string, new_password: string) =>
    http<{ ok: boolean }>("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),

  startRun: (body: {
    execution_mode?: 'immediate' | 'batch';
    batch_routes?: Record<string, import('./batch-run').BatchRoute>;
    dry_run?: boolean;
    no_pdf?: boolean;
    no_cache?: boolean;
    max_jobs?: number;
    scheduled_for?: string;
  }) =>
    http<Run>("/api/runs", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getPricingWindow: () => http<PricingWindow>("/api/pricing-window"),

  batchCapabilities: () => http<import('./batch-run').BatchCapability[]>('/api/batch-capabilities'),
  batchStatus: (id: number) => http<import('./batch-run').BatchSummary>(`/api/runs/${id}/batch`),
  previewBatchRecovery: (id: number, item_ids: string[], action: string) =>
    http<{preview_token: string; item_ids: string[]; action: string; notice: string}>(`/api/runs/${id}/batch/preview`,
      {method: 'POST', body: JSON.stringify({item_ids, action})}),
  confirmBatchRecovery: (id: number, action: string, preview_token: string) =>
    http(`/api/runs/${id}/batch/${action}`, {method: 'POST', body: JSON.stringify({preview_token})}),
  cancelBatch: (id: number) => http(`/api/runs/${id}/batch/cancel`, {method: 'POST'}),
  resumeBatch: (id: number) => http(`/api/runs/${id}/batch/resume`, {method: 'POST'}),
  reconcileBatch: (id: number, job_id: number, provider_id: string) =>
    http(`/api/runs/${id}/batch/reconcile`, {method: 'POST', body: JSON.stringify({job_id, provider_id})}),

  listRuns: () => http<Run[]>("/api/runs"),
  getRun: (id: number) => http<Run>(`/api/runs/${id}`),
  stopRun: (id: number, graceful: boolean) =>
    http<Run>(`/api/runs/${id}/stop`, {
      method: "POST",
      body: JSON.stringify({ graceful }),
    }),
  getRunLog: (id: number) =>
    http<{ text: string; path: string }>(`/api/runs/${id}/log`),

  listApplications: (params?: {
    run_id?: number;
    status?: ApplicationStatus;
  }) => {
    const qs = new URLSearchParams();
    if (params?.run_id != null) qs.set("run_id", String(params.run_id));
    if (params?.status) qs.set("status", params.status);
    const q = qs.toString();
    return http<Application[]>(`/api/applications${q ? `?${q}` : ""}`);
  },
  getApplication: (id: number) => http<Application>(`/api/applications/${id}`),
  getRecordedApplicationAnswers: (id: number) =>
    http<RecordedApplicationAnswer[]>(`/api/applications/${id}/recorded-answers`),
  patchApplication: (
    id: number,
    body: Partial<
      Pick<Application, "status" | "notes" | "tags" | "applied_at" | "deadline">
    >,
  ) =>
    http<Application>(`/api/applications/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  bulkUpdateApplications: (
    ids: number[],
    body: { status?: ApplicationStatus; add_tags?: string[] },
  ) =>
    http<Application[]>(`/api/applications/bulk`, {
      method: "POST",
      body: JSON.stringify({ ids, ...body }),
    }),
  exportApplicationsCsv: async (ids: number[] = []) => {
    // Does not go through http() because it returns a blob, so it needs its
    // own credentials: "include".
    const res = await fetch(`${API_BASE}/api/applications/export`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "applications.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  extractJob: (url: string) =>
    http<{
      company: string;
      title: string;
      location: string;
      remote: boolean;
      description: string;
      additional_questions: string[];
      specific_instructions: string;
      url: string;
    }>("/api/single-job/extract", {
      method: "POST",
      body: JSON.stringify({ url }),
    }),

  getStats: () => http<StatsResponse>("/api/stats"),

  listProviders: () => http<ProviderInfo[]>("/api/providers"),
  listProviderModels: (provider: string, body: { api_key?: string; account_id?: string; catalog?: boolean }) =>
    http<{ models: string[]; source?: "catalog" }>(`/api/providers/${encodeURIComponent(provider)}/models`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  configureProvider: (provider: string, body: { model: string; api_key?: string; account_id?: string }) =>
    http<{ ok: boolean }>(`/api/providers/${encodeURIComponent(provider)}/configuration`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  testProvider: (provider: string) =>
    http<ProviderTestResult>("/api/providers/test", {
      method: "POST",
      body: JSON.stringify({ provider }),
    }),

  // ----- Per-workflow LLM routing -----
  getLlmConfig: () => http<LlmConfig>("/api/llm-config"),
  putLlmConfig: (body: {
    global: { primary: string | null; fallbacks: string[] };
    tasks: Record<
      string,
      {
        primary?: string | null;
        fallbacks?: string[];
        models?: Record<string, string>;
        thinking?: "off" | "low" | "on" | boolean | null;
        method?: "llm" | "bm25" | null;
      }
    >;
  }) =>
    http<{ ok: boolean }>("/api/llm-config", {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // ----- LLM-assisted master data -----
  generateStory: (body: { description: string; provider?: string }) =>
    http<GeneratedStory>("/api/master-data/stories/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  suggestKeywords: (body: {
    description: string;
    existing?: string[];
    provider?: string;
  }) =>
    http<{ keywords: string[] }>("/api/master-data/roles/suggest", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  tweakContent: (body: {
    kind: "story" | "bio" | "resume";
    text: string;
    instruction: string;
    provider?: string;
  }) =>
    http<{ text: string }>("/api/master-data/tweak", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  compareRuns: (a: number, b: number) =>
    http<RunCompare>(`/api/compare?a=${a}&b=${b}`),

  listRankedJobs: (
    runId: number,
    only: "all" | "selected" | "rejected" | "generated" | "dismissed" = "all",
  ) => http<RankedJob[]>(`/api/runs/${runId}/ranked?only=${only}`),
  generateRanked: (rankedId: number) =>
    http<{ run_id: number }>(`/api/ranked/${rankedId}/generate`, {
      method: "POST",
    }),
  dismissRanked: (rankedId: number, dismissed: boolean) =>
    http<RankedJob>(`/api/ranked/${rankedId}/dismiss`, {
      method: "POST",
      body: JSON.stringify({ dismissed }),
    }),

  // Close-the-loop: inbox sync + reminders
  inboxStatus: () => http<InboxStatus>("/api/inbox/status"),
  inboxTest: () => http<{ ok: boolean }>("/api/inbox/test", { method: "POST" }),
  inboxSyncCandidates: (days?: number) => {
    const qs = days ? `?days=${days}` : "";
    return http<InboxSyncCandidatesResult>(`/api/inbox/sync/candidates${qs}`);
  },
  inboxSyncApply: (payload: InboxSyncApplyPayload) =>
    http<InboxSyncApplyResult>("/api/inbox/sync/apply", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  inboxOauthCredentials: (clientId: string, clientSecret: string) =>
    http<{ ok: boolean }>("/api/inbox/oauth/credentials", {
      method: "PUT",
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
    }),
  inboxOauthDisconnect: () =>
    http<{ ok: boolean }>("/api/inbox/oauth/disconnect", { method: "POST" }),
  inboxOauthAuthorizeUrl: () => `${API_BASE}/api/inbox/oauth/authorize`,
  remindersStatus: () => http<RemindersStatus>("/api/reminders/status"),
  digestPreview: () => http<DigestPreview>("/api/reminders/digest/preview"),
  digestSend: () =>
    http<{ sent: boolean; to: string }>("/api/reminders/digest/send", {
      method: "POST",
    }),
  // The feed is authenticated by a signed, revocable per-user token rather
  // than the session cookie, because a subscribing calendar app sends no
  // cookies. The server mints it; the client never constructs this URL itself.
  calendarFeed: () => http<{ path: string }>("/api/reminders/calendar-feed"),
  rotateCalendarFeed: () =>
    http<{ path: string }>("/api/reminders/calendar-feed/rotate", {
      method: "POST",
    }),

  listResumeVersions: (id: number) =>
    http<{ versions: ResumeVersion[] }>(
      `/api/applications/${id}/resume-versions`,
    ),
  tweakResume: (id: number, instruction: string, provider?: string) =>
    http<{
      docx_filename: string;
      pdf_filename: string | null;
      version: number;
    }>(`/api/applications/${id}/tweak`, {
      method: "POST",
      body: JSON.stringify({ instruction, provider }),
    }),

  getCoverLetter: (id: number) =>
    http<{ text: string; has_text: boolean }>(
      `/api/applications/${id}/cover-letter`,
    ),
  saveCoverLetter: (id: number, text: string) =>
    http<{ ok: boolean; pdf_filename: string | null }>(
      `/api/applications/${id}/cover-letter`,
      { method: "PUT", body: JSON.stringify({ text }) },
    ),

  // ----- Onboarding / first-run setup -----
  onboardingStatus: () => http<OnboardingStatus>("/api/onboarding/status"),
  onboardingComplete: () =>
    http<OnboardingStatus>("/api/onboarding/complete", { method: "POST" }),
  onboardingReset: () =>
    http<OnboardingStatus>("/api/onboarding/reset", { method: "POST" }),
  setOnboardingUser: (body: {
    full_name: string;
    email: string;
    phone?: string;
    location_city?: string;
    linkedin?: string;
    github?: string;
    portfolio?: string;
  }) =>
    http<OnboardingStatus>("/api/onboarding/user", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  setOnboardingProvider: (body: {
    provider: string;
    api_key?: string;
    model?: string;
    base_url?: string;
    make_primary?: boolean;
  }) =>
    http<OnboardingStatus>("/api/onboarding/provider", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  setOnboardingSearch: (body: {
    keywords: string[];
    job_type?: import("./job-types").JobType;
    remote_ok?: boolean;
    onsite_cities?: string[];
    countries?: string[];
    max_jobs_per_day?: number;
    min_match_score?: number;
  }) =>
    http<OnboardingStatus>("/api/onboarding/search", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  importResumeText: (body: { text: string; provider?: string }) =>
    http<{ text: string; fields: unknown }>(
      "/api/onboarding/resume-import-text",
      { method: "POST", body: JSON.stringify(body) },
    ),
  importResumeFile: async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    // Multipart upload, so it bypasses http() and needs credentials of its own.
    const res = await fetch(`${API_BASE}/api/onboarding/resume-import`, {
      method: "POST",
      credentials: "include",
      body: form,
      cache: "no-store",
    });
    if (!res.ok) {
      let detail = "";
      try {
        detail = await res.text();
      } catch {}
      throw new Error(`${res.status} ${res.statusText}: ${detail}`);
    }
    return res.json() as Promise<{ text: string; fields: unknown }>;
  },

  // ----- The journey: profile strength, intake capture, preview, enrichment ---
  profileStrength: () => http<ProfileStrength>("/api/profile/strength"),
  providerSetup: () =>
    http<{ providers: ProviderSetup[] }>("/api/providers/setup"),

  saveIntakeNotes: (text: string) =>
    http<{ ok: boolean }>("/api/onboarding/intake/notes", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  /** Extract-and-park only: deliberately no LLM, so a resume is never a wall. */
  parkIntakeResume: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http<{ ok: boolean; chars: number }>(
      "/api/onboarding/intake/resume",
      { method: "POST", body: form },
    );
  },
  saveIntakeStory: (title: string, body: string) =>
    http<{ ok: boolean; slug: string }>("/api/onboarding/intake/story", {
      method: "POST",
      body: JSON.stringify({ title, body }),
    }),
  intakeThreads: () =>
    http<{ threads: IntakeThread[] }>("/api/onboarding/intake/threads"),
  intakeSearchTerms: () =>
    http<{ keywords: string[]; guessed: boolean }>(
      "/api/onboarding/intake/search-terms",
    ),

  /**
   * "This account holds sample values" is server state, not localStorage: the
   * warning has to survive a reload and follow the account to another browser.
   */
  markSampleUsed: () =>
    http<{ ok: boolean }>("/api/onboarding/sample-used", {
      method: "POST",
      body: JSON.stringify({ used: true }),
    }),
  clearSampleUsed: () =>
    http<{ ok: boolean }>("/api/onboarding/sample-used", { method: "DELETE" }),

  startJobPreview: () =>
    http<{ state: string }>("/api/onboarding/preview-jobs", { method: "POST" }),
  jobPreview: () => http<JobPreview>("/api/onboarding/preview-jobs"),

  enrichPlan: () => http<{ steps: EnrichStep[] }>("/api/onboarding/enrich/plan"),
  enrichStep: (step_id: string, force = false) =>
    http<EnrichStepResult>("/api/onboarding/enrich/step", {
      method: "POST",
      body: JSON.stringify({ step_id, force }),
    }),

  getConfig: () => http<{ text: string }>("/api/config"),
  // Masked only — the API never returns a usable credential.
  getSecrets: () => http<StoredSecrets>("/api/secrets"),
  putConfig: (text: string) =>
    http<{ ok: boolean }>("/api/config", {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),

  getConfigStructured: () =>
    http<{ data: ConfigSections }>("/api/config/structured"),
  putConfigStructured: (data: ConfigSections) =>
    http<{ ok: boolean }>("/api/config/structured", {
      method: "PUT",
      body: JSON.stringify({ data }),
    }),

  getSearchKeywords: () =>
    http<SearchTargets>("/api/search/keywords"),
  putSearchKeywords: (keywords: string[], job_type?: import("./job-types").JobType) =>
    http<{ ok: boolean }>("/api/search/keywords", {
      method: "PUT",
      body: JSON.stringify({ keywords, job_type }),
    }),

  getResume: () => http<{ text: string }>("/api/master-data/resume"),
  putResume: (text: string) =>
    http<{ ok: boolean }>("/api/master-data/resume", {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),

  getResumeStructured: () =>
    http<{ data: MasterResume }>("/api/master-data/resume/structured"),
  putResumeStructured: (data: MasterResume) =>
    http<{ ok: boolean }>("/api/master-data/resume/structured", {
      method: "PUT",
      body: JSON.stringify({ data }),
    }),

  getBio: () => http<{ text: string }>("/api/master-data/bio"),
  putBio: (text: string) =>
    http<{ ok: boolean }>("/api/master-data/bio", {
      method: "PUT",
      body: JSON.stringify({ text }),
    }),

  getStoryTaxonomy: () =>
    http<{ groups: TagGroup[] }>("/api/master-data/story-taxonomy"),

  listStories: () =>
    http<{ name: string; size: number }[]>("/api/master-data/stories"),
  getStory: (name: string) =>
    http<{ name: string; text: string }>(
      `/api/master-data/stories/${encodeURIComponent(name)}`,
    ),
  putStory: (name: string, text: string) =>
    http<{ ok: boolean }>(
      `/api/master-data/stories/${encodeURIComponent(name)}`,
      {
        method: "PUT",
        body: JSON.stringify({ text }),
      },
    ),

  getStoryStructured: (name: string) =>
    http<{ name: string; data: StoryDoc }>(
      `/api/master-data/stories/${encodeURIComponent(name)}/structured`,
    ),
  putStoryStructured: (name: string, data: Partial<StoryDoc>) =>
    http<{ ok: boolean }>(
      `/api/master-data/stories/${encodeURIComponent(name)}/structured`,
      {
        method: "PUT",
        body: JSON.stringify({ data }),
      },
    ),

  generateSingle: (body: {
    company: string;
    title: string;
    location: string;
    remote: boolean;
    description: string;
    url: string;
    additional_questions: string[];
    specific_instructions: string;
  }) =>
    http<{ run_id: number }>("/api/single-job/generate", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // ----- Coach / Prepwork (conversational assistant) -----
  createChatSession: (body: {
    title?: string;
    application_id?: number;
    mode?: ChatMode;
  }) =>
    http<ChatSession>("/api/chat/sessions", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listChatSessions: (mode?: ChatMode) =>
    http<ChatSession[]>(
      `/api/chat/sessions${mode ? `?mode=${mode}` : ""}`,
    ),
  getChatSession: (id: number) =>
    http<ChatSessionDetail>(`/api/chat/sessions/${id}`),
  // PATCH accepts title and/or application_id (null clears grounding).
  updateChatSession: (
    id: number,
    body: { title?: string; application_id?: number | null },
  ) =>
    http<ChatSession>(`/api/chat/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  renameChatSession: (id: number, title: string) =>
    http<ChatSession>(`/api/chat/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),
  deleteChatSession: (id: number) =>
    http<{ ok: boolean }>(`/api/chat/sessions/${id}`, { method: "DELETE" }),
  sendChatMessage: (id: number, content: string) =>
    http<PostMessageResult>(`/api/chat/sessions/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ content }),
    }),
  kickoffInterview: (id: number) =>
    http<ChatMessage>(`/api/chat/sessions/${id}/kickoff`, { method: "POST" }),
  draftEssay: (body: {
    prompt: string;
    word_limit?: number;
    application_id?: number;
    instructions?: string;
  }) =>
    http<{ content: string }>("/api/chat/essay", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // ----- Answer bank -----
  saveAnswer: (body: {
    content: string;
    title?: string;
    prompt?: string;
    tags?: string[];
    source_message_id?: number;
    application_id?: number;
  }) =>
    http<SavedAnswer>("/api/chat/answers", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listSavedAnswers: (applicationId?: number) =>
    http<SavedAnswer[]>(
      `/api/chat/answers${applicationId != null ? `?application_id=${applicationId}` : ""}`,
    ),
  deleteSavedAnswer: (id: number) =>
    http<{ ok: boolean }>(`/api/chat/answers/${id}`, { method: "DELETE" }),
  attachAnswer: (id: number, applicationId: number) =>
    http<{ ok: boolean; answers_file: string }>(
      `/api/chat/answers/${id}/attach`,
      { method: "POST", body: JSON.stringify({ application_id: applicationId }) },
    ),
};

export function fileUrl(folderRel: string, filename: string): string {
  if (!folderRel || !filename) return "";
  const parts = folderRel.split("/").filter(Boolean);
  // folder_rel is "YYYY-MM-DD/Company_Role", relative to the user's own output
  // root. /api/files resolves it against that root and refuses anything that
  // escapes — it replaced the old /files static mount, which served one shared
  // tree with no ownership check at all.
  return `${API_BASE}/api/files/${parts.map(encodeURIComponent).join("/")}/${encodeURIComponent(filename)}`;
}

/**
 * Download URL for a document with a friendly, ATS-ready filename
 * (e.g. Sanchit_Arora_resume_Cloudflare.pdf). Routes through the API so the
 * server can set Content-Disposition — the <a download> hint is ignored
 * cross-origin, so this is the only reliable way to name the saved file.
 */
export function downloadUrl(
  appId: number,
  doc: "resume" | "cover",
  fmt: "pdf" | "docx",
  version?: number,
): string {
  const qs = new URLSearchParams({ doc, fmt });
  if (version && version > 1) qs.set("version", String(version));
  return `${API_BASE}/api/applications/${appId}/download?${qs.toString()}`;
}

export function subscribeRun(
  runId: number,
  onEvent: (e: PipelineEvent) => void,
  onError?: (err: Event) => void,
): () => void {
  // withCredentials is what makes EventSource send the session cookie; without
  // it the SSE stream 401s while every other request on the page succeeds.
  const source = new EventSource(`${API_BASE}/api/runs/${runId}/stream`, {
    withCredentials: true,
  });
  source.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data) as PipelineEvent;
      onEvent(parsed);
      if (
        parsed.type === "done" ||
        parsed.type === "error" ||
        parsed.type === "cancelled"
      ) {
        source.close();
      }
    } catch (e) {
      console.error("bad SSE payload", e, evt.data);
    }
  };
  source.onerror = (err) => {
    if (onError) onError(err);
    source.close();
  };
  return () => source.close();
}
