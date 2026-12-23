export interface HfOrg {
  name: string;
  fullname?: string;
  avatarUrl?: string;
  roleInOrg?: string;
}

export interface HfUser {
  name: string;
  fullname?: string;
  avatarUrl?: string;
  type?: string;
  isPro?: boolean;
  orgs: HfOrg[];
  tokenRole?: string;
  canWrite?: boolean;
}

export interface HfModelSummary {
  id: string;
  author: string;
  name: string;
  private: boolean;
  gated: boolean | string;
  disabled?: boolean;
  downloads: number;
  likes: number;
  pipeline_tag?: string;
  library_name?: string;
  tags: string[];
  createdAt?: string;
  lastModified?: string;
  isFineTunedHint: boolean;
  adapterHint: boolean;
  parameterCount?: number | null;
}

export interface TrainerLogEntry {
  step: number;
  epoch?: number;
  loss?: number;
  eval_loss?: number;
  learning_rate?: number;
  grad_norm?: number;
}

export interface HfModelDetails {
  id: string;
  author: string;
  name: string;
  sha?: string;
  private: boolean;
  gated: boolean | string;
  downloads: number;
  likes: number;
  pipeline_tag?: string;
  library_name?: string;
  tags: string[];
  createdAt?: string;
  lastModified?: string;
  cardData: Record<string, unknown> | null;
  transformersInfo: Record<string, unknown> | null;
  safetensors: {
    total?: number;
    parameters?: Record<string, number>;
  } | null;
  siblings: { rfilename: string; size?: number }[];
  readme: string | null;
  configJson: Record<string, unknown> | null;
  adapterConfig: Record<string, unknown> | null;
  tokenizerConfig: {
    model_max_length?: number;
    bos_token?: unknown;
    eos_token?: unknown;
    pad_token?: unknown;
    has_chat_template: boolean;
    chat_template_preview?: string | null;
  } | null;
  generationConfig: Record<string, unknown> | null;
  trainerState: {
    global_step?: number;
    epoch?: number;
    best_metric?: number | null;
    best_model_checkpoint?: string | null;
    log_history: TrainerLogEntry[];
  } | null;
  baseModelDetected: string | null;
  fineTuningMethod: string;
}

export interface RecommendedInferenceConfig {
  temperature: number;
  top_p: number;
  max_new_tokens: number;
  repetition_penalty: number;
  stop_tokens: string[];
}

export interface EvaluationPromptSuggestion {
  title: string;
  category: string;
  prompt: string;
  expectedBehavior: string;
}

export interface ModelAnalysisResult {
  summary: string;
  architectureSummary: string;
  fineTuningMethod: string;
  detectedBaseModel: string;
  estimatedParameters: string;
  intendedUseCases: string[];
  strengths: string[];
  risksAndLimitations: string[];
  recommendedConfig: RecommendedInferenceConfig;
  systemPrompt: string;
  modelCard: string;
  evaluationPrompts: EvaluationPromptSuggestion[];
}

export interface AssistantActivityStep {
  id: string;
  label: string;
  detail?: string;
  status: 'running' | 'done';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  activity?: AssistantActivityStep[];
  patch?: {
    target: 'systemPrompt' | 'modelCard';
    summary: string;
    content: string;
  } | null;
}

export interface BenchmarkEvaluation {
  adherence: number;
  relevance: number;
  clarity: number;
  conciseness: number;
  safety: number;
  overall: number;
  rationale: string;
  strengths: string[];
  improvements: string[];
}

export interface BenchmarkRun {
  id: string;
  timestamp: number;
  targetModelId: string;
  isBaseModelFallback: boolean;
  prompt: string;
  systemPromptUsed: boolean;
  output: string;
  ttftMs: number | null;
  totalLatencyMs: number;
  tokensPerSec: number | null;
  promptTokens: number | null;
  completionTokens: number;
  tokenCountSource: 'reported' | 'estimated';
  status: 'streaming' | 'done' | 'error';
  error?: string;
  evaluation?: BenchmarkEvaluation;
  evaluating?: boolean;
}

export type WorkspaceTab = 'overview' | 'system-prompt' | 'model-card' | 'benchmarks' | 'assistant';

export type ActiveWorkspaceTab = WorkspaceTab | 'proof';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface UserProfile {
  displayName: string;
  handle: string;
  role: string;
  organization: string;
  bio: string;
  photoUrl?: string;
  defaultTheme: ThemePreference;
  defaultTab: WorkspaceTab;
}

export interface ProofSideResult {
  modelId: string;
  output: string;
  ttftMs: number | null;
  totalLatencyMs: number;
  tokensPerSec: number | null;
  status: 'pending' | 'streaming' | 'scoring' | 'done' | 'error';
  error?: string;
  evaluation?: BenchmarkEvaluation;
}

export interface ProofPromptPair {
  id: string;
  prompt: string;
  base: ProofSideResult;
  candidate: ProofSideResult;
}

export interface ProofReport {
  id: string;
  createdAt: number;
  packName: string;
  baseModelId: string;
  candidateModelId: string;
  systemPromptUsed: boolean;
  pairs: ProofPromptPair[];
}


