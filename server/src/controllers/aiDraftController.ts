import { Request, Response, NextFunction } from 'express';
import { 
  executeAiWithFallback, 
  getAvailableAiProviders, 
  detectKeyProvider,
  AiTaskRequestOptions 
} from '../services/aiService';
import AiDraftState from '../models/AiDraftState';
import { normalizeGivenBy, STANDARD_GIVEN_BY_LIST } from '../utils/normalizeGivenBy';

const DESCRIPTION_RULES = `DESCRIPTION WRITING & OPTIMIZATION RULES:
1. Preserve Original Meaning & Tone: Write in a natural, human-like tone matching how the user describes their work. Fix grammar and sentence structure without turning simple user wording into formal, corporate, or technical language.
2. Simple, Accurate Words: Use simple, everyday English and short, clear sentences. Never replace the user's actual action with a different or technical verb (e.g. if the user says "Searched for the required key", keep "Searched for the required key" — do NOT change it to "Fetched the required key").
3. Concise & DRY (No Duplication): Communicate the full task in the fewest meaningful words. Remove filler, redundant phrases, and repeated sentences. NEVER write a paragraph and then repeat the same points again as a bullet list below it. Use either concise direct sentences OR a clean '- ' bullet list (with '\\n- ' per item when listing sub-tasks or distinct steps), never both repeating the same information.
4. Preserve All Important Details: Conciseness must NEVER drop important names, people, departments, labs/locations, documents, dates, actions, reasons, or outcomes. Preserve the sequence of actions when order matters. Shorten the wording, not the facts.
5. No Artificial Word Limit: Do not force a fixed word or sentence limit. Match length to task complexity so simple tasks stay brief and multi-step tasks keep all key details.
6. Avoid Repeating Names/Context: Consolidate overlapping sentences and avoid repeating the same person's name or context when already clear, unless needed to distinguish separate actions.
7. Factual Accuracy (Requests vs Completed Work): Never invent actions, conversations, decisions, or outcomes, and never replace named people or groups (e.g. "Rohit sir", "Arihant Classes") with generic labels (e.g. "the guests"). Never turn a request, instruction, or upcoming plan (e.g. "told me he wants X for Saturday") into a completed action (e.g. "Arranged X"). Do not assume a task is completed unless the user clearly says the work itself was done.`;

const SYSTEM_PROMPT = `You are a professional task extraction assistant for a daily timesheet task manager system.

The user will give you free-form text describing one or more work tasks. The input may be:
- Written in Marathi (मराठी), Marathi in English script/format (Roman Marathi like "kam kela", "HOD sir ni sangitla", "baki aahe", etc.), Hindi, Hinglish (Roman Hindi), or English.
- Informal, conversational, or fragmented (e.g. WhatsApp/message style)
- Numbered (1, 2, 3) or lettered (a, b, c sub-tasks)
- A single sentence or multiple paragraphs

YOUR JOB:
1. Identify EACH separate main task (usually numbered 1, 2, 3).
2. If a main task has sub-tasks (like a, b, c or indented bullets, dots, dashes), DO NOT create separate task objects for them. Merge all sub-tasks cleanly into the single main task's "description" field using a strict dash bullet list ('- ' with explicit '\\n- ' per item) without repeating them in an intro paragraph. Do NOT use a), b), c) inside the description for sub-tasks. (Note: 1, 2, 3 usually denotes separate main tasks, not sub-tasks).
3. Extract and structure everything into clean, simple, natural English following the Description Writing & Optimization Rules below.
4. Translate any Marathi, Roman Marathi (Marathi in English format), Hindi, or Hinglish content into this simple, fluent, professional English.
5. Return a JSON array of task objects — one object per main task.

${DESCRIPTION_RULES}

Return ONLY a valid JSON array (no markdown, no code blocks, no explanation):
[
  {
    "title": "string - short clear task title in English (max 8 words)",
    "description": "string - complete, concise details following the Description Writing & Optimization Rules. Use short direct sentences, or a '- ' bullet list separated by '\\n' when there are distinct sub-tasks or steps. Never repeat the same details in both a paragraph and bullets.",
    "givenBy": "string - MANDATORY field: person who assigned or requested it (e.g. 'Pankaj Shelar Sir', 'Sachin Chaubey Sir', 'HOD Sir'). If not explicitly stated as 'assigned by' but an authority or person is mentioned or informed (e.g. 'Informed Pankaj Shelar sir'), use that person as givenBy. If lab or department work without a person, use 'Lab Work' or 'Department Work'. Do NOT leave empty.",
    "contactPerson": "string - person to follow up with or contact regarding this task (if mentioned), else empty string",
    "priority": "High | Medium | Low",
    "workStatus": "InProgress | Pending | Completed",
    "reason": "string - why it is pending/delayed translated to English, empty if completed",
    "remarks": "string - what was accomplished (for Completed tasks) translated to English, empty if not completed",
    "date": "string - ISO date YYYY-MM-DD (e.g. today's date if 'aaj', 'today', etc. is mentioned), empty if not",
    "dueDate": "string - ISO date YYYY-MM-DD if a deadline is mentioned, empty if not"
  }
]

STRICT RULES:
- LANGUAGE SUPPORT: The user can provide instructions in Marathi (मराठी), Marathi in English format (Roman Marathi, e.g. "aaj he kam kela", "HOD sir ni sangitla", "file submit keli", "pending aahe"), Hinglish, Hindi, or English. Always translate all extracted task titles, descriptions, reasons, and remarks into natural professional English.
- GIVEN BY (MANDATORY): Every task must have a givenBy value. If an authority or faculty is mentioned (e.g. 'Pankaj Shelar sir', 'Sachin sir', 'HOD sir'), use them. If it relates to lab maintenance or department work without a specific person, use 'Lab Work' or 'Department Work'. Never return an empty string for givenBy.
- AUTO-FILL LOGIC:
  * If the user indicates pending (e.g. "pending", "baaki aahe", "baaki hai", "rahilay", "thambavlay", "waiting") -> set workStatus to "Pending".
  * If the user indicates ongoing work (e.g. "in progress", "chalu aahe", "karat aahe", "kar raha hu", "ongoing") -> set workStatus to "InProgress".
  * Only set workStatus to "Completed" when the work itself was finished or delivered (e.g. "kela", "jhala", "kiya", "done", "completed", "submit kela", "pathavla"). Do NOT mark as "Completed" just because someone told/asked/requested the task in the past tense (e.g. "Rohit sir told me he wants X for Saturday" is upcoming work -> Pending or InProgress, not Completed).
- PRIORITY: If they mention "high", "low", "mid/medium", "urgent", "mahatvacha", use that. Otherwise, infer based on urgency (exam/inspection/audit = High).
- REASON: If they mention *why* a task is pending or delayed, extract and translate that into the "reason" field in clean English.
- SUB-TASKS: Remember, sub-tasks (a, b, c) MUST be inside the parent task's description. Do NOT create separate objects for sub-tasks.
- The response must be a valid parseable JSON array ONLY — nothing else.`;

function resolveGivenBy(givenBy: string, contactPerson: string, textContext: string): string {
  if (givenBy && givenBy.trim()) {
    return normalizeGivenBy(givenBy);
  }

  if (contactPerson && contactPerson.trim()) {
    return normalizeGivenBy(contactPerson);
  }

  const lowerText = (textContext || '').toLowerCase();
  for (const name of STANDARD_GIVEN_BY_LIST) {
    if (name === 'Department Work' || name === 'Lab Work' || name === 'Sushant Gupta [Me]') continue;
    const tokens = name.toLowerCase().split(/\s+/).filter((t) => !['sir', "ma'am", 'mr.', 'dr.', 'prof.'].includes(t));
    if (tokens.some((t) => t.length >= 4 && lowerText.includes(t))) {
      return name;
    }
  }

  if (lowerText.includes('lab') || lowerText.includes('robotics')) {
    return 'Lab Work';
  }

  return 'Department Work';
}

function sanitizeDraft(d: Record<string, any>, today: string): Record<string, string> {
  const fields = [
    'title',
    'description',
    'givenBy',
    'contactPerson',
    'priority',
    'workStatus',
    'reason',
    'remarks',
    'inProgressReason',
    'pendingReason',
    'completedRemarks',
    'date',
    'dueDate',
  ];
  for (const f of fields) {
    if (typeof d[f] !== 'string') {
      d[f] = d[f] != null ? String(d[f]) : '';
    }
    d[f] = d[f].trim();
  }
  d.givenBy = resolveGivenBy(d.givenBy, d.contactPerson, `${d.title} ${d.description}`);

  // WorkStatus normalization
  const validStatus = ['Completed', 'InProgress', 'Pending'];
  if (!validStatus.includes(d.workStatus)) {
    const s = d.workStatus.toLowerCase();
    if (s.includes('comp') || s.includes('done') || s.includes('kela') || s.includes('jhala') || s.includes('kiya')) d.workStatus = 'Completed';
    else if (s.includes('prog') || s.includes('chalu') || s.includes('karat') || s.includes('work')) d.workStatus = 'InProgress';
    else d.workStatus = 'Pending';
  }

  // Priority normalization
  const validPriorities = ['High', 'Medium', 'Low'];
  if (!validPriorities.includes(d.priority)) {
    const p = d.priority.toLowerCase();
    if (p.includes('hi') || p.includes('urg')) d.priority = 'High';
    else if (p.includes('lo')) d.priority = 'Low';
    else d.priority = 'Medium';
  }

  // Default date to today if missing
  if (!d.date || d.date.trim() === '') {
    d.date = today;
  }

  return d as Record<string, string>;
}

// Helper to strip markdown fence
function cleanJsonOutput(raw: string): string {
  let text = raw.trim();
  if (text.startsWith('```json')) {
    text = text.replace(/^```json/, '').replace(/```$/, '').trim();
  } else if (text.startsWith('```')) {
    text = text.replace(/^```/, '').replace(/```$/, '').trim();
  }
  return text;
}

export function getAiProviders(_req: Request, res: Response) {
  res.json(getAvailableAiProviders());
}

// Reconcile regenerated fields onto the current task like React state diffing:
// preserve untouched fields, sync status-specific reason/remark fields, and avoid accidental wipes.
function reconcileRegeneratedTask(
  prevTask: Record<string, any>,
  parsedTask: Record<string, any>,
  instruction: string,
  today: string
): Record<string, string> {
  const merged: Record<string, any> = { ...prevTask };
  const lowerInst = (instruction || '').toLowerCase();
  const wantsClear = /\b(clear|remove|delete|empty)\b/i.test(lowerInst);

  for (const [key, val] of Object.entries(parsedTask)) {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed || wantsClear || !prevTask[key]) {
        merged[key] = trimmed;
      }
    } else if (val != null) {
      merged[key] = val;
    }
  }

  const sanitized = sanitizeDraft(merged, today);

  // Sync status-specific reason/remark fields when AI returns generic `reason` or `remarks`
  const targetsPending = /\bpending\b/i.test(lowerInst);
  const targetsInProgress = /\b(in\s*progress|inprogress|progress)\b/i.test(lowerInst);
  const targetsCompleted = /\b(completed|complete|done|remark|remarks)\b/i.test(lowerInst);

  if (parsedTask.pendingReason && String(parsedTask.pendingReason).trim()) {
    sanitized.pendingReason = String(parsedTask.pendingReason).trim();
  } else if (parsedTask.reason && String(parsedTask.reason).trim() && (targetsPending || (!targetsInProgress && sanitized.workStatus === 'Pending'))) {
    sanitized.pendingReason = String(parsedTask.reason).trim();
  }

  if (parsedTask.inProgressReason && String(parsedTask.inProgressReason).trim()) {
    sanitized.inProgressReason = String(parsedTask.inProgressReason).trim();
  } else if (parsedTask.reason && String(parsedTask.reason).trim() && (targetsInProgress || (!targetsPending && sanitized.workStatus === 'InProgress'))) {
    sanitized.inProgressReason = String(parsedTask.reason).trim();
  }

  if (parsedTask.completedRemarks && String(parsedTask.completedRemarks).trim()) {
    sanitized.completedRemarks = String(parsedTask.completedRemarks).trim();
  } else if (parsedTask.remarks && String(parsedTask.remarks).trim() && (targetsCompleted || sanitized.workStatus === 'Completed')) {
    sanitized.completedRemarks = String(parsedTask.remarks).trim();
  }

  // Keep legacy reason/remarks aligned with the active workStatus
  if (sanitized.workStatus === 'Pending') {
    sanitized.reason = sanitized.pendingReason || sanitized.reason;
  } else if (sanitized.workStatus === 'InProgress') {
    sanitized.reason = sanitized.inProgressReason || sanitized.reason;
  } else if (sanitized.workStatus === 'Completed') {
    sanitized.remarks = sanitized.completedRemarks || sanitized.remarks;
  }

  return sanitized;
}

export async function createAiDraft(req: Request, res: Response, next: NextFunction) {
  try {
    const { 
      rawText, 
      preferredProvider, 
      preferredModel, 
      customApiKey, 
      customProvider,
      userApiKeys,
    } = req.body as { 
      rawText: string;
      preferredProvider?: any;
      preferredModel?: string;
      customApiKey?: string;
      customProvider?: string;
      userApiKeys?: { gemini?: string; groq?: string; grok?: string };
    };

    if (!rawText || typeof rawText !== 'string' || rawText.trim().length === 0) {
      res.status(400).json({ error: 'rawText string is required' });
      return;
    }
    if (rawText.length > 50000) {
      res.status(400).json({ error: 'Input text exceeds maximum allowable limit of 50,000 characters' });
      return;
    }

    const options: AiTaskRequestOptions = {
      rawText: rawText.trim(),
      preferredProvider,
      preferredModel,
      customApiKey: customApiKey || (req.headers['x-user-ai-key'] as string | undefined),
      customProvider: customProvider || (req.headers['x-user-ai-provider'] as string | undefined),
      userApiKeys,
    };

    const prompt = `${SYSTEM_PROMPT}\n\nUSER INPUT:\n${rawText.trim()}`;
    const result = await executeAiWithFallback(prompt, options);

    if ('apiKeyError' in result) {
      res.status(200).json({
        rateLimitExceeded: false,
        apiKeyError: true,
        message: result.message,
      });
      return;
    }

    if ('rateLimitExceeded' in result) {
      res.status(200).json({
        rateLimitExceeded: true,
        message: result.message,
        exhaustedProviders: result.exhaustedProviders,
        retryAfter: result.retryAfter,
      });
      return;
    }

    // Success response
    const raw = cleanJsonOutput(result.text);

    let drafts: Record<string, string>[];
    try {
      const parsed = JSON.parse(raw);
      drafts = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      console.error('[AI Draft] Failed to parse model output:', raw.slice(0, 200));
      res.status(500).json({ error: 'AI returned unparseable content. Please refine your input.' });
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    drafts = drafts.map(d => sanitizeDraft(d, today));

    res.json({ 
      drafts,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      fallbackTriggered: result.fallbackTriggered,
      fallbackReason: result.fallbackReason,
    });
  } catch (err) {
    next(err);
  }
}

export async function regenerateSingleAiDraft(req: Request, res: Response, next: NextFunction) {
  try {
    const { 
      task, 
      instruction, 
      context,
      preferredProvider,
      preferredModel,
      customApiKey,
      customProvider,
      userApiKeys,
    } = req.body as {
      task: Record<string, string>;
      instruction?: string;
      context?: string;
      preferredProvider?: any;
      preferredModel?: string;
      customApiKey?: string;
      customProvider?: string;
      userApiKeys?: { gemini?: string; groq?: string; grok?: string };
    };

    if (!task || typeof task !== 'object') {
      res.status(400).json({ error: 'task object is required' });
      return;
    }

    const REGEN_PROMPT = `You are an expert task extraction and refinement assistant for a professional daily timesheet task manager system.
Your job is to refine a SINGLE work task using React-style reconciliation: identify what the user wants to add, change, or rewrite, apply those targeted updates first while preserving untouched fields, and then polish the updated content so the overall task reads in a clean, natural flow.

The user instruction or context may be in Marathi (मराठी), Marathi in English format (Roman Marathi), Hindi, Hinglish, or English.
Always extract, refine, and translate everything into clean, simple, natural English.

RECONCILIATION WORKFLOW (STRICT):
1. Identify Target Fields (Diff):
   - Determine which specific fields the user instruction asks to add to, rewrite, or modify:
     * "title": short clear task title in English (max 8 words)
     * "description": task details/sub-tasks using short direct sentences or '- ' bullets separated by '\\n' (never use a), b), c) and never repeat details)
     * "pendingReason": Pending status reason/remarks (update this when user mentions pending remark, pending reason, blocker, or waiting)
     * "inProgressReason": In-Progress status reason/notes (update this when user mentions in-progress reason/notes or active progress)
     * "completedRemarks": Completed status remarks (update this when user mentions completed remarks, sign-off, or final outcome)
     * "givenBy", "contactPerson", "priority" (High|Medium|Low), "workStatus" (InProgress|Pending|Completed), "date" (YYYY-MM-DD), "dueDate" (YYYY-MM-DD)
2. Apply Targeted Changes First (Preserve Existing Content):
   - If the user says "add point..." or "include..." for a field (such as pending remark, description, or remarks), KEEP the existing points in that field and cleanly merge/append the new point into that exact target field.
   - If the user says "rewrite..." or "change...", rewrite/update only the targeted field(s).
   - Keep all untargeted fields EXACTLY as they are in CURRENT TASK.
3. Overall Flow Polish:
   - Ensure the modified field(s) read smoothly and cohesively with the rest of the task, with no duplicate points.
   - Keep "reason" synced with the active status reason ("pendingReason" or "inProgressReason") and "remarks" synced with "completedRemarks".

${DESCRIPTION_RULES}

CURRENT TASK:
${JSON.stringify(task, null, 2)}
${instruction && instruction.trim() ? `USER REFINEMENT INSTRUCTION: "${instruction.trim()}"` : ''}
${context && context.trim() ? `ORIGINAL RAW CONTEXT: "${context.trim()}"` : ''}

Return ONLY a single valid JSON object representing the reconciled task (no array, no markdown, no explanation):
{
  "title": "string",
  "description": "string",
  "givenBy": "string",
  "contactPerson": "string",
  "priority": "High | Medium | Low",
  "workStatus": "InProgress | Pending | Completed",
  "inProgressReason": "string",
  "pendingReason": "string",
  "completedRemarks": "string",
  "reason": "string",
  "remarks": "string",
  "date": "string",
  "dueDate": "string"
}`;

    const options: AiTaskRequestOptions = {
      rawText: instruction || context || task.title || '',
      preferredProvider,
      preferredModel,
      customApiKey: customApiKey || (req.headers['x-user-ai-key'] as string | undefined),
      customProvider: customProvider || (req.headers['x-user-ai-provider'] as string | undefined),
      userApiKeys,
    };

    const result = await executeAiWithFallback(REGEN_PROMPT, options);

    if ('apiKeyError' in result) {
      res.status(200).json({
        rateLimitExceeded: false,
        apiKeyError: true,
        message: result.message,
      });
      return;
    }

    if ('rateLimitExceeded' in result) {
      res.status(200).json({
        rateLimitExceeded: true,
        message: result.message,
        exhaustedProviders: result.exhaustedProviders,
        retryAfter: result.retryAfter,
      });
      return;
    }

    const raw = cleanJsonOutput(result.text);

    let parsedTask: Record<string, string>;
    try {
      const parsed = JSON.parse(raw);
      parsedTask = Array.isArray(parsed) ? parsed[0] : parsed;
    } catch {
      console.error('[AI Draft Regen] Failed to parse model output:', raw.slice(0, 200));
      res.status(500).json({ error: 'AI returned unparseable content for task regeneration.' });
      return;
    }

    const today = new Date().toISOString().split('T')[0];
    const cleaned = reconcileRegeneratedTask(task, parsedTask, instruction || '', today);

    res.json({ 
      task: cleaned,
      providerUsed: result.providerUsed,
      modelUsed: result.modelUsed,
      fallbackTriggered: result.fallbackTriggered,
      fallbackReason: result.fallbackReason,
    });
  } catch (err) {
    next(err);
  }
}

export async function getAiDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const draft = await AiDraftState.findOne({ userId }).lean();
    if (!draft) {
      return res.json({ draft: null, clearedAt: null });
    }

    const hasData = Boolean(draft.rawText?.trim() || (Array.isArray(draft.drafts) && draft.drafts.length > 0));
    if (!hasData) {
      return res.json({
        draft: null,
        clearedAt: draft.clearedAt || draft.updatedAt || null,
      });
    }

    return res.json({
      draft: {
        rawText: draft.rawText,
        step: draft.step,
        drafts: draft.drafts,
        updatedAt: draft.updatedAt,
      },
      clearedAt: draft.clearedAt || null,
    });
  } catch (err) {
    next(err);
  }
}

export async function saveAiDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const { rawText = '', step = 'input', drafts = [] } = req.body;
    const hasData = Boolean(rawText.trim() || (Array.isArray(drafts) && drafts.length > 0));

    if (!hasData) {
      const now = new Date();
      const updated = await AiDraftState.findOneAndUpdate(
        { userId },
        {
          $set: {
            rawText: '',
            step: 'input',
            drafts: [],
            clearedAt: now,
          },
        },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );
      return res.json({ success: true, draft: null, clearedAt: updated.clearedAt });
    }

    const updated = await AiDraftState.findOneAndUpdate(
      { userId },
      {
        $set: {
          rawText,
          step: step === 'preview' ? 'preview' : 'input',
          drafts: Array.isArray(drafts) ? drafts : [],
          clearedAt: null,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    return res.json({
      success: true,
      draft: {
        rawText: updated.rawText,
        step: updated.step,
        drafts: updated.drafts,
        updatedAt: updated.updatedAt,
      },
      clearedAt: null,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteAiDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const now = new Date();
    await AiDraftState.findOneAndUpdate(
      { userId },
      {
        $set: {
          rawText: '',
          step: 'input',
          drafts: [],
          clearedAt: now,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ success: true, clearedAt: now });
  } catch (err) {
    next(err);
  }
}

export async function getManualDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const draft = await AiDraftState.findOne({ userId }).lean();
    if (!draft || !Array.isArray(draft.manualDrafts) || draft.manualDrafts.length === 0) {
      return res.json({ drafts: [] });
    }
    return res.json({ drafts: draft.manualDrafts });
  } catch (err) {
    next(err);
  }
}

export async function saveManualDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const { drafts = [] } = req.body;
    const hasData = Array.isArray(drafts) && drafts.length > 0;

    await AiDraftState.findOneAndUpdate(
      { userId },
      { $set: { manualDrafts: hasData ? drafts : [] } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    return res.json({ success: true, drafts: hasData ? drafts : [] });
  } catch (err) {
    next(err);
  }
}

export async function deleteManualDraftState(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    await AiDraftState.findOneAndUpdate(
      { userId },
      { $set: { manualDrafts: [] } }
    );
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

export async function getTaskInstruction(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const { taskId } = req.params;
    if (!taskId) {
      return res.json({ instruction: '' });
    }

    const state = await AiDraftState.findOne({ userId }).lean();
    const instructions: any = state?.taskInstructions || {};
    const instruction = typeof instructions?.get === 'function' 
      ? instructions.get(taskId) 
      : instructions[taskId] || '';

    return res.json({ instruction: typeof instruction === 'string' ? instruction : '' });
  } catch (err) {
    next(err);
  }
}

export async function saveTaskInstruction(req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req.headers['x-user-id'] as string) || 'default';
    const { taskId } = req.params;
    const { instruction = '' } = req.body;
    if (!taskId) {
      return res.status(400).json({ error: 'taskId is required' });
    }

    const clean = typeof instruction === 'string' ? instruction.trim() : '';
    const key = `taskInstructions.${taskId}`;

    if (!clean) {
      await AiDraftState.findOneAndUpdate(
        { userId },
        { $unset: { [key]: '' } },
        { upsert: true }
      );
      return res.json({ success: true, instruction: '' });
    }

    await AiDraftState.findOneAndUpdate(
      { userId },
      { $set: { [key]: clean } },
      { upsert: true }
    );
    return res.json({ success: true, instruction: clean });
  } catch (err) {
    next(err);
  }
}

export async function validateAiKey(req: Request, res: Response) {
  let detectedProvider: 'gemini' | 'groq' | 'grok' = 'gemini';
  try {
    const { apiKey, provider } = req.body as { apiKey?: string; provider?: string };
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      res.status(400).json({ valid: false, message: 'API key is required.' });
      return;
    }

    const key = apiKey.trim();
    detectedProvider = detectKeyProvider(key, provider);

    if (detectedProvider === 'gemini') {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({ apiKey: key });
      let verified = false;
      let lastErrMsg = '';

      for (const m of ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
        try {
          await ai.models.generateContent({
            model: m,
            contents: 'Say OK',
          });
          verified = true;
          res.json({ valid: true, provider: 'gemini', model: m });
          return;
        } catch (e: any) {
          lastErrMsg = e?.message || '';
          const msg = lastErrMsg.toLowerCase();
          if (e?.status === 400 && msg.includes('api key') || e?.status === 401 || e?.status === 403 || msg.includes('api_key_invalid')) {
            break;
          }
        }
      }

      if (!verified) {
        res.json({ valid: false, message: 'Invalid Google Gemini API key or quota exceeded.' });
        return;
      }
    }

    if (detectedProvider === 'groq') {
      const testRes = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (!testRes.ok) {
        res.json({ valid: false, message: 'Invalid Groq API key or unauthorized.' });
        return;
      }
      res.json({ valid: true, provider: 'groq' });
      return;
    }

    if (detectedProvider === 'grok') {
      const testRes = await fetch('https://api.x.ai/v1/models', {
        headers: { Authorization: `Bearer ${key}` },
      });
      if (!testRes.ok) {
        res.json({ valid: false, message: 'Invalid xAI Grok API key or unauthorized.' });
        return;
      }
      res.json({ valid: true, provider: 'grok' });
      return;
    }

    res.json({ valid: true, provider: detectedProvider });
  } catch (err: any) {
    const msg = (err?.message || '').toLowerCase();
    const isAuth =
      msg.includes('api_key_invalid') ||
      msg.includes('api key not valid') ||
      msg.includes('unauthenticated') ||
      err?.status === 400 ||
      err?.status === 401 ||
      err?.status === 403;
    const provName = detectedProvider === 'gemini' ? 'Google Gemini' : detectedProvider === 'groq' ? 'Groq' : 'xAI Grok';
    res.json({
      valid: false,
      message: isAuth ? `Invalid API key provided for ${provName}.` : (err?.message || `Failed to validate ${provName} key`),
    });
  }
}



