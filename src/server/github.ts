import { HttpError } from "@/server/http";

/**
 * Minimal GitHub REST client for "open a pull request with these files".
 * The host is fixed (api.github.com), the token is used for this request only
 * and never stored, logged or echoed back in errors.
 */

const API = "https://api.github.com";

// owner/name; neither part may be "." or ".." (or only dots).
export const REPO_RE = /^(?!\.+\/)[A-Za-z0-9_.-]{1,100}\/(?!\.+$)[A-Za-z0-9_.-]{1,100}$/;
export const BRANCH_RE = /^(?!.*\.\.)(?!\/)(?!.*\/$)[A-Za-z0-9._/-]{1,100}$/;
export const PATH_RE = /^(?!.*\.\.)(?!\/)[A-Za-z0-9_./-]{1,200}$/;

export interface PrFile {
  path: string;
  content: string;
}

export interface PrRequest {
  token: string;
  repo: string;
  /** Base branch; the repository's default branch when omitted. */
  base?: string;
  branch: string;
  title: string;
  body: string;
  files: PrFile[];
  fetchImpl?: typeof fetch;
}

export interface PrResult {
  url: string;
  number: number;
  branch: string;
  base: string;
}

type GhResponse = { status: number; data: Record<string, unknown> };

export async function openPullRequest(req: PrRequest): Promise<PrResult> {
  const f = req.fetchImpl ?? fetch;
  const repo = req.repo;
  if (!REPO_RE.test(repo)) throw new HttpError(400, "Repository must look like owner/name.");
  for (const file of req.files) if (!PATH_RE.test(file.path)) throw new HttpError(400, `Invalid file path: ${file.path}`);

  const gh = async (method: string, path: string, body?: unknown): Promise<GhResponse> => {
    let res: Response;
    try {
      res = await f(`${API}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${req.token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Archly",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new HttpError(502, "Couldn't reach GitHub. Try again.");
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  };

  const fail = (r: GhResponse, what: string): never => {
    if (r.status === 401) throw new HttpError(400, "GitHub rejected the token. Check that it is valid and not expired.");
    if (r.status === 403 || r.status === 404)
      throw new HttpError(
        400,
        `GitHub refused to ${what}. Check the repository name and that the token has “Contents” and “Pull requests” write access.`,
      );
    const message = typeof r.data.message === "string" ? r.data.message.slice(0, 200) : `status ${r.status}`;
    throw new HttpError(502, `GitHub couldn't ${what}: ${message}`);
  };

  const encodedRepo = repo.split("/").map(encodeURIComponent).join("/");
  const refPath = (branch: string) => branch.split("/").map(encodeURIComponent).join("/");

  // 1. Base branch and its head commit.
  let base = req.base;
  if (!base) {
    const r = await gh("GET", `/repos/${encodedRepo}`);
    if (r.status !== 200) fail(r, "read the repository");
    base = String(r.data.default_branch ?? "main");
  }
  if (!BRANCH_RE.test(base)) throw new HttpError(400, "Invalid base branch name.");
  const head = await gh("GET", `/repos/${encodedRepo}/git/ref/heads/${refPath(base)}`);
  if (head.status !== 200) fail(head, `find the branch “${base}”`);
  const sha = (head.data.object as { sha?: string } | undefined)?.sha;
  if (!sha) throw new HttpError(502, "GitHub returned an unexpected response for the base branch.");

  // 2. A fresh branch (suffix on collision).
  let branch = req.branch;
  for (let i = 0; ; i++) {
    const candidate = i === 0 ? branch : `${req.branch}-${i + 1}`;
    const r = await gh("POST", `/repos/${encodedRepo}/git/refs`, { ref: `refs/heads/${candidate}`, sha });
    if (r.status === 201) {
      branch = candidate;
      break;
    }
    if (r.status !== 422 || i >= 4) fail(r, "create a branch");
  }

  // 3. Commit each file (updating it when it already exists on the branch).
  for (const file of req.files) {
    const path = file.path.split("/").map(encodeURIComponent).join("/");
    const existing = await gh("GET", `/repos/${encodedRepo}/contents/${path}?ref=${encodeURIComponent(branch)}`);
    const put = await gh("PUT", `/repos/${encodedRepo}/contents/${path}`, {
      message: `${req.title}: ${file.path}`,
      content: Buffer.from(file.content, "utf8").toString("base64"),
      branch,
      ...(existing.status === 200 && typeof existing.data.sha === "string" ? { sha: existing.data.sha } : {}),
    });
    if (put.status !== 200 && put.status !== 201) fail(put, `write ${file.path}`);
  }

  // 4. The pull request.
  const pr = await gh("POST", `/repos/${encodedRepo}/pulls`, { title: req.title, head: branch, base, body: req.body });
  if (pr.status !== 201) fail(pr, "open the pull request");
  return { url: String(pr.data.html_url), number: Number(pr.data.number), branch, base };
}

export interface IssueRequest {
  token: string;
  repo: string;
  issues: { title: string; body: string; labels: string[] }[];
  fetchImpl?: typeof fetch;
}

export interface IssueResult {
  created: { title: string; number: number; url: string }[];
  /** Issues that GitHub refused (the rest are still created). */
  failed: { title: string; error: string }[];
}

/** Creates issues one by one (labels that don't exist yet are created by GitHub). Same token rules as above. */
export async function createIssues(req: IssueRequest): Promise<IssueResult> {
  const f = req.fetchImpl ?? fetch;
  if (!REPO_RE.test(req.repo)) throw new HttpError(400, "Repository must look like owner/name.");
  const encodedRepo = req.repo.split("/").map(encodeURIComponent).join("/");
  const result: IssueResult = { created: [], failed: [] };
  for (const issue of req.issues) {
    let res: Response;
    try {
      res = await f(`${API}/repos/${encodedRepo}/issues`, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${req.token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "Archly",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: issue.title.slice(0, 250), body: issue.body.slice(0, 60_000), labels: issue.labels }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new HttpError(502, "Couldn't reach GitHub. Try again.");
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 201) {
      result.created.push({ title: issue.title, number: Number(data.number), url: String(data.html_url) });
      continue;
    }
    // Auth and access problems apply to every issue: stop at the first one.
    if (res.status === 401) throw new HttpError(400, "GitHub rejected the token. Check that it is valid and not expired.");
    if ((res.status === 403 || res.status === 404) && result.created.length === 0)
      throw new HttpError(400, "GitHub refused to create issues. Check the repository name and that the token has “Issues” write access.");
    result.failed.push({ title: issue.title, error: typeof data.message === "string" ? data.message.slice(0, 200) : `status ${res.status}` });
  }
  return result;
}
