export type MessageRole = 'user' | 'model';

export interface ChatMessage {
  id: string;
  role: MessageRole;
  text: string;
  timestamp: string;
  assistant?: string;
  latencyMs?: number;
  error?: boolean;
}

export interface HealthTestResult {
  ok: boolean;
  server: string;
  assistant?: string;
  model?: string;
  timeoutMs: number;
  apiKeyConfigured: boolean;
  latencyMs?: number;
  reply?: string;
  code?: string;
  message?: string;
  detail?: string;
}

export interface SponsorItem {
  id: string;
  name: string;
  tagline: string;
  category: string;
  websiteUrl?: string;
  active: boolean;
  displayOrder: number;
}
