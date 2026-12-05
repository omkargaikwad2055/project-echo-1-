import { GoogleGenAI, Type } from '@google/genai';

const GEMINI_MODEL = 'gemini-4-hydrogen';
const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

export function hasConfiguredGeminiKey(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key.length > 10);
}

function createClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function synthesizeAskEchoWithGemini(params: {
  question: string;
  citations: Array<{ title: string; project_name: string | null; quoted_passage: string }>;
}): Promise<string> {
  const ai = createClient();
  const contextBlock = params.citations
    .map(
      (c, i) =>
        `[${i + 1}] Title: ${c.title} (Project/Area: ${c.project_name || 'General'})\nExcerpt: ${c.quoted_passage}`
    )
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Question: ${params.question}\n\nPermitted Organizational Memory Sources:\n${contextBlock}`,
    config: {
      systemInstruction:
        'You are NeXus, an Organizational Memory & Operations Assistant. Answer strictly using ONLY the provided Permitted Organizational Memory Sources. Cite sources inline as [1], [2], etc. Never speculate beyond the provided excerpts or invent prices, dates, or names. Keep your synthesis clear and concise (3-6 sentences), surfacing exact supplier prices, purchase history, customer context, operating steps, or decision rationale with dates whenever present in the sources.',
    },
  });

  return (response.text || '').trim();
}

export async function enhancePremortemSummariesWithGemini(params: {
  title: string;
  proposalText: string;
  similarityBand: string;
  evidenceSummary: string;
}): Promise<{
  historian: string;
  skeptic: string;
  advocate: string;
  assumption_auditor: string;
  missing_voice: string;
} | null> {
  const ai = createClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Proposal Title: ${params.title}\nProposal:\n${params.proposalText}\nSimilarity Assessment: ${params.similarityBand}\n\nPermitted Historical Evidence:\n${params.evidenceSummary}`,
    config: {
      systemInstruction:
        'You are conducting an Organizational Premortem strictly grounded in the provided Permitted Historical Evidence. Return valid JSON with exactly five string keys: historian, skeptic, advocate, assumption_auditor, missing_voice. Each value must be 1-2 concrete sentences referencing only the provided records.',
      responseMimeType: 'application/json',
    },
  });

  const text = (response.text || '').trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (
      typeof parsed.historian === 'string' &&
      typeof parsed.skeptic === 'string' &&
      typeof parsed.advocate === 'string' &&
      typeof parsed.assumption_auditor === 'string' &&
      typeof parsed.missing_voice === 'string'
    ) {
      return {
        historian: parsed.historian,
        skeptic: parsed.skeptic,
        advocate: parsed.advocate,
        assumption_auditor: parsed.assumption_auditor,
        missing_voice: parsed.missing_voice,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function transcribeAudioWithGemini(params: {
  base64Audio: string;
  mimeType: string;
}): Promise<string> {
  const ai = createClient();
  const audioPart = {
    inlineData: {
      mimeType: params.mimeType,
      data: params.base64Audio,
    },
  };

  const response = await ai.models.generateContent({
    model: GEMINI_TRANSCRIBE_MODEL,
    contents: {
      parts: [
        audioPart,
        {
          text: 'Transcribe this spoken business voice note accurately into clean plain text without adding commentary or timestamps.',
        },
      ],
    },
  });

  return (response.text || '').trim();
}

export interface ExtractedVoiceNoteData {
  title: string;
  category: 'Supplier & Pricing' | 'Customer Context' | 'Operations & Workflow' | 'Inventory' | 'General';
  summary: string;
  keyContext: string;
  entities: Array<{ type: string; value: string }>;
  suggestedTask: {
    shouldCreate: boolean;
    title: string;
    detail: string;
    dueLabel: string;
    priority: 'Low' | 'Medium' | 'High';
  };
}

export async function extractVoiceNoteMemoryWithGemini(
  transcript: string
): Promise<ExtractedVoiceNoteData> {
  const ai = createClient();
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: `Spoken business note transcript:\n"""\n${transcript}\n"""`,
    config: {
      systemInstruction:
        'You extract structured business memory from a spoken voice note by a small business owner or employee. Identify the concise title, category, summary, key business context (such as supplier price change, customer preference, or workflow tip), concrete entities (supplier, customer, product, price, date, equipment), and whether an actionable reminder/task was requested or implied. Never invent facts outside the transcript.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Concise 4-8 word title for this business memory.' },
          category: {
            type: Type.STRING,
            description: 'One of: Supplier & Pricing, Customer Context, Operations & Workflow, Inventory, General',
          },
          summary: { type: Type.STRING, description: '1-2 sentence plain-language business memory summary.' },
          keyContext: {
            type: Type.STRING,
            description: 'Specific operational context such as supplier & price change, customer requirement, or workflow note.',
          },
          entities: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING, description: 'Entity label e.g. Supplier, Customer, Item, Price Change, Date' },
                value: { type: Type.STRING, description: 'Exact extracted value from the transcript.' },
              },
            },
          },
          suggestedTask: {
            type: Type.OBJECT,
            properties: {
              shouldCreate: { type: Type.BOOLEAN, description: 'True if the note mentions a follow-up action, reminder, or search task.' },
              title: { type: Type.STRING, description: 'Short actionable task title.' },
              detail: { type: Type.STRING, description: 'Brief context for the reminder.' },
              dueLabel: { type: Type.STRING, description: 'Timeframe mentioned in note, e.g. Before next month, This week, Upcoming.' },
              priority: { type: Type.STRING, description: 'Low, Medium, or High' },
            },
          },
        },
      },
    },
  });

  const raw = (response.text || '').trim();
  const parsed = JSON.parse(raw) as Partial<ExtractedVoiceNoteData>;

  const validCategories = new Set([
    'Supplier & Pricing',
    'Customer Context',
    'Operations & Workflow',
    'Inventory',
    'General',
  ]);
  const category =
    parsed.category && validCategories.has(parsed.category)
      ? parsed.category
      : 'General';

  const validPriorities = new Set(['Low', 'Medium', 'High']);
  const priority =
    parsed.suggestedTask?.priority && validPriorities.has(parsed.suggestedTask.priority)
      ? parsed.suggestedTask.priority
      : 'Medium';

  return {
    title: (parsed.title || 'Voice Memory Note').trim(),
    category,
    summary: (parsed.summary || transcript.slice(0, 180)).trim(),
    keyContext: (parsed.keyContext || 'Captured from voice note').trim(),
    entities: Array.isArray(parsed.entities)
      ? parsed.entities
          .filter((e) => e && typeof e.type === 'string' && typeof e.value === 'string')
          .slice(0, 8)
      : [],
    suggestedTask: {
      shouldCreate: Boolean(parsed.suggestedTask?.shouldCreate),
      title: (parsed.suggestedTask?.title || '').trim(),
      detail: (parsed.suggestedTask?.detail || '').trim(),
      dueLabel: (parsed.suggestedTask?.dueLabel || 'Upcoming').trim(),
      priority,
    },
  };
}
