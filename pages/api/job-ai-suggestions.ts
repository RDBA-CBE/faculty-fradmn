import type { NextApiRequest, NextApiResponse } from "next";

export interface JobAiContext {
  jobRole?: string;
  category?: string;
  institution?: string;
  college?: string;
  departments?: string[];
  experience?: string;
  salary?: string;
  academicResponsibilities?: string[];
  numberOfOpenings?: string | number;
  immediateHiring?: boolean;
  additionalNotes?: string;
  prompt?: string;
  contactEmail?: string;
  regenerate?: boolean;
}

export interface JobAiSuggestion {
  id: string;
  title: string;
  summary: string;
  aboutTheRole: string;
  keyResponsibilities: string[];
  qualifications: string[];
}

export interface JobAiResponse {
  suggestions: JobAiSuggestion[];
  source: "gemini" | "openai" | "mistral" | "template";
  model?: string;
  warning?: string;
}

const cleanList = (items: any): string[] => {
  if (!Array.isArray(items)) {
    if (typeof items === "string") {
      return items
        .split(/\r?\n|•/)
        .map((line) => line.replace(/^[-*•\d.)\s]+/, "").trim())
        .filter(Boolean);
    }
    return [];
  }
  return items
    .map((item) =>
      typeof item === "string"
        ? item.replace(/^[-*•\s]+/, "").trim()
        : String(item?.content || item?.text || "").trim()
    )
    .filter(Boolean);
};

const normalizeSuggestions = (raw: any): JobAiSuggestion[] => {
  const list = Array.isArray(raw) ? raw : raw?.suggestions;
  if (!Array.isArray(list)) return [];

  return list
    .slice(0, 3)
    .map((item: any, index: number) => ({
      id: String(item?.id || `option-${index + 1}`),
      title: String(item?.title || "").trim(),
      summary: String(item?.summary || "").trim(),
      aboutTheRole: String(
        item?.aboutTheRole || item?.about_the_role || item?.description || ""
      ).trim(),
      keyResponsibilities: cleanList(
        item?.keyResponsibilities ||
          item?.key_responsibilities ||
          item?.responsibilities ||
          item?.highlights
      ),
      qualifications: cleanList(item?.qualifications || item?.eligibility),
    }))
    .filter(
      (item) =>
        item.aboutTheRole ||
        item.keyResponsibilities.length > 0 ||
        item.qualifications.length > 0
    );
};

const extractJsonFromText = (text: string): any => {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      return JSON.parse(fenceMatch[1].trim());
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("Model response did not contain valid JSON.");
  }
};

const buildPromptText = (ctx: JobAiContext): string => {
  const input = {
    jobRole: ctx.jobRole || "",
    category: ctx.category || "",
    institution: ctx.institution || "",
    college: ctx.college || "",
    departments: ctx.departments || [],
    experience: ctx.experience || "",
    salary: ctx.salary || "",
    academicResponsibilities: ctx.academicResponsibilities || [],
    numberOfOpenings: ctx.numberOfOpenings || "",
    immediateHiring: Boolean(ctx.immediateHiring),
    clientNotes: ctx.additionalNotes || "",
    prompt: ctx.prompt || "",
    regenerate: Boolean(ctx.regenerate),
  };

  return `You are writing job posting content for a faculty hiring form.
Use only the provided input. Do not invent salary, contact details, or facts that are not supported by the input.
Generate 3 different options.
Return ONLY valid JSON in this shape:
{"suggestions":[{"id":"option-1","title":"","summary":"","aboutTheRole":"","keyResponsibilities":[""],"qualifications":[""]}]}

INPUT:
${JSON.stringify(input, null, 2)}

Requirements:
- aboutTheRole, keyResponsibilities, and qualifications must be based on the input.
- If clientNotes is present, reflect those notes in all three sections.
- If regenerate is true, create entirely new options from this input only.`;
};

const callGemini = async (
  apiKey: string,
  promptText: string
): Promise<{ suggestions: JobAiSuggestion[]; model: string }> => {
  const preferredModels = process.env.GEMINI_MODEL
    ? [process.env.GEMINI_MODEL]
    : [
        "gemini-3.1-flash-lite",
        "gemini-3.1-flash-lite-preview",
        "gemini-3-flash-preview",
        "gemini-flash-latest",
      ];

  let lastError: Error | null = null;

  for (const model of preferredModels) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const generationConfig: Record<string, any> = {
        temperature: 0.5,
        maxOutputTokens: 1100,
        responseMimeType: "application/json",
      };
      if (model.startsWith("gemini-3")) {
        generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        lastError = new Error(
          `Gemini API error (${model}, ${res.status}): ${errText.slice(0, 200)}`
        );
        continue;
      }

      const data = await res.json();
      const content = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const parsed = extractJsonFromText(content);
      const suggestions = normalizeSuggestions(parsed);
      if (!suggestions.length) {
        lastError = new Error(`Gemini (${model}) returned no usable suggestions.`);
        continue;
      }
      return { suggestions, model };
    } catch (err: any) {
      lastError =
        err?.name === "AbortError"
          ? new Error(`Gemini (${model}) timed out after 8s`)
          : err;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  throw lastError || new Error("Gemini API failed for all configured models.");
};

const callOpenAI = async (
  apiKey: string,
  promptText: string
): Promise<{ suggestions: JobAiSuggestion[]; model: string }> => {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: promptText }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || "";
  const parsed = extractJsonFromText(content);
  const suggestions = normalizeSuggestions(parsed);
  if (!suggestions.length) {
    throw new Error("OpenAI returned no usable suggestions.");
  }
  return { suggestions, model };
};

const callMistral = async (
  apiKey: string,
  promptText: string
): Promise<{ suggestions: JobAiSuggestion[]; model: string }> => {
  const model = process.env.MISTRAL_MODEL || "mistral-small-latest";
  const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: promptText }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Mistral API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content || "";
  const parsed = extractJsonFromText(content);
  const suggestions = normalizeSuggestions(parsed);
  if (!suggestions.length) {
    throw new Error("Mistral returned no usable suggestions.");
  }
  return { suggestions, model };
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<JobAiResponse | { error: string }>
) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body: JobAiContext = req.body || {};
  const ctx: JobAiContext = {
    jobRole: typeof body.jobRole === "string" ? body.jobRole.trim() : "",
    category: typeof body.category === "string" ? body.category.trim() : "",
    institution: typeof body.institution === "string" ? body.institution.trim() : "",
    college: typeof body.college === "string" ? body.college.trim() : "",
    departments: Array.isArray(body.departments)
      ? body.departments.map((d) => String(d).trim()).filter(Boolean)
      : [],
    experience: typeof body.experience === "string" ? body.experience.trim() : "",
    salary: typeof body.salary === "string" ? body.salary.trim() : "",
    academicResponsibilities: Array.isArray(body.academicResponsibilities)
      ? body.academicResponsibilities.map((r) => String(r).trim()).filter(Boolean)
      : [],
    numberOfOpenings: body.numberOfOpenings,
    immediateHiring: Boolean(body.immediateHiring),
    additionalNotes:
      typeof body.additionalNotes === "string" ? body.additionalNotes.trim() : "",
    prompt: typeof body.prompt === "string" ? body.prompt.trim() : "",
    contactEmail:
      typeof body.contactEmail === "string" ? body.contactEmail.trim() : "",
    regenerate: Boolean(body.regenerate),
  };

  const hasMinimumInput =
    ctx.jobRole ||
    ctx.prompt ||
    ctx.departments?.length ||
    ctx.category ||
    ctx.college ||
    ctx.additionalNotes;

  if (!hasMinimumInput) {
    return res.status(400).json({
      error: "Please enter at least a Job Role, Department, Category, or short notes before generating suggestions.",
    });
  }

  const promptText = buildPromptText(ctx);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const mistralKey = process.env.MISTRAL_API_KEY?.trim();

  if (!geminiKey && !openaiKey && !mistralKey) {
    return res.status(500).json({
      error: "AI provider is not configured. Please try again later.",
    });
  }

  const errors: string[] = [];

  if (geminiKey) {
    try {
      const { suggestions, model } = await callGemini(geminiKey, promptText);
      return res.status(200).json({ suggestions, source: "gemini", model });
    } catch (error: any) {
      errors.push(error?.message || "Gemini request failed.");
    }
  }

  if (openaiKey) {
    try {
      const { suggestions, model } = await callOpenAI(openaiKey, promptText);
      return res.status(200).json({ suggestions, source: "openai", model });
    } catch (error: any) {
      errors.push(error?.message || "OpenAI request failed.");
    }
  }

  if (mistralKey) {
    try {
      const { suggestions, model } = await callMistral(mistralKey, promptText);
      return res.status(200).json({ suggestions, source: "mistral", model });
    } catch (error: any) {
      errors.push(error?.message || "Mistral request failed.");
    }
  }

  console.error("AI suggestion providers failed:", errors.join(" | "));
  return res.status(502).json({
    error: "Unable to generate AI suggestions. Please try again.",
  });
}
