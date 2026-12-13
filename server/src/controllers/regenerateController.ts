import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import AiDraftState from '../models/AiDraftState';
import { executeAiWithFallback, AiTaskRequestOptions } from '../services/aiService';
import { normalizeGivenBy } from '../utils/normalizeGivenBy';

export const ALLOWED_REGEN_FIELDS = [
  'title',
  'description',
  'givenBy',
  'contactPerson',
  'priority',
  'workStatus',
  'inProgressReason',
  'pendingReason',
  'completedRemarks',
  'date',
  'dueDate',
] as const;

type RegenField = (typeof ALLOWED_REGEN_FIELDS)[number];
type DecisionOutcome = 'direct_improvement' | 'clarification_required' | 'review_changes';

interface ClarificationPayload {
  question: string;
  options?: string[];
}

interface ValidatedRegenResult {
  outcome: DecisionOutcome;
  intent: string;
  targetFields: RegenField[];
  proposedChanges: Partial<Record<RegenField, string>>;
  reasoning: string;
  clarification?: ClarificationPayload;
}

const VALID_PRIORITIES = ['High', 'Medium', 'Low'];
const VALID_STATUSES = ['InProgress', 'Pending', 'Completed'];
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function cleanJsonObject(text: string): string {
  let cleaned = (text || '').trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
}

function normalizeDraftFields(raw: Record<string, unknown> | undefined | null): Record<RegenField, string> {
  const out = {} as Record<RegenField, string>;
  for (const field of ALLOWED_REGEN_FIELDS) {
    const val = raw?.[field];
    out[field] = typeof val === 'string' ? val.trim() : val != null ? String(val).trim() : '';
  }
  if (!out.pendingReason && out.workStatus === 'Pending' && typeof raw?.reason === 'string') {
    out.pendingReason = raw.reason.trim();
  }
  if (!out.inProgressReason && out.workStatus === 'InProgress' && typeof raw?.reason === 'string') {
    out.inProgressReason = raw.reason.trim();
  }
  if (!out.completedRemarks && out.workStatus === 'Completed' && typeof raw?.remarks === 'string') {
    out.completedRemarks = raw.remarks.trim();
  }
  return out;
}

export function computeDraftHash(draft: Record<string, unknown>): string {
  const normalized = normalizeDraftFields(draft);
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 16);
}

function buildRegeneratePrompt(
  task: Record<RegenField, string>,
  instruction: string,
  clarificationAnswer?: string,
  previousQuestion?: string
): string {
  const instructionBlock = instruction.trim()
    ? `USER INSTRUCTION:\n"${instruction.trim()}"`
    : 'USER INSTRUCTION:\n"Improve grammar, clarity, and professional wording across the task without inventing any new facts."';

  const clarificationBlock =
    clarificationAnswer && clarificationAnswer.trim()
      ? `\nPREVIOUS CLARIFICATION QUESTION:\n"${(previousQuestion || '').trim()}"\nUSER CLARIFICATION ANSWER:\n"${clarificationAnswer.trim()}"`
      : '';

  return `You are an intelligent, context-aware task editing assistant for TasksManager.
Your job is to inspect the CURRENT TASK and USER INSTRUCTION, understand the user's intention, identify which specific task field(s) should be modified, and return a structured JSON decision.

SUPPORTED INPUT LANGUAGES:
- English, Hindi, Marathi, Hinglish, Hindi in English script (E2H), and Marathi in English script (E2M).
- Understand the meaning and intent first. Output clear, simple, natural, professional English by default unless the user explicitly asks for another output language.

ALLOWED EDITABLE FIELDS (ONLY use these exact keys):
- "title": Short, clear task title (max 10 words).
- "description": Concise, well-structured details of what needs to be done or was done. Preserve all names, labs/locations, documents, dates, and action sequences. Use short direct sentences or '- ' bullets (separated by '\\n') without repeating the same points in both a paragraph and bullets.
- "givenBy": Person or source who assigned/requested the task (e.g. 'Pankaj Shelar Sir', 'Lab Work', 'Department Work').
- "contactPerson": Person to follow up with or contact regarding the task.
- "priority": Must be exactly "High", "Medium", or "Low".
- "workStatus": Must be exactly "InProgress", "Pending", or "Completed".
- "pendingReason": Why the task is pending or which pending action/approval remains (used when pending).
- "inProgressReason": Current progress note or ongoing blocker (used when in progress).
- "completedRemarks": Final outcome or accomplishment note (used when completed).
- "date": Task date in YYYY-MM-DD format.
- "dueDate": Due date in YYYY-MM-DD format, or "" if none.

INTELLIGENT FIELD DETECTION RULES:
1. Do NOT blindly append every instruction to "description". Place each piece of information in its proper field:
   - Title improvements -> "title" only.
   - Grammar/clarity/action items for the work -> "description".
   - Pending approvals, waiting items, or blockers -> "pendingReason" (and set "workStatus": "Pending" only if the task is not already Completed or if the user explicitly indicates it is pending).
   - Ongoing progress notes -> "inProgressReason".
   - Completed outcome/remarks -> "completedRemarks" (never mark "workStatus": "Completed" unless the user clearly states the work itself is finished).
   - Person who assigned vs contact person -> "givenBy" vs "contactPerson" (preserve exact relationships).
2. Preserve all existing facts, names, dates, and context unless the user explicitly asks to replace or correct them.
3. Never invent names, dates, approvals, or completion statuses.
4. Only include fields in "proposedChanges" and "targetFields" that are actually being modified.

THREE DECISION OUTCOMES:
1. "direct_improvement": Intention and target field(s) are clear (or low-risk inference is obvious). Return proposedChanges directly.
2. "clarification_required": The instruction is genuinely ambiguous and guessing could materially change the task's meaning (e.g. "Add that Pankaj Sir completed the work" when multiple activities exist). Ask ONE focused, plain-English question in "clarification" with optional short clickable "options", and leave "proposedChanges" empty {}.
3. "review_changes": Intention is clear and multiple fields need updating. Return all modified fields in "proposedChanges".

CURRENT TASK:
${JSON.stringify(task, null, 2)}

${instructionBlock}${clarificationBlock}

Return ONLY a single valid JSON object (no markdown, no code fences, no extra text):
{
  "outcome": "direct_improvement" | "clarification_required" | "review_changes",
  "intent": "short snake_case intent label",
  "targetFields": ["fieldName"],
  "proposedChanges": { "fieldName": "updated value" },
  "reasoning": "One short plain-English sentence explaining what was updated or why clarification is needed.",
  "clarification": {
    "question": "Focused question when outcome is clarification_required",
    "options": ["Optional choice 1", "Optional choice 2"]
  }
}`;
}

function validateAndSanitizeRegenOutput(
  parsed: Record<string, any>,
  currentTask: Record<RegenField, string>
): ValidatedRegenResult {
  const rawOutcome = parsed?.outcome;
  const outcome: DecisionOutcome =
    rawOutcome === 'clarification_required' || rawOutcome === 'review_changes' || rawOutcome === 'direct_improvement'
      ? rawOutcome
      : 'direct_improvement';

  const intent = typeof parsed?.intent === 'string' && parsed.intent.trim()
    ? parsed.intent.trim().slice(0, 64)
    : 'task_improvement';

  const reasoning = typeof parsed?.reasoning === 'string' && parsed.reasoning.trim()
    ? parsed.reasoning.trim().slice(0, 300)
    : outcome === 'clarification_required'
      ? 'More context is needed before updating the task.'
      : 'Generated improvements based on your instruction and task context.';

  if (outcome === 'clarification_required') {
    const question = typeof parsed?.clarification?.question === 'string' && parsed.clarification.question.trim()
      ? parsed.clarification.question.trim()
      : 'Could you clarify which part of the task you would like to update?';
    const rawOptions = Array.isArray(parsed?.clarification?.options) ? parsed.clarification.options : [];
    const options = rawOptions
      .filter((opt: unknown): opt is string => typeof opt === 'string' && opt.trim().length > 0)
      .map((opt: string) => opt.trim())
      .slice(0, 4);

    return {
      outcome: 'clarification_required',
      intent,
      targetFields: [],
      proposedChanges: {},
      reasoning,
      clarification: {
        question,
        ...(options.length > 0 ? { options } : {}),
      },
    };
  }

  const rawChanges = parsed?.proposedChanges && typeof parsed.proposedChanges === 'object'
    ? parsed.proposedChanges
    : {};

  const proposedChanges: Partial<Record<RegenField, string>> = {};
  const targetFields: RegenField[] = [];

  for (const field of ALLOWED_REGEN_FIELDS) {
    if (rawChanges[field] === undefined || rawChanges[field] === null) continue;
    let val = String(rawChanges[field]).trim();

    if (field === 'priority' && !VALID_PRIORITIES.includes(val)) continue;
    if (field === 'workStatus' && !VALID_STATUSES.includes(val)) continue;
    if (field === 'date' && !ISO_DATE_RE.test(val)) continue;
    if (field === 'dueDate' && val !== '' && !ISO_DATE_RE.test(val)) continue;
    if (field === 'givenBy') {
      if (!val) continue;
      val = normalizeGivenBy(val);
    }
    if (field === 'title' && val.length < 3) continue;
    if (field === 'description' && val.length < 5) continue;

    if (val !== currentTask[field]) {
      proposedChanges[field] = val;
      targetFields.push(field);
    }
  }

  const finalOutcome: DecisionOutcome =
    targetFields.length > 1 ? 'review_changes' : outcome === 'review_changes' ? 'review_changes' : 'direct_improvement';

  return {
    outcome: finalOutcome,
    intent,
    targetFields,
    proposedChanges,
    reasoning,
  };
}

type RegenSource = 'manual' | 'ai_preview';

async function resolveLatestDraftAndInstruction(
  userId: string,
  taskIndex: number,
  source: RegenSource = 'manual',
  draftSnapshot?: Record<string, unknown>,
  fallbackInstruction?: string
) {
  const state = await AiDraftState.findOne({ userId }).lean();
  const draftList = source === 'ai_preview' ? state?.drafts : state?.manualDrafts;
  const cloudDraft =
    Array.isArray(draftList) && draftList[taskIndex]
      ? (draftList[taskIndex] as Record<string, unknown>)
      : null;

  // Prefer the non-empty snapshot merged over cloud state so fresh edits flushed just before Improve are preserved
  const merged = { ...(cloudDraft || {}), ...(draftSnapshot || {}) };
  const latestDraft = normalizeDraftFields(merged);

  const regenKey = source === 'ai_preview' ? `ai_preview_task_${taskIndex}` : `manual_task_${taskIndex}`;
  const instructionsMap: any = state?.taskInstructions || {};
  const cloudInstruction =
    typeof instructionsMap?.get === 'function'
      ? instructionsMap.get(regenKey)
      : instructionsMap[regenKey];

  const instruction =
    typeof cloudInstruction === 'string' && cloudInstruction.trim()
      ? cloudInstruction.trim()
      : (fallbackInstruction || '').trim();

  return { state, latestDraft, instruction, regenKey };
}

async function runRegenerateAi(
  latestDraft: Record<RegenField, string>,
  instruction: string,
  req: Request,
  clarificationAnswer?: string,
  previousQuestion?: string
) {
  const {
    preferredProvider,
    preferredModel,
    customApiKey,
    customProvider,
    userApiKeys,
  } = req.body || {};

  const prompt = buildRegeneratePrompt(latestDraft, instruction, clarificationAnswer, previousQuestion);
  const options: AiTaskRequestOptions = {
    rawText: instruction || latestDraft.title || latestDraft.description,
    preferredProvider,
    preferredModel,
    customApiKey: customApiKey || (req.headers['x-user-ai-key'] as string | undefined),
    customProvider: customProvider || (req.headers['x-user-ai-provider'] as string | undefined),
    userApiKeys,
  };

  return executeAiWithFallback(prompt, options);
}

export async function improveTaskRegenerate(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const {
      taskIndex = 0,
      source = 'manual',
      draftSnapshot,
      instruction: bodyInstruction,
      clarificationAnswer,
      previousQuestion,
    } = req.body as {
      taskIndex?: number;
      source?: RegenSource;
      draftSnapshot?: Record<string, unknown>;
      instruction?: string;
      clarificationAnswer?: string;
      previousQuestion?: string;
    };

    const resolvedSource: RegenSource = source === 'ai_preview' ? 'ai_preview' : 'manual';

    if (typeof taskIndex !== 'number' || taskIndex < 0 || !Number.isInteger(taskIndex)) {
      res.status(400).json({ error: 'Valid taskIndex is required.' });
      return;
    }

    const { latestDraft, instruction } = await resolveLatestDraftAndInstruction(
      userId,
      taskIndex,
      resolvedSource,
      draftSnapshot,
      bodyInstruction
    );

    if (!latestDraft.title && !latestDraft.description) {
      res.status(400).json({ error: 'Task title or description is required before improving.' });
      return;
    }

    const baseHash = computeDraftHash(latestDraft);
    const aiResult = await runRegenerateAi(latestDraft, instruction, req, clarificationAnswer, previousQuestion);

    if ('apiKeyError' in aiResult) {
      res.status(200).json({
        rateLimitExceeded: false,
        apiKeyError: true,
        message: aiResult.message,
      });
      return;
    }

    if ('rateLimitExceeded' in aiResult) {
      res.status(200).json({
        rateLimitExceeded: true,
        message: aiResult.message,
        exhaustedProviders: aiResult.exhaustedProviders,
        retryAfter: aiResult.retryAfter,
      });
      return;
    }

    let parsed: Record<string, any>;
    try {
      const cleaned = cleanJsonObject(aiResult.text);
      parsed = JSON.parse(cleaned);
    } catch {
      console.error('[Regenerate] Failed to parse AI output:', aiResult.text.slice(0, 200));
      res.status(502).json({ error: 'AI returned an invalid response. Please try again.' });
      return;
    }

    const validated = validateAndSanitizeRegenOutput(parsed, latestDraft);

    res.json({
      ...validated,
      baseHash,
      providerUsed: aiResult.providerUsed,
      modelUsed: aiResult.modelUsed,
      fallbackTriggered: aiResult.fallbackTriggered,
      fallbackReason: aiResult.fallbackReason,
    });
  } catch (err) {
    next(err);
  }
}

export async function applyTaskRegenerate(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const {
      taskIndex = 0,
      source = 'manual',
      draftSnapshot,
      proposedChanges,
      baseHash,
      instruction: bodyInstruction,
    } = req.body as {
      taskIndex?: number;
      source?: RegenSource;
      draftSnapshot?: Record<string, unknown>;
      proposedChanges?: Record<string, unknown>;
      baseHash?: string;
      instruction?: string;
    };

    const resolvedSource: RegenSource = source === 'ai_preview' ? 'ai_preview' : 'manual';

    if (typeof taskIndex !== 'number' || taskIndex < 0 || !Number.isInteger(taskIndex)) {
      res.status(400).json({ error: 'Valid taskIndex is required.' });
      return;
    }

    if (!proposedChanges || typeof proposedChanges !== 'object') {
      res.status(400).json({ error: 'proposedChanges object is required.' });
      return;
    }

    const { state, latestDraft, instruction, regenKey } = await resolveLatestDraftAndInstruction(
      userId,
      taskIndex,
      resolvedSource,
      draftSnapshot,
      bodyInstruction
    );

    // Filter and validate proposedChanges against schema whitelist
    const sanitizedChanges: Partial<Record<RegenField, string>> = {};
    for (const field of ALLOWED_REGEN_FIELDS) {
      if (proposedChanges[field] === undefined || proposedChanges[field] === null) continue;
      let val = String(proposedChanges[field]).trim();
      if (field === 'priority' && !VALID_PRIORITIES.includes(val)) {
        res.status(400).json({ error: 'Invalid priority value in proposed changes.' });
        return;
      }
      if (field === 'workStatus' && !VALID_STATUSES.includes(val)) {
        res.status(400).json({ error: 'Invalid workStatus value in proposed changes.' });
        return;
      }
      if (field === 'date' && !ISO_DATE_RE.test(val)) {
        res.status(400).json({ error: 'Invalid date format in proposed changes.' });
        return;
      }
      if (field === 'dueDate' && val !== '' && !ISO_DATE_RE.test(val)) {
        res.status(400).json({ error: 'Invalid dueDate format in proposed changes.' });
        return;
      }
      if (field === 'givenBy') {
        if (val.length < 2) {
          res.status(400).json({ error: 'Given By must be at least 2 characters.' });
          return;
        }
        val = normalizeGivenBy(val);
      }
      if (field === 'title' && val.length < 3) {
        res.status(400).json({ error: 'Title must be at least 3 characters.' });
        return;
      }
      if (field === 'description' && val.length < 5) {
        res.status(400).json({ error: 'Description must be at least 5 characters.' });
        return;
      }
      sanitizedChanges[field] = val;
    }

    // Check if underlying cloud draft changed after generation and reconcile automatically if needed
    const currentHash = computeDraftHash(latestDraft);
    if (baseHash && currentHash !== baseHash) {
      const aiResult = await runRegenerateAi(latestDraft, instruction, req);
      if ('text' in aiResult) {
        try {
          const reparsed = JSON.parse(cleanJsonObject(aiResult.text));
          const refreshed = validateAndSanitizeRegenOutput(reparsed, latestDraft);
          if (refreshed.outcome === 'clarification_required') {
            res.json({
              reconciled: true,
              requiresReview: true,
              ...refreshed,
              baseHash: currentHash,
            });
            return;
          }
          Object.assign(sanitizedChanges, refreshed.proposedChanges);
        } catch {
          // Proceed with validated sanitizedChanges merged onto latestDraft
        }
      }
    }

    const updatedDraft: Record<string, string> = {
      ...latestDraft,
      ...sanitizedChanges,
    };

    // Keep legacy reason/remarks fields aligned with status-specific fields
    if (updatedDraft.workStatus === 'Pending') {
      updatedDraft.reason = updatedDraft.pendingReason || '';
    } else if (updatedDraft.workStatus === 'InProgress') {
      updatedDraft.reason = updatedDraft.inProgressReason || '';
    } else if (updatedDraft.workStatus === 'Completed') {
      updatedDraft.remarks = updatedDraft.completedRemarks || '';
    }

    // Persist updated manual draft in cloud if manualDrafts exists, and clear the temporary instruction
    const updateOps: Record<string, unknown> = {
      $unset: { [`taskInstructions.${regenKey}`]: '' },
    };

    const targetListField = resolvedSource === 'ai_preview' ? 'drafts' : 'manualDrafts';
    const existingList = resolvedSource === 'ai_preview' ? state?.drafts : state?.manualDrafts;
    if (Array.isArray(existingList) && existingList.length > taskIndex) {
      const nextList = [...existingList];
      nextList[taskIndex] = updatedDraft;
      updateOps.$set = { [targetListField]: nextList };
    }

    await AiDraftState.findOneAndUpdate({ userId }, updateOps, { upsert: true });

    res.json({
      success: true,
      updatedDraft,
      appliedFields: Object.keys(sanitizedChanges),
    });
  } catch (err) {
    next(err);
  }
}
