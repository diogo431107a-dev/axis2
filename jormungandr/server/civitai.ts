// The one place Jörmungandr talks to CivitAI, which makes the cards' pictures. Copied from
// Valhalla (valhalla/server/pictures/civitai.ts, key.ts and checkpoint.ts), trimmed to what the
// studio needs.
//
// A picture is a "workflow" on CivitAI's orchestration API: submitted once, then looked at until
// it has finished, then its image is downloaded from the address it names. Submitting and looking
// are separate, so a picture the server stopped in the middle of is picked up again from the
// workflow's id.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_ART_BYTES, sniffImage } from "./store.ts";

const API = "https://orchestration.civitai.com/v2/consumer/workflows";
const MODELS_API = "https://civitai.com/api/v1";

/** One picture to make, as CivitAI's SDXL engine takes it. */
export interface PictureJob {
  model: string;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  steps: number;
  cfgScale: number;
  sampleMethod: string;
  clipSkip: number;
  seed: number;
}

export interface Workflow {
  id: string;
  status: string;
  steps?: { output?: { images?: { url?: string }[]; blobs?: { url?: string }[] } }[];
}

/** A picture that CivitAI refused, failed to make, or took too long over. */
export class CivitaiError extends Error {}

const FINISHED = new Set(["succeeded", "failed", "expired", "canceled"]);

// ---- The key ---------------------------------------------------------------------------------

const CREDENTIAL = "civitai-api-key";

/**
 * The CivitAI API key, or null when there is none (the studio then makes no pictures). On a
 * server it is /etc/axis2/jormungandr-civitai.key, root-only and put there by hand, which systemd
 * hands to the service as a credential (LoadCredential= in axis2-jormungandr.service). In
 * development it is CIVITAI_API_KEY in data/secret.env, which git ignores. It never reaches the
 * browser.
 */
export function loadCivitaiKey(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.CREDENTIALS_DIRECTORY) {
    const file = join(env.CREDENTIALS_DIRECTORY, CREDENTIAL);
    if (existsSync(file)) {
      const token = readFileSync(file, "utf8").trim();
      if (token) return token;
    }
  }
  return env.CIVITAI_API_KEY?.trim() || null;
}

// ---- Pictures --------------------------------------------------------------------------------

/** What CivitAI said when it refused a request: its messages, when it lists them, or the start of its answer. */
export function refusalOf(text: string): string {
  try {
    const answer = JSON.parse(text) as { errors?: { messages?: unknown } };
    const messages = answer.errors?.messages;
    if (Array.isArray(messages) && messages.length > 0) return messages.map(String).join(" ");
  } catch {
    // Not JSON: shown as it is.
  }
  return text.slice(0, 500);
}

/** The addresses of a finished workflow's images. */
export const imagesOf = (workflow: Workflow): string[] =>
  (workflow.steps ?? []).flatMap((step) =>
    (step.output?.images ?? step.output?.blobs ?? []).flatMap((image) => (image.url ? [image.url] : [])),
  );

/** A seed for a new picture: always ten digits, and fits an unsigned 32-bit number. */
export const SEED_MIN = 1_000_000_000;
export const SEED_MAX = 2 ** 32 - 1;
export const randomSeed = (): number => SEED_MIN + Math.floor(Math.random() * (SEED_MAX - SEED_MIN + 1));

export interface CivitaiOptions {
  token: string;
  fetch?: typeof fetch;
  /** How long to wait between looks at a workflow. */
  pollMs?: number;
  /** How long a picture may take, from when it is first looked at. */
  deadlineMs?: number;
  /** How long one request may take. */
  requestMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function createCivitai(options: CivitaiOptions) {
  const {
    token,
    fetch: get = globalThis.fetch,
    pollMs = 3_000,
    deadlineMs = 5 * 60_000,
    requestMs = 90_000,
    sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  } = options;

  async function call(url: string, init: RequestInit = {}): Promise<Workflow> {
    let res: Response;
    try {
      res = await get(url, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(requestMs),
      });
    } catch (err) {
      throw new CivitaiError(`CivitAI can't be reached: ${(err as Error).message}`);
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new CivitaiError("CivitAI refused the server's API key: check /etc/axis2/jormungandr-civitai.key.");
    }
    if (!res.ok) throw new CivitaiError(`CivitAI answered ${res.status}: ${refusalOf(text)}`);
    try {
      return JSON.parse(text) as Workflow;
    } catch {
      throw new CivitaiError("CivitAI sent back something that isn't JSON");
    }
  }

  const body = (job: PictureJob) =>
    JSON.stringify({
      steps: [
        {
          $type: "imageGen",
          input: { engine: "sdcpp", ecosystem: "sdxl", operation: "createImage", quantity: 1, ...job },
        },
      ],
    });

  /** Answers a public request to CivitAI's model pages, which need no key. */
  async function lookUp<T>(path: string): Promise<T> {
    let res: Response;
    try {
      res = await get(`${MODELS_API}${path}`, { signal: AbortSignal.timeout(20_000) });
    } catch (err) {
      throw new CivitaiError(`CivitAI can't be reached: ${(err as Error).message}`);
    }
    if (res.status === 404) throw new CivitaiError("CivitAI has no such model");
    if (!res.ok) throw new CivitaiError(`CivitAI answered ${res.status}`);
    try {
      return (await res.json()) as T;
    } catch {
      throw new CivitaiError("CivitAI sent back something that isn't JSON");
    }
  }

  return {
    /** Asks for a picture. CivitAI holds the answer up to a minute, so it is often already done. */
    submit(job: PictureJob): Promise<Workflow> {
      return call(`${API}?wait=60`, { method: "POST", body: body(job) });
    },

    /** What a picture would cost, in Buzz, asked without making it (null when CivitAI doesn't say). */
    async estimate(job: PictureJob): Promise<number | null> {
      const answer = (await call(`${API}?whatif=true`, { method: "POST", body: body(job) })) as Workflow & {
        transactions?: { list?: { type?: string; amount?: number }[] };
      };
      const debits = (answer.transactions?.list ?? []).filter(
        (entry) => entry.type === "debit" && typeof entry.amount === "number",
      );
      return debits.length > 0 ? debits.reduce((sum, entry) => sum + entry.amount!, 0) : null;
    },

    /** Looks at a workflow until it has finished, and returns its image's address. */
    async finish(first: Workflow | string): Promise<string> {
      let workflow = typeof first === "string" ? await call(`${API}/${first}`) : first;
      const deadline = Date.now() + deadlineMs;
      while (!FINISHED.has(workflow.status)) {
        if (Date.now() > deadline) throw new CivitaiError(`CivitAI took too long (still ${workflow.status})`);
        await sleep(pollMs);
        workflow = await call(`${API}/${workflow.id}`);
      }
      if (workflow.status !== "succeeded") {
        throw new CivitaiError(`CivitAI didn't make the picture: ${workflow.status}`);
      }
      const url = imagesOf(workflow)[0];
      if (!url) throw new CivitaiError("CivitAI finished but sent no picture");
      return url;
    },

    /** Downloads an image, refusing anything too large or that isn't a PNG, JPEG or WebP. */
    async download(url: string): Promise<Uint8Array> {
      let res: Response;
      try {
        res = await get(url, { signal: AbortSignal.timeout(requestMs) });
      } catch (err) {
        throw new CivitaiError(`The picture couldn't be downloaded: ${(err as Error).message}`);
      }
      if (!res.ok) throw new CivitaiError(`The picture couldn't be downloaded: ${res.status}`);
      if (Number(res.headers.get("content-length") ?? 0) > MAX_ART_BYTES) {
        throw new CivitaiError("The picture is larger than 20 MB");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MAX_ART_BYTES) throw new CivitaiError("The picture is larger than 20 MB");
      if (!sniffImage(bytes.subarray(0, 16)))
        throw new CivitaiError("CivitAI sent back something that isn't a picture");
      return bytes;
    },

    /** The SDXL checkpoint a pasted CivitAI link or AIR names: its AIR and name. */
    async checkpoint(pasted: string): Promise<{ air: string; name: string; baseModel: string }> {
      const ref = parseCheckpointLink(pasted);
      // A link without a version means the model's newest, which CivitAI lists first.
      const versionId =
        ref.versionId ??
        (await lookUp<{ modelVersions?: { id?: number }[] }>(`/models/${ref.modelId}`)).modelVersions?.[0]?.id;
      if (!versionId) throw new CivitaiError("CivitAI lists no version of that model");
      const version = await lookUp<{
        modelId?: number;
        name?: string;
        baseModel?: string;
        air?: string;
        model?: { name?: string; type?: string };
      }>(`/model-versions/${versionId}`);
      if (version.modelId !== undefined && version.modelId !== ref.modelId) {
        throw new CivitaiError("That version belongs to another model");
      }
      const type = version.model?.type ?? "";
      if (type !== "Checkpoint") throw new CivitaiError(`That is a ${type || "model"} on CivitAI, not a checkpoint`);
      const baseModel = version.baseModel ?? "";
      if (!SDXL_BASE_MODELS.includes(baseModel)) {
        throw new CivitaiError(
          `The studio makes pictures on SDXL checkpoints only: this one is ${baseModel || "unknown"}`,
        );
      }
      const air = version.air ?? `urn:air:sdxl:checkpoint:civitai:${ref.modelId}@${versionId}`;
      const name = [version.model?.name, version.name].filter(Boolean).join(" ") || air;
      return { air, name, baseModel };
    },
  };
}

export type Civitai = ReturnType<typeof createCivitai>;

// ---- Checkpoints -----------------------------------------------------------------------------

/** The base models CivitAI names for the SDXL family, the only one the studio makes pictures on. */
export const SDXL_BASE_MODELS: readonly string[] = [
  "SDXL 1.0",
  "SDXL 0.9",
  "SDXL Lightning",
  "SDXL Hyper",
  "SDXL Turbo",
  "SDXL Distilled",
  "Pony",
  "Illustrious",
  "NoobAI",
];

const AIR = /^urn:air:[a-z0-9]+:([a-z]+):civitai:(\d+)@(\d+)$/i;

/** The model and version a pasted link or AIR names: an AIR, or a model's page on any of CivitAI's sites. */
export function parseCheckpointLink(pasted: string): { modelId: number; versionId: number | null } {
  const text = pasted.trim();
  const air = AIR.exec(text);
  if (air) {
    if (air[1]!.toLowerCase() !== "checkpoint") throw new CivitaiError("That AIR is not a checkpoint's");
    return { modelId: Number(air[2]), versionId: Number(air[3]) };
  }
  const refuse = () => new CivitaiError("Paste the link to a checkpoint's page on CivitAI, or its AIR");
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw refuse();
  }
  const page = /^\/models\/(\d+)(?:\/|$)/.exec(url.pathname);
  if (!/(^|\.)civitai\.[a-z]+$/i.test(url.hostname) || !page) throw refuse();
  const version = url.searchParams.get("modelVersionId");
  return { modelId: Number(page[1]), versionId: version && /^\d+$/.test(version) ? Number(version) : null };
}
