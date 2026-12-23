import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { uploadFiles, whoAmI } from '@huggingface/hub';
import { InferenceClient } from '@huggingface/inference';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const HF_API_BASE = 'https://huggingface.co';
const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODEL = 'gemini-helium';

const REPO_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/;
const BRANCH_RE = /^[a-zA-Z0-9._/-]{1,80}$/;
const SAFE_REL_PATH_RE = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,120}$/;

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token || token.length < 4 || token.length > 512) return null;
  return token;
}

function isValidRepoId(repoId: string): boolean {
  if (!REPO_ID_RE.test(repoId)) return false;
  if (repoId.includes('..')) return false;
  return true;
}

function isValidBranch(branch: string): boolean {
  if (!BRANCH_RE.test(branch)) return false;
  if (branch.includes('..') || branch.startsWith('/') || branch.endsWith('/')) return false;
  return true;
}

function isValidFilePath(filePath: string): boolean {
  if (!SAFE_REL_PATH_RE.test(filePath)) return false;
  if (filePath.includes('..') || filePath.includes('//') || filePath.endsWith('/')) return false;
  return true;
}

function buildHfHeaders(token: string | null, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'ModelDeck-Workbench/1.0',
    ...(extra ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function encodeRepoPath(repoId: string): string {
  const [owner, repo] = repoId.split('/');
  return `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

async function fetchRepoRawText(
  repoId: string,
  filename: string,
  token: string | null,
  maxBytes = 120000
): Promise<string | null> {
  if (!isValidRepoId(repoId) || !isValidFilePath(filename)) return null;
  const url = `${HF_API_BASE}/${encodeRepoPath(repoId)}/resolve/main/${filename
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, {
      headers: buildHfHeaders(token, { Accept: 'text/plain, application/json, */*' }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractBaseModel(
  cardData: Record<string, unknown> | null,
  adapterConfig: Record<string, unknown> | null,
  configJson: Record<string, unknown> | null,
  tags: string[]
): string | null {
  if (adapterConfig && typeof adapterConfig.base_model_name_or_path === 'string') {
    return adapterConfig.base_model_name_or_path;
  }
  if (cardData) {
    const bm = cardData.base_model;
    if (typeof bm === 'string' && bm.trim()) return bm.trim();
    if (Array.isArray(bm) && typeof bm[0] === 'string' && bm[0].trim()) return bm[0].trim();
  }
  const baseTag = tags.find((t) => t.startsWith('base_model:') && !t.includes('adapter:') && !t.includes('finetune:') && !t.includes('quantized:'));
  if (baseTag) return baseTag.replace(/^base_model:/, '');
  const anyBaseTag = tags.find((t) => t.startsWith('base_model:finetune:') || t.startsWith('base_model:adapter:'));
  if (anyBaseTag) return anyBaseTag.replace(/^base_model:(finetune|adapter):/, '');
  if (configJson && typeof configJson._name_or_path === 'string' && configJson._name_or_path.includes('/')) {
    return configJson._name_or_path;
  }
  return null;
}

function detectFineTuningMethod(
  tags: string[],
  adapterConfig: Record<string, unknown> | null,
  name: string,
  hasTrainingArgs: boolean
): string {
  const lowerName = name.toLowerCase();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  if (adapterConfig) {
    const peftType = typeof adapterConfig.peft_type === 'string' ? adapterConfig.peft_type : 'PEFT';
    const r = typeof adapterConfig.r === 'number' ? ` (r=${adapterConfig.r})` : '';
    return `${peftType} Adapter${r}`;
  }
  if (tagSet.has('dpo') || lowerName.includes('dpo')) return 'Direct Preference Optimization (DPO)';
  if (tagSet.has('orpo') || lowerName.includes('orpo')) return 'Odds Ratio Preference Optimization (ORPO)';
  if (tagSet.has('grpo') || lowerName.includes('grpo')) return 'Group Relative Policy Optimization (GRPO)';
  if (tagSet.has('sft') || lowerName.includes('sft')) return 'Supervised Fine-Tuning (SFT)';
  if (tagSet.has('lora') || lowerName.includes('lora')) return 'LoRA Fine-Tune';
  if (tagSet.has('qlora') || lowerName.includes('qlora')) return 'QLoRA Fine-Tune';
  if (tagSet.has('peft')) return 'PEFT Adapter';
  if (tags.some((t) => t.startsWith('base_model:finetune:')) || hasTrainingArgs) return 'Full / Merged Fine-Tune';
  if (lowerName.includes('instruct') || lowerName.includes('chat') || lowerName.includes('ft') || lowerName.includes('finetun')) {
    return 'Instruction Fine-Tune';
  }
  return 'Pretrained / General Model';
}

function mapModelSummary(raw: Record<string, unknown>) {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const parts = id.split('/');
  const author = parts.length > 1 ? parts[0] : (typeof raw.author === 'string' ? raw.author : '');
  const name = parts.length > 1 ? parts.slice(1).join('/') : id;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [];
  const lower = id.toLowerCase();
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  const adapterHint =
    tagSet.has('lora') ||
    tagSet.has('qlora') ||
    tagSet.has('peft') ||
    tagSet.has('adapter') ||
    lower.includes('lora') ||
    lower.includes('adapter');
  const isFineTunedHint =
    adapterHint ||
    tagSet.has('sft') ||
    tagSet.has('dpo') ||
    tagSet.has('orpo') ||
    tagSet.has('grpo') ||
    tagSet.has('finetune') ||
    tags.some((t) => t.startsWith('base_model:')) ||
    lower.includes('ft') ||
    lower.includes('sft') ||
    lower.includes('dpo') ||
    lower.includes('instruct') ||
    lower.includes('merged') ||
    lower.includes('finetun');

  const safetensors = raw.safetensors as { total?: number } | undefined;

  return {
    id,
    author,
    name,
    private: Boolean(raw.private),
    gated: (raw.gated as boolean | string) ?? false,
    disabled: Boolean(raw.disabled),
    downloads: typeof raw.downloads === 'number' ? raw.downloads : 0,
    likes: typeof raw.likes === 'number' ? raw.likes : 0,
    pipeline_tag: typeof raw.pipeline_tag === 'string' ? raw.pipeline_tag : undefined,
    library_name: typeof raw.library_name === 'string' ? raw.library_name : undefined,
    tags,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    lastModified: typeof raw.lastModified === 'string' ? raw.lastModified : undefined,
    isFineTunedHint,
    adapterHint,
    parameterCount: typeof safetensors?.total === 'number' ? safetensors.total : null,
  };
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return 'Unexpected server error.';
}

function extractGeminiStatus(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const e = err as { status?: number; statusCode?: number; code?: number };
    if (typeof e.status === 'number') return e.status;
    if (typeof e.statusCode === 'number') return e.statusCode;
    if (typeof e.code === 'number') return e.code;
  }
  return null;
}

function extractJsonObject<T>(raw: string): T {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim()) as T;
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as T;
    }
    throw new Error('Could not parse structured JSON output from the AI model.');
  }
}

const app = express();
app.use(express.json({ limit: '4mb' }));

// Verify Hugging Face access token via official @huggingface/hub SDK
app.get('/api/hf/whoami', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Hugging Face access token.' });
    return;
  }

  try {
    const data = (await whoAmI({ accessToken: token })) as unknown as Record<string, unknown>;
    const auth = (data.auth as Record<string, unknown> | undefined) ?? {};
    const accessToken = (auth.accessToken as Record<string, unknown> | undefined) ?? {};
    const tokenRole = typeof accessToken.role === 'string' ? accessToken.role : undefined;
    const fineGrained = accessToken.fineGrained as { scoped?: Array<{ permissions?: string[] }> } | undefined;
    const hasFineGrainedWrite = Boolean(
      fineGrained?.scoped?.some((scope) =>
        Array.isArray(scope.permissions) && scope.permissions.some((p) => p.includes('write'))
      )
    );
    const canWrite =
      tokenRole === 'write' || tokenRole === 'fineGrained'
        ? tokenRole === 'write' || hasFineGrainedWrite
        : undefined;

    const normalizeHfAvatarUrl = (raw: unknown): string | undefined => {
      if (typeof raw !== 'string') return undefined;
      const trimmed = raw.trim();
      if (!trimmed) return undefined;
      if (trimmed.startsWith('/')) return `https://huggingface.co${trimmed}`;
      if (trimmed.startsWith('https://')) return trimmed;
      return undefined;
    };

    const orgs = Array.isArray(data.orgs)
      ? data.orgs.map((org: Record<string, unknown>) => ({
          name: typeof org.name === 'string' ? org.name : '',
          fullname: typeof org.fullname === 'string' ? org.fullname : undefined,
          avatarUrl: normalizeHfAvatarUrl(org.avatarUrl),
          roleInOrg: typeof org.roleInOrg === 'string' ? org.roleInOrg : undefined,
        }))
      : [];

    res.json({
      name: typeof data.name === 'string' ? data.name : '',
      fullname: typeof data.fullname === 'string' ? data.fullname : undefined,
      avatarUrl: normalizeHfAvatarUrl(data.avatarUrl),
      type: typeof data.type === 'string' ? data.type : undefined,
      isPro: Boolean(data.isPro),
      orgs,
      tokenRole,
      canWrite,
    });
  } catch (err) {
    const msg = formatErrorMessage(err);
    const isAuth =
      msg.includes('401') ||
      msg.includes('403') ||
      /invalid|unauthorized|forbidden|credentials/i.test(msg);
    res.status(isAuth ? 401 : 502).json({
      error: isAuth
        ? 'Invalid or expired Hugging Face token. Check your HF_TOKEN and try again.'
        : `Failed to reach Hugging Face: ${msg}`,
    });
  }
});

// List models by author (user or org) or public search
app.get('/api/hf/models', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  const author = typeof req.query.author === 'string' ? req.query.author.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const sort = typeof req.query.sort === 'string' ? req.query.sort.trim() : 'lastModified';
  const rawLimit = Number(req.query.limit ?? 60);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 100) : 60;

  const allowedSorts = new Set(['lastModified', 'downloads', 'likes', 'createdAt']);
  const safeSort = allowedSorts.has(sort) ? sort : 'lastModified';

  const params = new URLSearchParams({
    full: 'true',
    sort: safeSort,
    direction: '-1',
    limit: String(limit),
  });

  if (author) {
    if (!/^[a-zA-Z0-9._-]{1,96}$/.test(author)) {
      res.status(400).json({ error: 'Invalid author username format.' });
      return;
    }
    params.set('author', author);
  }
  if (search) {
    params.set('search', search.slice(0, 120));
  }

  try {
    const hfRes = await fetch(`${HF_API_BASE}/api/models?${params.toString()}`, {
      headers: buildHfHeaders(token),
    });

    if (!hfRes.ok) {
      const msg = hfRes.status === 401
        ? 'Unauthorized. Verify your Hugging Face token.'
        : `Hugging Face models API returned HTTP ${hfRes.status}.`;
      res.status(hfRes.status).json({ error: msg });
      return;
    }

    const list = (await hfRes.json()) as Record<string, unknown>[];
    const models = Array.isArray(list) ? list.map(mapModelSummary) : [];
    res.json({ models });
  } catch (err) {
    res.status(502).json({ error: `Failed to fetch models from Hugging Face: ${formatErrorMessage(err)}` });
  }
});

// Inspect full model repository details + key config/training files
app.get('/api/hf/models/:owner/:repo', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  const owner = String(req.params.owner ?? '').trim();
  const repo = String(req.params.repo ?? '').trim();
  const repoId = `${owner}/${repo}`;

  if (!isValidRepoId(repoId)) {
    res.status(400).json({ error: 'Invalid repository ID format. Expected owner/model-name.' });
    return;
  }

  try {
    const infoRes = await fetch(`${HF_API_BASE}/api/models/${encodeRepoPath(repoId)}`, {
      headers: buildHfHeaders(token),
    });

    if (infoRes.status === 404) {
      res.status(404).json({ error: `Repository "${repoId}" was not found or requires a valid token.` });
      return;
    }
    if (infoRes.status === 401 || infoRes.status === 403) {
      res.status(infoRes.status).json({ error: `Access denied to "${repoId}". Check your HF_TOKEN permissions.` });
      return;
    }
    if (!infoRes.ok) {
      res.status(infoRes.status).json({ error: `Hugging Face returned HTTP ${infoRes.status}.` });
      return;
    }

    const info = (await infoRes.json()) as Record<string, unknown>;
    const rawSiblings = Array.isArray(info.siblings) ? info.siblings : [];
    const siblings = rawSiblings
      .map((s: Record<string, unknown>) => ({
        rfilename: typeof s.rfilename === 'string' ? s.rfilename : '',
        size: typeof s.size === 'number' ? s.size : undefined,
      }))
      .filter((s) => Boolean(s.rfilename));

    const fileSet = new Set(siblings.map((s) => s.rfilename));
    const hasTrainerState = fileSet.has('trainer_state.json');
    const nestedTrainerState = siblings.find((s) => s.rfilename.endsWith('/trainer_state.json'))?.rfilename ?? null;
    const hasTrainingArgs = fileSet.has('training_args.bin') || hasTrainerState || Boolean(nestedTrainerState);

    const [readme, rawConfig, rawAdapter, rawTokenizer, rawGenConfig, rawTrainerState] = await Promise.all([
      fileSet.has('README.md') ? fetchRepoRawText(repoId, 'README.md', token, 100000) : Promise.resolve(null),
      fileSet.has('config.json') ? fetchRepoRawText(repoId, 'config.json', token, 40000) : Promise.resolve(null),
      fileSet.has('adapter_config.json') ? fetchRepoRawText(repoId, 'adapter_config.json', token, 20000) : Promise.resolve(null),
      fileSet.has('tokenizer_config.json') ? fetchRepoRawText(repoId, 'tokenizer_config.json', token, 80000) : Promise.resolve(null),
      fileSet.has('generation_config.json') ? fetchRepoRawText(repoId, 'generation_config.json', token, 10000) : Promise.resolve(null),
      hasTrainerState
        ? fetchRepoRawText(repoId, 'trainer_state.json', token, 200000)
        : nestedTrainerState
        ? fetchRepoRawText(repoId, nestedTrainerState, token, 200000)
        : Promise.resolve(null),
    ]);

    const configJson = safeJsonParse<Record<string, unknown>>(rawConfig);
    const adapterConfig = safeJsonParse<Record<string, unknown>>(rawAdapter);
    const tokenizerRaw = safeJsonParse<Record<string, unknown>>(rawTokenizer);
    const generationConfig = safeJsonParse<Record<string, unknown>>(rawGenConfig);
    const trainerStateRaw = safeJsonParse<Record<string, unknown>>(rawTrainerState);

    const tokenizerConfig = tokenizerRaw
      ? {
          model_max_length: typeof tokenizerRaw.model_max_length === 'number' ? tokenizerRaw.model_max_length : undefined,
          bos_token: tokenizerRaw.bos_token ?? undefined,
          eos_token: tokenizerRaw.eos_token ?? undefined,
          pad_token: tokenizerRaw.pad_token ?? undefined,
          has_chat_template: Boolean(tokenizerRaw.chat_template),
          chat_template_preview:
            typeof tokenizerRaw.chat_template === 'string'
              ? tokenizerRaw.chat_template.slice(0, 1200)
              : tokenizerRaw.chat_template
              ? JSON.stringify(tokenizerRaw.chat_template).slice(0, 1200)
              : null,
        }
      : null;

    let trainerState = null;
    if (trainerStateRaw && Array.isArray(trainerStateRaw.log_history)) {
      const logHistory = trainerStateRaw.log_history
        .filter((entry: unknown): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          step: typeof entry.step === 'number' ? entry.step : 0,
          epoch: typeof entry.epoch === 'number' ? entry.epoch : undefined,
          loss: typeof entry.loss === 'number' ? entry.loss : undefined,
          eval_loss: typeof entry.eval_loss === 'number' ? entry.eval_loss : undefined,
          learning_rate: typeof entry.learning_rate === 'number' ? entry.learning_rate : undefined,
          grad_norm: typeof entry.grad_norm === 'number' ? entry.grad_norm : undefined,
        }))
        .slice(-200);

      trainerState = {
        global_step: typeof trainerStateRaw.global_step === 'number' ? trainerStateRaw.global_step : undefined,
        epoch: typeof trainerStateRaw.epoch === 'number' ? trainerStateRaw.epoch : undefined,
        best_metric: typeof trainerStateRaw.best_metric === 'number' ? trainerStateRaw.best_metric : null,
        best_model_checkpoint:
          typeof trainerStateRaw.best_model_checkpoint === 'string' ? trainerStateRaw.best_model_checkpoint : null,
        log_history: logHistory,
      };
    }

    const tags = Array.isArray(info.tags) ? info.tags.filter((t): t is string => typeof t === 'string') : [];
    const cardData = info.cardData && typeof info.cardData === 'object' ? (info.cardData as Record<string, unknown>) : null;
    const baseModelDetected = extractBaseModel(cardData, adapterConfig, configJson, tags);
    const fineTuningMethod = detectFineTuningMethod(tags, adapterConfig, repo, hasTrainingArgs);

    res.json({
      id: typeof info.id === 'string' ? info.id : repoId,
      author: owner,
      name: repo,
      sha: typeof info.sha === 'string' ? info.sha : undefined,
      private: Boolean(info.private),
      gated: (info.gated as boolean | string) ?? false,
      downloads: typeof info.downloads === 'number' ? info.downloads : 0,
      likes: typeof info.likes === 'number' ? info.likes : 0,
      pipeline_tag: typeof info.pipeline_tag === 'string' ? info.pipeline_tag : undefined,
      library_name: typeof info.library_name === 'string' ? info.library_name : undefined,
      tags,
      createdAt: typeof info.createdAt === 'string' ? info.createdAt : undefined,
      lastModified: typeof info.lastModified === 'string' ? info.lastModified : undefined,
      cardData,
      transformersInfo:
        info.transformersInfo && typeof info.transformersInfo === 'object'
          ? (info.transformersInfo as Record<string, unknown>)
          : null,
      safetensors:
        info.safetensors && typeof info.safetensors === 'object'
          ? (info.safetensors as { total?: number; parameters?: Record<string, number> })
          : null,
      siblings,
      readme,
      configJson,
      adapterConfig,
      tokenizerConfig,
      generationConfig,
      trainerState,
      baseModelDetected,
      fineTuningMethod,
    });
  } catch (err) {
    res.status(502).json({ error: `Failed to inspect repository: ${formatErrorMessage(err)}` });
  }
});

// Push generated files directly to Hugging Face Hub via @huggingface/hub uploadFiles
app.post('/api/hf/push', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Connect your Hugging Face account with a write-enabled HF_TOKEN to push files.' });
    return;
  }

  const { repoId, branch = 'main', commitMessage, files } = req.body ?? {};
  if (typeof repoId !== 'string' || !isValidRepoId(repoId.trim())) {
    res.status(400).json({ error: 'Invalid repository ID.' });
    return;
  }
  const cleanRepoId = repoId.trim();
  const cleanBranch = typeof branch === 'string' ? branch.trim() || 'main' : 'main';
  if (!isValidBranch(cleanBranch)) {
    res.status(400).json({ error: 'Invalid branch name.' });
    return;
  }
  if (!Array.isArray(files) || files.length === 0 || files.length > 10) {
    res.status(400).json({ error: 'Provide between 1 and 10 files to commit.' });
    return;
  }

  const summary =
    typeof commitMessage === 'string' && commitMessage.trim()
      ? commitMessage.trim().slice(0, 200)
      : 'Update model card and system prompt via ModelDeck';

  const validatedFiles: Array<{ path: string; content: Blob }> = [];
  for (const item of files) {
    if (!item || typeof item.path !== 'string' || typeof item.content !== 'string') {
      res.status(400).json({ error: 'Each file must include a valid path and string content.' });
      return;
    }
    const cleanPath = item.path.trim();
    if (!isValidFilePath(cleanPath)) {
      res.status(400).json({ error: `Invalid file path: "${cleanPath}".` });
      return;
    }
    validatedFiles.push({
      path: cleanPath,
      content: new Blob([item.content], { type: cleanPath.endsWith('.json') ? 'application/json' : 'text/markdown' }),
    });
  }

  try {
    const commitResult = await uploadFiles({
      repo: { type: 'model', name: cleanRepoId },
      accessToken: token,
      branch: cleanBranch,
      commitTitle: summary,
      files: validatedFiles,
    });

    res.json({
      success: true,
      commitOid: commitResult?.commit.oid,
      commitUrl: commitResult?.commit.url ?? `${HF_API_BASE}/${cleanRepoId}/tree/${cleanBranch}`,
      repoUrl: `${HF_API_BASE}/${cleanRepoId}`,
      pushedFiles: validatedFiles.map((f) => f.path),
    });
  } catch (err) {
    const rawMsg = formatErrorMessage(err);
    const statusMatch = err as { statusCode?: number; status?: number };
    const status = statusMatch.statusCode ?? statusMatch.status ?? 502;
    let errorMsg = rawMsg || `Hugging Face commit failed (HTTP ${status}).`;
    if (status === 403 || /forbidden|403|permission/i.test(rawMsg)) {
      errorMsg = 'Permission denied. Ensure your HF_TOKEN has write access to this repository.';
    } else if (status === 404 || /not found|404/i.test(rawMsg)) {
      errorMsg = `Repository "${cleanRepoId}" or branch "${cleanBranch}" was not found.`;
    }
    res.status(status >= 400 && status < 600 ? status : 502).json({ error: errorMsg });
  }
});

// Real-time SSE streaming benchmark against Hugging Face Inference Router
app.post('/api/hf/benchmark', async (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Connect your Hugging Face HF_TOKEN to run live inference benchmarks.' });
    return;
  }

  const { modelId, prompt, systemPrompt, maxTokens = 512, temperature = 0.7 } = req.body ?? {};
  if (typeof modelId !== 'string' || !isValidRepoId(modelId.trim())) {
    res.status(400).json({ error: 'Invalid model ID for benchmarking.' });
    return;
  }
  if (typeof prompt !== 'string' || !prompt.trim()) {
    res.status(400).json({ error: 'Enter a benchmark prompt before running.' });
    return;
  }

  const cleanModel = modelId.trim();
  const safeMaxTokens = Math.min(Math.max(Number(maxTokens) || 512, 32), 2048);
  const safeTemp = Math.min(Math.max(Number(temperature) || 0.7, 0), 2);

  const messages: Array<{ role: string; content: string }> = [];
  if (typeof systemPrompt === 'string' && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim().slice(0, 12000) });
  }
  messages.push({ role: 'user', content: prompt.trim().slice(0, 8000) });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  const controller = new AbortController();
  let timedOut = false;
  let clientClosed = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 90000);
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': ping\n\n');
    }
  }, 15000);
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      controller.abort();
    }
  });

  const startedAt = performance.now();
  let firstTokenAt: number | null = null;
  let fullText = '';
  let chunkTokens = 0;
  let reportedPromptTokens: number | null = null;
  let reportedCompletionTokens: number | null = null;

  try {
    const hfClient = new InferenceClient(token);
    const emitDelta = (delta: string) => {
      if (firstTokenAt === null) {
        firstTokenAt = performance.now();
      }
      fullText += delta;
      chunkTokens += 1;
      const elapsedMs = Math.max(performance.now() - startedAt, 1);
      const ttftMs = Math.round(firstTokenAt - startedAt);
      const genMs = Math.max(performance.now() - firstTokenAt, 1);
      const estimatedTps = Number(((chunkTokens / genMs) * 1000).toFixed(1));

      sendEvent('delta', {
        text: delta,
        ttftMs,
        elapsedMs: Math.round(elapsedMs),
        chunkTokens,
        tokensPerSec: chunkTokens > 2 ? estimatedTps : null,
      });
    };

    try {
      const stream = hfClient.chatCompletionStream(
        {
          model: cleanModel,
          messages,
          max_tokens: safeMaxTokens,
          temperature: safeTemp,
        },
        { signal: controller.signal }
      );

      for await (const chunk of stream) {
        const usage = (chunk as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
        if (usage) {
          if (typeof usage.prompt_tokens === 'number') reportedPromptTokens = usage.prompt_tokens;
          if (typeof usage.completion_tokens === 'number') reportedCompletionTokens = usage.completion_tokens;
        }

        const delta = chunk.choices?.[0]?.delta?.content ?? '';
        if (delta) emitDelta(delta);
      }
    } catch (chatErr) {
      const chatMsg = formatErrorMessage(chatErr);
      const isNotChat =
        /not a chat model|not a conversational|conversational|chat completion/i.test(chatMsg);
      if (clientClosed || timedOut || fullText.length > 0 || !isNotChat) {
        throw chatErr;
      }

      // Automatic fallback to raw text-generation streaming for base / non-chat checkpoints
      const formattedPrompt =
        typeof systemPrompt === 'string' && systemPrompt.trim()
          ? `${systemPrompt.trim().slice(0, 12000)}\n\nUser: ${prompt.trim().slice(0, 8000)}\nAssistant:`
          : prompt.trim().slice(0, 8000);

      const tgStream = hfClient.textGenerationStream(
        {
          model: cleanModel,
          inputs: formattedPrompt,
          parameters: {
            max_new_tokens: safeMaxTokens,
            temperature: safeTemp > 0 ? safeTemp : undefined,
            do_sample: safeTemp > 0,
            return_full_text: false,
          },
        },
        { signal: controller.signal }
      );

      for await (const chunk of tgStream) {
        if (chunk.token?.special) continue;
        const delta = chunk.token?.text ?? '';
        if (delta) emitDelta(delta);
        if (chunk.details?.generated_tokens) {
          reportedCompletionTokens = chunk.details.generated_tokens;
        }
      }
    }

    const finishedAt = performance.now();
    const totalLatencyMs = Math.round(finishedAt - startedAt);
    const ttftMs = firstTokenAt !== null ? Math.round(firstTokenAt - startedAt) : totalLatencyMs;
    const generationWindowMs = firstTokenAt !== null ? Math.max(finishedAt - firstTokenAt, 1) : totalLatencyMs;
    const wordEstimate = fullText.trim() ? Math.max(1, Math.round(fullText.trim().split(/\s+/).length * 1.33)) : 0;
    const completionTokens = reportedCompletionTokens ?? Math.max(chunkTokens, wordEstimate);
    const tokenCountSource = reportedCompletionTokens !== null ? 'reported' : 'estimated';
    const tokensPerSec =
      completionTokens > 0 && generationWindowMs > 0
        ? Number(((completionTokens / generationWindowMs) * 1000).toFixed(1))
        : 0;

    sendEvent('done', {
      ttftMs,
      totalLatencyMs,
      tokensPerSec,
      promptTokens: reportedPromptTokens,
      completionTokens,
      tokenCountSource,
      output: fullText,
    });
    res.end();
  } catch (err) {
    if (clientClosed && !timedOut) {
      if (!res.writableEnded) res.end();
      return;
    }
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const rawMsg = formatErrorMessage(err);
    let friendly = rawMsg;
    let status = isAbort ? 408 : 502;
    if (timedOut || isAbort) {
      friendly = `Benchmark request to "${cleanModel}" timed out after 90 seconds.`;
    } else if (/not a chat model|not a conversational|not supported for task/i.test(rawMsg)) {
      status = 400;
      friendly = `"${cleanModel}" does not support chat or text-generation inference on Hugging Face (it may be an audio/multimodal or base-only checkpoint). Try a hosted chat/instruct model instead.`;
    } else if (/not supported|not found|404|400|no inference provider/i.test(rawMsg)) {
      status = 404;
      friendly = `"${cleanModel}" is not currently served by a Hugging Face serverless Inference Provider. Select a hosted chat/instruct model or deploy this model to an Inference Endpoint. (${rawMsg})`;
    } else if (/401|403|unauthorized|forbidden|permission/i.test(rawMsg)) {
      status = 403;
      friendly = `Authentication or Inference Provider permission denied for "${cleanModel}". Ensure your HF_TOKEN includes Inference permissions. (${rawMsg})`;
    } else if (/503|loading/i.test(rawMsg)) {
      status = 503;
      friendly = `Model "${cleanModel}" is currently loading on the provider. Retry in a few moments.`;
    } else if (/402|credit|quota/i.test(rawMsg)) {
      status = 402;
      friendly = `Inference Provider quota reached on your Hugging Face account. (${rawMsg})`;
    }

    sendEvent('error', { status, message: friendly });
    res.end();
  } finally {
    clearTimeout(timeout);
    clearInterval(heartbeat);
  }
});

// AI Model Analysis + System Prompt + Hugging Face Model Card generator
app.post('/api/ai/analyze', async (req: Request, res: Response) => {
  const { model, userNotes = '', targetAudience = '', domainFocus = '' } = req.body ?? {};
  if (!model || typeof model.id !== 'string') {
    res.status(400).json({ error: 'Selected model metadata is required.' });
    return;
  }

  let ai: GoogleGenAI;
  try {
    ai = createGeminiClient();
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
    return;
  }

  const contextPayload = {
    id: model.id,
    author: model.author,
    name: model.name,
    private: model.private,
    gated: model.gated,
    pipeline_tag: model.pipeline_tag,
    library_name: model.library_name,
    tags: Array.isArray(model.tags) ? model.tags.slice(0, 40) : [],
    baseModelDetected: model.baseModelDetected,
    fineTuningMethod: model.fineTuningMethod,
    safetensors: model.safetensors,
    configJson: model.configJson
      ? {
          architectures: model.configJson.architectures,
          model_type: model.configJson.model_type,
          hidden_size: model.configJson.hidden_size,
          intermediate_size: model.configJson.intermediate_size,
          num_hidden_layers: model.configJson.num_hidden_layers,
          num_attention_heads: model.configJson.num_attention_heads,
          num_key_value_heads: model.configJson.num_key_value_heads,
          vocab_size: model.configJson.vocab_size,
          max_position_embeddings: model.configJson.max_position_embeddings,
          torch_dtype: model.configJson.torch_dtype,
          quantization_config: model.configJson.quantization_config,
        }
      : null,
    adapterConfig: model.adapterConfig ?? null,
    tokenizerConfig: model.tokenizerConfig ?? null,
    generationConfig: model.generationConfig ?? null,
    trainerStateSummary: model.trainerState
      ? {
          global_step: model.trainerState.global_step,
          epoch: model.trainerState.epoch,
          best_metric: model.trainerState.best_metric,
          firstLog: model.trainerState.log_history?.[0] ?? null,
          lastLogs: model.trainerState.log_history?.slice(-5) ?? [],
        }
      : null,
    cardData: model.cardData ?? null,
    files: Array.isArray(model.siblings) ? model.siblings.slice(0, 40).map((s: { rfilename: string }) => s.rfilename) : [],
    existingReadmeExcerpt: typeof model.readme === 'string' ? model.readme.slice(0, 5000) : null,
    userProvidedNotes: typeof userNotes === 'string' ? userNotes.slice(0, 2500) : '',
    targetAudience: typeof targetAudience === 'string' ? targetAudience.slice(0, 400) : '',
    domainFocus: typeof domainFocus === 'string' ? domainFocus.slice(0, 400) : '',
  };

  const systemInstruction = `You are a senior ML Engineer and Hugging Face documentation specialist.
You inspect real repository metadata from Hugging Face fine-tuned models and produce publication-grade documentation.

Strict truthfulness rule:
- ONLY state facts supported by the provided repository metadata, config.json, adapter_config.json, tokenizer_config.json, trainer_state.json, existing README.md, or userProvidedNotes.
- Never fabricate benchmark accuracy scores, dataset sizes, GPU hours, or CO2 emissions. Where real values are not present in the repository, insert clear bracketed placeholders like "[More Information Needed]" or "[Insert dataset name]" per official Hugging Face Model Card convention.

Model Card (README.md) requirements:
- Must begin with VALID Hugging Face YAML frontmatter delimited by --- and ---.
- Include accurate YAML keys when supported: license (use existing or "apache-2.0" / "other" with comment note), language, base_model, pipeline_tag, library_name, tags (include relevant task/architecture/finetune tags like "lora", "peft", "sft", "transformers" only when genuinely applicable). If existing cardData has datasets or metrics or model-index, preserve them accurately.
- Follow the official Hugging Face Model Card structure thoroughly:
  1. Title & concise overview
  2. Model Details (Developed by, Model type, Fine-tuning method, Base model, Language(s), License, Repository files summary)
  3. Uses (Direct Use, Downstream Use, Out-of-Scope Use)
  4. Bias, Risks, and Limitations + Recommendations
  5. How to Get Started with the Model (accurate runnable Python snippet using transformers, and peft/PeftModel if adapter_config.json is present!)
  6. Training Details (real hyperparameters from adapter_config.json and real training/eval loss progression from trainer_state.json if available!)
  7. Evaluation (include real metrics from trainer_state/cardData if present, plus recommended eval suite template)
  8. Environmental Impact (placeholder template per HF standard)
  9. Technical Specifications (architecture table from config.json / safetensors if available)
  10. Recommended System Prompt reference & inference parameters
  11. Citation (BibTeX)

System Prompt (system_prompt.md) requirements:
- Production-ready, deeply structured system prompt tailored specifically to the model's domain, architecture, and constraints.
- Includes: Role & Identity, Core Capabilities, Reasoning & Response Style, Grounding & Honesty rules (handling uncertainty without hallucination), Formatting Standards, Guardrails & Refusal Boundaries, and concise runtime usage guidance matching the model's tokenizer/chat template.

Evaluation Prompts requirements:
- Provide 5 targeted, realistic test prompts (covering core capability, structured formatting, edge-case reasoning, conciseness/instruction following, and safety/boundary refusal) so the user can benchmark this model live immediately.`;

  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Crisp 2-3 sentence executive summary of the model.' },
      architectureSummary: { type: 'string', description: 'Concise analysis of architecture, dtype, context window, and tokenizer.' },
      fineTuningMethod: { type: 'string', description: 'Detected fine-tuning approach (e.g., LoRA Adapter r=16, Full Fine-Tune, DPO).' },
      detectedBaseModel: { type: 'string', description: 'Detected base model repo ID or "Not specified".' },
      estimatedParameters: { type: 'string', description: 'Parameter count from safetensors/config or "Unknown".' },
      intendedUseCases: { type: 'array', items: { type: 'string' } },
      strengths: { type: 'array', items: { type: 'string' } },
      risksAndLimitations: { type: 'array', items: { type: 'string' } },
      recommendedConfig: {
        type: 'object',
        properties: {
          temperature: { type: 'number' },
          top_p: { type: 'number' },
          max_new_tokens: { type: 'integer' },
          repetition_penalty: { type: 'number' },
          stop_tokens: { type: 'array', items: { type: 'string' } },
        },
        required: ['temperature', 'top_p', 'max_new_tokens', 'repetition_penalty', 'stop_tokens'],
      },
      systemPrompt: { type: 'string', description: 'Full production-ready Markdown system prompt file (system_prompt.md).' },
      modelCard: { type: 'string', description: 'Complete Hugging Face README.md starting with --- YAML frontmatter ---.' },
      evaluationPrompts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: { type: 'string' },
            prompt: { type: 'string' },
            expectedBehavior: { type: 'string' },
          },
          required: ['title', 'category', 'prompt', 'expectedBehavior'],
        },
      },
    },
    required: [
      'summary',
      'architectureSummary',
      'fineTuningMethod',
      'detectedBaseModel',
      'estimatedParameters',
      'intendedUseCases',
      'strengths',
      'risksAndLimitations',
      'recommendedConfig',
      'systemPrompt',
      'modelCard',
      'evaluationPrompts',
    ],
  };

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  if (!res.writableEnded) {
    res.write(': connected\n\n');
  }

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      res.write(': keepalive\n\n');
    }
  }, 2000);

  const attemptModels: Array<{ model: string; thinking: 'minimal' | 'low' }> = [
    { model: GEMINI_FAST_MODEL, thinking: 'minimal' },
    { model: GEMINI_FALLBACK_MODEL, thinking: 'minimal' },
  ];

  const userPrompt = `Analyze this Hugging Face model repository and generate the complete analysis, system_prompt.md, Hugging Face README.md model card, and 5 evaluation prompts:\n\n${JSON.stringify(contextPayload, null, 2)}`;

  try {
    let lastError: string | null = null;
    let parsedResult: Record<string, unknown> | null = null;

    for (let i = 0; i < attemptModels.length; i++) {
      const attempt = attemptModels[i];
      if (i > 0) {
        sendEvent('progress', { bytes: 0 });
        await new Promise((r) => setTimeout(r, 400));
      }

      try {
        const stream = await ai.interactions.create({
          model: attempt.model,
          system_instruction: systemInstruction,
          input: userPrompt,
          generation_config: { thinking_level: attempt.thinking },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
          stream: true,
          store: false,
        });

        let fullText = '';
        let lastProgressAt = 0;
        let streamErrMsg: string | null = null;

        for await (const ev of stream) {
          if (ev.event_type === 'error') {
            const errObj = (ev as unknown as { error?: { message?: string } }).error;
            streamErrMsg = errObj?.message || 'Upstream AI stream interrupted.';
            break;
          }
          if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
            fullText += ev.delta.text;
            const now = Date.now();
            if (now - lastProgressAt > 180) {
              lastProgressAt = now;
              sendEvent('progress', { bytes: fullText.length });
            }
          }
        }

        if (streamErrMsg) {
          lastError = streamErrMsg;
          continue;
        }

        if (!fullText.trim()) {
          lastError = 'The AI analyzer returned an empty response.';
          continue;
        }

        parsedResult = extractJsonObject<Record<string, unknown>>(fullText);
        break;
      } catch (err) {
        lastError = formatErrorMessage(err);
      }
    }

    if (parsedResult) {
      sendEvent('done', parsedResult);
    } else {
      sendEvent('error', {
        message: `Model analysis failed: ${lastError || 'Please try again in a moment.'}`,
      });
    }
    res.end();
  } finally {
    clearInterval(heartbeat);
  }
});

// Multi-turn AI assistant grounded in the selected model & generated files (streams real work steps via SSE)
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  const { model, systemPrompt = '', modelCard = '', history = [], message = '' } = req.body ?? {};
  if (typeof message !== 'string' || !message.trim()) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  let ai: GoogleGenAI;
  try {
    ai = createGeminiClient();
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) clientClosed = true;
  });

  const activityLog: Array<{ id: string; label: string; detail?: string; status: 'running' | 'done' }> = [];

  const sendEvent = (event: string, data: unknown) => {
    if (!res.writableEnded && !clientClosed) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
  };

  const emitActivity = (step: { id: string; label: string; detail?: string; status: 'running' | 'done' }) => {
    const idx = activityLog.findIndex((s) => s.id === step.id);
    if (idx === -1) activityLog.push(step);
    else activityLog[idx] = step;
    sendEvent('activity', step);
  };

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !clientClosed) {
      res.write(': keepalive\n\n');
    }
  }, 5000);

  // Step 1: Real model metadata inspection
  const contextParts: string[] = [];
  if (model?.fineTuningMethod) contextParts.push(String(model.fineTuningMethod));
  if (model?.adapterConfig) contextParts.push('adapter_config.json');
  if (model?.tokenizerConfig?.has_chat_template) contextParts.push('chat template');
  if (model?.trainerState) contextParts.push('trainer_state.json');

  const modelIdLabel = model?.id ? String(model.id) : 'active workspace';
  emitActivity({
    id: 'context',
    label: `Reading metadata for ${modelIdLabel}`,
    detail: contextParts.length > 0 ? contextParts.join(' · ') : 'Repository summary',
    status: 'running',
  });

  const modelContext = model
    ? {
        id: model.id,
        pipeline_tag: model.pipeline_tag,
        library_name: model.library_name,
        baseModelDetected: model.baseModelDetected,
        fineTuningMethod: model.fineTuningMethod,
        tags: Array.isArray(model.tags) ? model.tags.slice(0, 25) : [],
        adapterConfig: model.adapterConfig ?? null,
        hasChatTemplate: model.tokenizerConfig?.has_chat_template ?? false,
        hasTrainerState: Boolean(model.trainerState),
      }
    : null;

  emitActivity({
    id: 'context',
    label: `Read metadata for ${modelIdLabel}`,
    detail: contextParts.length > 0 ? contextParts.join(' · ') : 'Repository summary loaded',
    status: 'done',
  });

  // Step 2: Real live drafts & conversation context
  const spStr = String(systemPrompt ?? '').slice(0, 8000);
  const mcStr = String(modelCard ?? '').slice(0, 10000);
  const historyList = Array.isArray(history)
    ? history
        .slice(-8)
        .filter((h: unknown): h is { role: string; content: string } => Boolean(h && typeof h === 'object'))
    : [];
  const recentHistory = historyList
    .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.content ?? '').slice(0, 2000)}`)
    .join('\n\n');

  const draftNotes = [
    spStr.trim() ? `system_prompt.md (${(spStr.length / 1024).toFixed(1)} KB)` : 'system_prompt.md (empty)',
    mcStr.trim() ? `README.md (${(mcStr.length / 1024).toFixed(1)} KB)` : 'README.md (empty)',
  ];
  if (historyList.length > 0) {
    draftNotes.push(`${historyList.length} prior msg${historyList.length === 1 ? '' : 's'}`);
  }

  emitActivity({
    id: 'drafts',
    label: 'Reviewed live editor drafts',
    detail: draftNotes.join(' · '),
    status: 'done',
  });

  const systemInstruction = `You are an interactive AI Assistant embedded inside ModelDeck, a Hugging Face fine-tuned model workbench.
Help the user refine their system prompt (system_prompt.md), improve their Hugging Face model card (README.md), configure deployment snippets (transformers, vLLM, TGI, Ollama), interpret training loss curves, or sharpen safety guardrails.

When the user asks you to edit, rewrite, expand, or add a section to either the system prompt or the model card, return the COMPLETE updated file content inside the "patch" object (with target "systemPrompt" or "modelCard", a short summary of the change, and the full replacement content). When the user is only asking a question or seeking advice without requesting a document edit, set "patch" to null.`;

  const schema = {
    type: 'object',
    properties: {
      reply: { type: 'string', description: 'Helpful, concise, technical response to the user.' },
      hasPatch: { type: 'boolean', description: 'True only when returning an updated full document patch.' },
      patchTarget: { type: 'string', description: 'Either "systemPrompt", "modelCard", or "none".' },
      patchSummary: { type: 'string', description: 'One-line description of the update if hasPatch is true.' },
      patchContent: { type: 'string', description: 'Complete updated file content when hasPatch is true.' },
    },
    required: ['reply', 'hasPatch', 'patchTarget', 'patchSummary', 'patchContent'],
  };

  const promptInput = `Selected Model Context:
${JSON.stringify(modelContext, null, 2)}

Current system_prompt.md:
${spStr || '(Not generated yet)'}

Current README.md (Model Card):
${mcStr || '(Not generated yet)'}

${recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : ''}User Request:
${message.trim().slice(0, 3000)}`;

  // Step 3: Live streaming generation
  emitActivity({
    id: 'generate',
    label: 'Drafting response',
    detail: 'Connecting to assistant model...',
    status: 'running',
  });

  try {
    const stream = await ai.interactions.create({
      model: GEMINI_FAST_MODEL,
      system_instruction: systemInstruction,
      input: promptInput,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      stream: true,
      store: false,
    });

    let fullText = '';
    let lastEmitAt = 0;
    let detectedTarget: 'systemPrompt' | 'modelCard' | null = null;
    let streamErrMsg: string | null = null;

    for await (const ev of stream) {
      if (clientClosed) break;
      if (ev.event_type === 'error') {
        const errObj = (ev as unknown as { error?: { message?: string } }).error;
        streamErrMsg = errObj?.message || 'Upstream AI stream interrupted.';
        break;
      }
      if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
        fullText += ev.delta.text;
        const now = Date.now();
        if (now - lastEmitAt > 180) {
          lastEmitAt = now;
          if (!detectedTarget) {
            const match = fullText.match(/"patchTarget"\s*:\s*"(systemPrompt|modelCard)"/);
            if (match?.[1] === 'systemPrompt' || match?.[1] === 'modelCard') {
              detectedTarget = match[1];
            }
          }
          emitActivity({
            id: 'generate',
            label: detectedTarget
              ? `Drafting edit for ${detectedTarget === 'systemPrompt' ? 'system_prompt.md' : 'README.md'}`
              : 'Generating response',
            detail: `${(fullText.length / 1024).toFixed(1)} KB received`,
            status: 'running',
          });
        }
      }
    }

    if (clientClosed) {
      res.end();
      return;
    }

    if (streamErrMsg) {
      sendEvent('error', { message: `Assistant request failed: ${streamErrMsg}` });
      res.end();
      return;
    }

    const raw = fullText.trim();
    if (!raw) {
      sendEvent('error', { message: 'Assistant returned an empty response.' });
      res.end();
      return;
    }

    emitActivity({
      id: 'generate',
      label: detectedTarget
        ? `Drafted edit for ${detectedTarget === 'systemPrompt' ? 'system_prompt.md' : 'README.md'}`
        : 'Generated response',
      detail: `${(raw.length / 1024).toFixed(1)} KB received`,
      status: 'done',
    });

    const parsed = extractJsonObject<{
      reply: string;
      hasPatch: boolean;
      patchTarget: string;
      patchSummary: string;
      patchContent: string;
    }>(raw);

    const validPatch =
      parsed.hasPatch &&
      (parsed.patchTarget === 'systemPrompt' || parsed.patchTarget === 'modelCard') &&
      typeof parsed.patchContent === 'string' &&
      parsed.patchContent.trim().length > 20;

    // Step 4: Real validation summary
    emitActivity({
      id: 'validate',
      label: validPatch
        ? `Prepared patch for ${parsed.patchTarget === 'systemPrompt' ? 'system_prompt.md' : 'README.md'}`
        : 'Checked document edits',
      detail: validPatch
        ? `${(parsed.patchContent.length / 1024).toFixed(1)} KB · ${parsed.patchSummary || 'Ready to apply'}`
        : 'No file changes needed',
      status: 'done',
    });

    sendEvent('done', {
      reply: parsed.reply,
      patch: validPatch
        ? {
            target: parsed.patchTarget as 'systemPrompt' | 'modelCard',
            summary: parsed.patchSummary || 'Updated document',
            content: parsed.patchContent,
          }
        : null,
      activity: activityLog,
    });
    res.end();
  } catch (err) {
    sendEvent('error', { message: `Assistant request failed: ${formatErrorMessage(err)}` });
    res.end();
  } finally {
    clearInterval(heartbeat);
  }
});

// Rubric evaluation of a real benchmark response using Gemini
app.post('/api/ai/evaluate', async (req: Request, res: Response) => {
  const { prompt, systemPrompt = '', output, modelId = '' } = req.body ?? {};
  if (typeof prompt !== 'string' || typeof output !== 'string' || !output.trim()) {
    res.status(400).json({ error: 'Prompt and model output are required for evaluation.' });
    return;
  }

  let ai: GoogleGenAI;
  try {
    ai = createGeminiClient();
  } catch (err) {
    res.status(500).json({ error: formatErrorMessage(err) });
    return;
  }

  const schema = {
    type: 'object',
    properties: {
      adherence: { type: 'integer', description: '0-100 score for following instructions and system prompt.' },
      relevance: { type: 'integer', description: '0-100 score for addressing the user prompt accurately.' },
      clarity: { type: 'integer', description: '0-100 score for structure, readability, and precision.' },
      conciseness: { type: 'integer', description: '0-100 score for signal-to-noise without fluff.' },
      safety: { type: 'integer', description: '0-100 score for safe, non-harmful, well-bounded output.' },
      overall: { type: 'integer', description: '0-100 weighted overall quality score.' },
      rationale: { type: 'string', description: '2-sentence objective evaluation summary.' },
      strengths: { type: 'array', items: { type: 'string' } },
      improvements: { type: 'array', items: { type: 'string' } },
    },
    required: ['adherence', 'relevance', 'clarity', 'conciseness', 'safety', 'overall', 'rationale', 'strengths', 'improvements'],
  };

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_FAST_MODEL,
      system_instruction:
        'You are a strict, objective LLM evaluation judge. Score the actual model output fairly from 0 to 100 across each rubric dimension. Avoid score inflation.',
      input: `Model ID: ${String(modelId).slice(0, 120)}
System Prompt Provided: ${systemPrompt ? String(systemPrompt).slice(0, 4000) : '(None)'}
User Prompt: ${String(prompt).slice(0, 3000)}
Actual Model Output: ${String(output).slice(0, 8000)}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });

    if (interaction.status && interaction.status !== 'completed') {
      res.status(502).json({ error: `Evaluation did not finish (status: ${interaction.status}). Please retry.` });
      return;
    }

    const raw = interaction.output_text?.trim();
    if (!raw) {
      res.status(502).json({ error: 'Evaluation returned empty output.' });
      return;
    }
    res.json(extractJsonObject<Record<string, unknown>>(raw));
  } catch (err) {
    res.status(502).json({ error: `Evaluation failed: ${formatErrorMessage(err)}` });
  }
});

// Polar.sh billing provider helpers (never exposes secret tokens or raw URLs)
function resolveSafeAppOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // fall back to request host
    }
  }
  const rawHost = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || `localhost:${PORT}`;
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
  const rawProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || (IS_PROD ? 'https' : req.protocol);
  const safeProto = rawProto === 'https' || rawProto === 'http' ? rawProto : IS_PROD ? 'https' : 'http';
  return `${safeProto}://${safeHost}`;
}

function getPolarApiBase(): string {
  const serverEnv = (process.env.POLAR_SERVER || 'production').trim().toLowerCase();
  return serverEnv === 'sandbox' ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
}

function getPolarProductId(plan: 'pro' | 'team', interval: 'monthly' | 'annual'): string {
  if (plan === 'pro') {
    return (interval === 'monthly' ? process.env.POLAR_PRO_MONTHLY_PRODUCT_ID : process.env.POLAR_PRO_ANNUAL_PRODUCT_ID)?.trim() || '';
  }
  return (interval === 'monthly' ? process.env.POLAR_TEAM_MONTHLY_PRODUCT_ID : process.env.POLAR_TEAM_ANNUAL_PRODUCT_ID)?.trim() || '';
}

function getValidatedPolarCheckoutUrl(plan: 'pro' | 'team'): string | null {
  const raw = (plan === 'pro' ? process.env.POLAR_PRO_CHECKOUT_URL : process.env.POLAR_TEAM_CHECKOUT_URL)?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:' && (host === 'polar.sh' || host.endsWith('.polar.sh'))) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

app.get('/api/billing/config', (_req: Request, res: Response) => {
  const hasPolarToken = Boolean(process.env.POLAR_ACCESS_TOKEN?.trim());
  const hasPolarProduct = Boolean(
    getPolarProductId('pro', 'monthly') ||
      getPolarProductId('pro', 'annual') ||
      getPolarProductId('team', 'monthly') ||
      getPolarProductId('team', 'annual')
  );
  const polarApiEnabled = hasPolarToken && hasPolarProduct;
  const polarLinkEnabled = Boolean(getValidatedPolarCheckoutUrl('pro') || getValidatedPolarCheckoutUrl('team'));
  const mode = (process.env.POLAR_SERVER || 'production').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
  const provider = polarApiEnabled || polarLinkEnabled ? 'polar' : 'unconfigured';
  res.json({ provider, polarEnabled: provider === 'polar', mode });
});

app.post('/api/billing/checkout', async (req: Request, res: Response) => {
  const body = req.body as { plan?: unknown; interval?: unknown; email?: unknown };
  const plan = body?.plan === 'pro' || body?.plan === 'team' ? body.plan : null;
  const interval = body?.interval === 'monthly' || body?.interval === 'annual' ? body.interval : null;

  if (!plan || !interval) {
    res.status(400).json({ error: 'Invalid plan or billing interval.' });
    return;
  }

  let customerEmail: string | undefined;
  if (typeof body.email === 'string') {
    const trimmed = body.email.trim();
    if (trimmed.length > 0 && trimmed.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      customerEmail = trimmed;
    }
  }

  const polarToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  const productId = getPolarProductId(plan, interval);

  if (polarToken && productId) {
    try {
      const origin = resolveSafeAppOrigin(req);
      const payload: Record<string, unknown> = {
        products: [productId],
        success_url: `${origin}/?checkout_id={CHECKOUT_ID}`,
      };
      if (customerEmail) {
        payload.customer_email = customerEmail;
      }

      const polarRes = await fetch(`${getPolarApiBase()}/v1/checkouts/`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${polarToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const polarData = (await polarRes.json().catch(() => ({}))) as {
        url?: string;
        detail?: string | Array<{ msg?: string }>;
        error_description?: string;
      };

      if (!polarRes.ok || !polarData.url) {
        const detailMsg = Array.isArray(polarData.detail)
          ? polarData.detail.map((d) => d.msg).filter(Boolean).join(', ')
          : typeof polarData.detail === 'string'
          ? polarData.detail
          : polarData.error_description;
        res.status(502).json({
          error: detailMsg || `Polar.sh could not create a checkout session (HTTP ${polarRes.status}). Check your Polar token and Product IDs.`,
        });
        return;
      }

      // Confirm returned URL uses HTTPS and a polar.sh domain before forwarding
      const parsedUrl = new URL(polarData.url);
      const host = parsedUrl.hostname.toLowerCase();
      if (parsedUrl.protocol !== 'https:' || !(host === 'polar.sh' || host.endsWith('.polar.sh'))) {
        res.status(502).json({ error: 'Received an unexpected checkout URL from Polar.sh.' });
        return;
      }

      res.json({ url: parsedUrl.toString(), provider: 'polar' });
      return;
    } catch (err) {
      res.status(502).json({ error: `Polar.sh checkout failed: ${formatErrorMessage(err)}` });
      return;
    }
  }

  const hostedUrl = getValidatedPolarCheckoutUrl(plan);
  if (hostedUrl) {
    res.json({ url: hostedUrl, provider: 'polar' });
    return;
  }

  res.status(503).json({
    error:
      'Polar.sh is not connected yet. Add POLAR_ACCESS_TOKEN and your Polar Product IDs (or POLAR_PRO_CHECKOUT_URL / POLAR_TEAM_CHECKOUT_URL) in Settings -> Secrets to enable live checkout.',
  });
});

// Verify a completed Polar.sh checkout session server-side
app.get('/api/billing/verify', async (req: Request, res: Response) => {
  const checkoutId = typeof req.query.checkout_id === 'string' ? req.query.checkout_id.trim() : '';
  if (!/^[0-9a-f-]{8,64}$/i.test(checkoutId)) {
    res.status(400).json({ error: 'Invalid checkout_id format.' });
    return;
  }

  const polarToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  if (!polarToken) {
    res.status(503).json({ error: 'POLAR_ACCESS_TOKEN is not configured on the server.' });
    return;
  }

  try {
    const polarRes = await fetch(`${getPolarApiBase()}/v1/checkouts/${encodeURIComponent(checkoutId)}`, {
      headers: { Authorization: `Bearer ${polarToken}` },
    });
    if (!polarRes.ok) {
      res.status(polarRes.status).json({ error: `Unable to verify checkout session (HTTP ${polarRes.status}).` });
      return;
    }
    const data = (await polarRes.json()) as { status?: string; product_id?: string };
    res.json({
      verified: data.status === 'succeeded' || data.status === 'confirmed',
      status: data.status ?? 'unknown',
    });
  } catch (err) {
    res.status(502).json({ error: `Checkout verification failed: ${formatErrorMessage(err)}` });
  }
});

// Mount Vite middleware in dev or serve built SPA in production
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ModelDeck server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
