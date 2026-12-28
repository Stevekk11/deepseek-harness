/** Default OpenUncensored model catalog. */
import type { DeepSeekCatalogModel } from './types.ts'

/** Advisory OpenUncensored model entries; deployments may replace the catalog. */
export const DEFAULT_MODELS: DeepSeekCatalogModel[] = [
  {
    id: 'deepseek-v4.1-flash-1214-uncensored',
    name: 'DeepSeek-V4.1-Flash-1214-Uncensored',
    description: 'Recommended default: fast uncensored DeepSeek V4.1 Flash with 1M context and vision support.',
    contextWindow: 1_000_000,
    maxTokens: 32_768,
    inputModalities: ['text', 'image'],
  },
  {
    id: 'deepseek-v4.1-flash-1214-uncensored-thinking',
    name: 'DeepSeek-V4.1-Flash-1214-Uncensored (Thinking)',
    description: 'Reasoning variant of DeepSeek V4.1 Flash with thinking blocks and vision support.',
    contextWindow: 1_000_000,
    maxTokens: 32_768,
    inputModalities: ['text', 'image'],
  },
  {
    id: 'kimi-k3.1-pro-uncensored',
    name: 'Kimi-K3.1-Pro-Uncensored',
    description: 'Top-ranked uncensored model with 1M context and vision support.',
    contextWindow: 1_000_000,
    maxTokens: 32_768,
    inputModalities: ['text', 'image'],
  },
  {
    id: 'muse-glimmer-1.5-30b-uncensored',
    name: 'Muse-Glimmer-1.5-30B-Uncensored',
    contextWindow: 262_144,
    maxTokens: 16_384,
    inputModalities: ['text'],
  },
  {
    id: 'nemochonk-nano-95b-a7b-uncensored',
    name: 'Nemochonk-Nano-95B-A7B-Uncensored',
    contextWindow: 262_144,
    maxTokens: 16_384,
    inputModalities: ['text'],
  },
]
