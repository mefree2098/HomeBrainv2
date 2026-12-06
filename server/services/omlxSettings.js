const { z } = require('zod');
const { problem } = require('./localModelHttp');

const generationSchema = z.strictObject({
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().gt(0).max(1).optional(),
  topK: z.number().int().min(0).max(1024).optional(),
  minP: z.number().min(0).max(1).optional(),
  maxTokens: z.number().int().min(16).max(8192).optional(),
  contextTokens: z.number().int().min(1024).max(262144).optional(),
  repetitionPenalty: z.number().min(0.5).max(3).optional(),
  frequencyPenalty: z.number().min(-2).max(2).optional(),
  presencePenalty: z.number().min(-2).max(2).optional(),
  stop: z.array(z.string().min(1).max(80)).max(8).optional(),
  seed: z.number().int().min(0).max(2147483647).optional(),
  reasoningEffort: z.enum(['low', 'medium', 'high']).optional(),
  thinking: z.boolean().optional(),
  thinkingBudget: z.number().int().min(0).max(32768).optional()
});

const defaultResearch = {
  searchResults: 5, maxRounds: 10, maxCalls: 20, concurrent: 3,
  webTimeoutMs: 30000, pageChars: 5000, cacheSeconds: 180
};
const modelName = z.string().trim().max(240).regex(/^[^\u0000-\u001f\u007f]*$/);
const settingsSchema = z.strictObject({
  webSearchMode: z.enum(['auto', 'always', 'disabled']),
  toolCalling: z.boolean(),
  approvedMcp: z.array(z.string().regex(/^[a-z0-9_.:-]{1,140}$/i)).max(20),
  timeoutMs: z.number().int().min(5000).max(120000),
  timezone: z.string().min(1).max(80).refine(zone => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone }).format(new Date());
      return true;
    } catch {
      return false;
    }
  }),
  generation: generationSchema,
  research: z.strictObject({
    searchResults: z.number().int().min(1).max(10),
    maxRounds: z.number().int().min(1).max(12),
    maxCalls: z.number().int().min(1).max(24),
    concurrent: z.number().int().min(1).max(4),
    webTimeoutMs: z.number().int().min(1000).max(30000),
    pageChars: z.number().int().min(500).max(10000),
    cacheSeconds: z.number().int().min(0).max(900)
  }),
  models: z.strictObject({
    embedding: modelName, reranker: modelName, transcription: modelName, speech: modelName
  }),
  allowAttachmentSearch: z.boolean()
});

function settingsFor(saved = {}, patch = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw problem(400, 'Use valid oMLX settings.');
  const parsed = settingsSchema.safeParse({
    webSearchMode: 'auto',
    toolCalling: true,
    approvedMcp: [],
    timeoutMs: 90000,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    allowAttachmentSearch: false,
    ...saved, ...patch,
    generation: { ...saved.generation, ...patch.generation },
    research: { ...defaultResearch, ...saved.research, ...patch.research },
    models: { embedding: '', reranker: '', transcription: '', speech: '', ...saved.models, ...patch.models }
  });
  if (!parsed.success) {
    const field = parsed.error.issues[0].path.join('.');
    throw problem(400, field ? 'Invalid oMLX setting ' + field + '.' : 'Use valid oMLX settings.');
  }
  return { ...parsed.data, approvedMcp: [...new Set(parsed.data.approvedMcp)] };
}

module.exports = { settingsFor };
