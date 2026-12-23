import type {
  AssistantActivityStep,
  BenchmarkEvaluation,
  ChatMessage,
  HfModelDetails,
  HfModelSummary,
  HfUser,
  ModelAnalysisResult,
} from '../types';

function makeHeaders(token: string | null, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // fall through
  }
  return `Request failed with HTTP ${res.status}.`;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await parseError(res));
  if (res.status === 202) {
    throw new Error('The request took too long and was accepted asynchronously (HTTP 202). Please retry.');
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error(`Received an invalid response (HTTP ${res.status}). Please retry.`);
  }
}

export async function verifyHfToken(token: string): Promise<HfUser> {
  const res = await fetch('/api/hf/whoami', {
    headers: makeHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as HfUser;
}

export async function fetchHfModels(
  token: string | null,
  options: { author?: string; search?: string; sort?: string; limit?: number }
): Promise<HfModelSummary[]> {
  const params = new URLSearchParams();
  if (options.author) params.set('author', options.author);
  if (options.search) params.set('search', options.search);
  if (options.sort) params.set('sort', options.sort);
  if (options.limit) params.set('limit', String(options.limit));

  const res = await fetch(`/api/hf/models?${params.toString()}`, {
    headers: makeHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  const data = (await res.json()) as { models: HfModelSummary[] };
  return data.models ?? [];
}

export async function fetchHfModelDetails(token: string | null, repoId: string): Promise<HfModelDetails> {
  const [owner, repo] = repoId.split('/');
  if (!owner || !repo) throw new Error('Repository ID must be in the format owner/model-name.');
  const res = await fetch(`/api/hf/models/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers: makeHeaders(token),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return (await res.json()) as HfModelDetails;
}

export async function analyzeModelWithAi(
  model: HfModelDetails,
  extra: { userNotes?: string; targetAudience?: string; domainFocus?: string },
  onProgress?: (bytes: number) => void
): Promise<ModelAnalysisResult> {
  const res = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers: makeHeaders(null, true),
    body: JSON.stringify({ model, ...extra }),
  });

  if (!res.ok) throw new Error(await parseError(res));
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    return parseJsonResponse<ModelAnalysisResult>(res);
  }
  if (!res.body) {
    throw new Error('No response stream received from AI analyzer.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: ModelAnalysisResult | null = null;
  let streamError: string | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      let payload: unknown;
      try {
        payload = JSON.parse(dataLine);
      } catch {
        continue;
      }
      if (eventName === 'progress' && onProgress && payload && typeof payload === 'object') {
        const bytes = (payload as { bytes?: number }).bytes;
        if (typeof bytes === 'number') onProgress(bytes);
      } else if (eventName === 'done') {
        result = payload as ModelAnalysisResult;
      } else if (eventName === 'error' && payload && typeof payload === 'object') {
        streamError = (payload as { message?: string }).message || 'Model analysis failed.';
      }
    }
  }

  if (streamError) throw new Error(streamError);
  if (!result) throw new Error('Model analysis stream ended before completing. Please retry.');
  return result;
}

export async function sendAssistantMessage(
  payload: {
    model: HfModelDetails | null;
    systemPrompt: string;
    modelCard: string;
    history: ChatMessage[];
    message: string;
  },
  onActivity?: (step: AssistantActivityStep) => void
): Promise<{ reply: string; patch: ChatMessage['patch']; activity?: AssistantActivityStep[] }> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: makeHeaders(null, true),
    body: JSON.stringify({
      ...payload,
      history: payload.history.map((m) => ({ role: m.role, content: m.content })),
    }),
  });
  if (!res.ok) throw new Error(await parseError(res));

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream')) {
    return parseJsonResponse<{ reply: string; patch: ChatMessage['patch']; activity?: AssistantActivityStep[] }>(res);
  }
  if (!res.body) {
    throw new Error('No response stream received from assistant.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: { reply: string; patch: ChatMessage['patch']; activity?: AssistantActivityStep[] } | null = null;
  let streamError: string | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      let eventName = 'message';
      let dataLine = '';
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(dataLine);
      } catch {
        continue;
      }
      if (eventName === 'activity' && onActivity && parsed && typeof parsed === 'object') {
        onActivity(parsed as AssistantActivityStep);
      } else if (eventName === 'done') {
        result = parsed as { reply: string; patch: ChatMessage['patch']; activity?: AssistantActivityStep[] };
      } else if (eventName === 'error' && parsed && typeof parsed === 'object') {
        streamError = (parsed as { message?: string }).message || 'Assistant request failed.';
      }
    }
  }

  if (streamError) throw new Error(streamError);
  if (!result) throw new Error('Assistant stream ended before finishing. Please retry.');
  return result;
}

export async function pushFilesToHuggingFace(
  token: string,
  payload: {
    repoId: string;
    branch: string;
    commitMessage: string;
    files: Array<{ path: string; content: string }>;
  }
): Promise<{ success: boolean; commitOid?: string; commitUrl: string; repoUrl: string; pushedFiles: string[] }> {
  const res = await fetch('/api/hf/push', {
    method: 'POST',
    headers: makeHeaders(token, true),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{
    success: boolean;
    commitOid?: string;
    commitUrl: string;
    repoUrl: string;
    pushedFiles: string[];
  }>(res);
}

export async function evaluateBenchmarkOutput(payload: {
  modelId: string;
  prompt: string;
  systemPrompt: string;
  output: string;
}): Promise<BenchmarkEvaluation> {
  const res = await fetch('/api/ai/evaluate', {
    method: 'POST',
    headers: makeHeaders(null, true),
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<BenchmarkEvaluation>(res);
}
