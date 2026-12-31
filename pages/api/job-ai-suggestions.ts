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

const formatDeptList = (departments: string[]): string => {
  if (!departments.length) return "the respective department";
  if (departments.length === 1) return departments[0];
  if (departments.length === 2) return `${departments[0]} and ${departments[1]}`;
  return `${departments.slice(0, -1).join(", ")}, and ${departments[departments.length - 1]}`;
};

const parseNotesLines = (notes?: string): string[] => {
  if (!notes) return [];
  return notes
    .split(/\r?\n|[;|]+/)
    .map((line) => line.replace(/^[-*•▸►▶\d.)\s]+/, "").trim())
    .filter((line) => line.length >= 3);
};

const isNonQualificationNoise = (line: string): boolean => {
  const normalized = line.trim().toLowerCase();
  if (!normalized) return true;
  if (/^immediate\s+(hiring|joining|vacancy|joiner)\b/.test(normalized)) {
    return true;
  }
  if (/^\d+\s*(openings?|vacanc(y|ies))\b/.test(normalized)) {
    return true;
  }
  if (/^(salary|pay\s*scale|ctc)\s*[:\-]/i.test(normalized)) {
    return true;
  }
  return false;
};

const normalizeSuggestions = (raw: any): JobAiSuggestion[] => {
  const list = Array.isArray(raw) ? raw : raw?.suggestions;
  if (!Array.isArray(list)) return [];

  return list
    .slice(0, 3)
    .map((item: any, index: number) => ({
      id: String(item?.id || `option-${index + 1}`),
      title: String(item?.title || `Option ${index + 1}`).trim(),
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
      qualifications: cleanList(
        item?.qualifications || item?.eligibility
      ).filter((line) => !isNonQualificationNoise(line)),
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
    // Strip markdown code fences if present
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
  const fields = [
    ctx.jobRole && `Role: ${ctx.jobRole}`,
    ctx.category && `Category: ${ctx.category}`,
    ctx.institution && `Institution: ${ctx.institution}`,
    ctx.college && `College: ${ctx.college}`,
    ctx.departments?.length && `Dept: ${ctx.departments.join(", ")}`,
    ctx.experience && `Exp: ${ctx.experience}`,
    ctx.salary && `Salary: ${ctx.salary}`,
    ctx.numberOfOpenings && `Openings: ${ctx.numberOfOpenings}`,
    ctx.immediateHiring && `Urgency: Immediate Hiring`,
    ctx.academicResponsibilities?.length &&
      `Extra Duties: ${ctx.academicResponsibilities.join(", ")}`,
    ctx.additionalNotes && `Client Notes: ${ctx.additionalNotes}`,
    ctx.prompt && `Context: ${ctx.prompt}`,
  ].filter(Boolean);

  return `Generate 3 concise Indian college job posting options (AICTE/UGC style) in JSON.
INPUT: ${fields.join(" | ")}
Return ONLY valid JSON:
{"suggestions":[{"id":"option-1","title":"Standard Academic","summary":"4-6 words","aboutTheRole":"1 crisp paragraph (45-65 words)","keyResponsibilities":["5 concise plain bullets (max 12 words each)"],"qualifications":["4 concise plain bullets (max 12 words each)"]}]}
Styles: 1) Standard Academic 2) Research Focused 3) Student-Centric.
Rules:
- Put urgency/immediate hiring/openings ONLY in aboutTheRole; NEVER put "Immediate Hiring", salary, or openings count in qualifications.
- In qualifications, name exact Indian degrees for the dept/category (e.g., B.E./B.Tech & M.E./M.Tech for Engineering, M.Sc./M.A. for Science/Humanities) and Ph.D./NET/SET rules (Ph.D. mandatory for Associate Professor or Professor). Avoid vague filler like "Strong commitment to...".
- In keyResponsibilities, include research/publications/project guidance if role includes Associate Professor or Professor.
- Include every Client Note verbatim in qualifications. Include any Extra Duties in keyResponsibilities. Do not invent fake salary/contact info.${
    ctx.regenerate
      ? "\n- This is a regeneration. Create entirely new options from the job details and Client Notes only. Do not copy, rewrite, continue, or reuse any previous suggestion or existing job content."
      : ""
  }`;
};

const inferDegreeGuidance = (
  departments: string[],
  category: string,
  role: string,
  notesText: string
): string[] => {
  const combined = `${departments.join(" ")} ${category} ${notesText}`.toLowerCase();
  const roleLower = role.toLowerCase();
  const items: string[] = [];

  const mentionsPhdOnly =
    /ph\.?\s*d\.?\s*(completed|only|mandatory|must|required)/i.test(notesText);
  const mentionsPhd = /ph\.?\s*d/i.test(notesText);
  const mentionsAicte = /aicte/i.test(notesText);
  const mentionsUgc = /ugc/i.test(notesText);

  if (departments.length > 0) {
    const deptText = formatDeptList(departments);
    if (combined.includes("math") && combined.includes("english")) {
      items.push(
        "Master's Degree (M.Sc. in Mathematics / M.A. in English) with First Class or equivalent grade from a recognized university."
      );
    } else if (combined.includes("english")) {
      items.push(
        "Master's Degree (M.A. in English) with First Class or equivalent grade from a recognized university."
      );
    } else if (combined.includes("math")) {
      items.push(
        "Master's Degree (M.Sc. in Mathematics) with First Class or equivalent grade from a recognized university."
      );
    } else if (combined.includes("engineering") || combined.includes("tech") || combined.includes("cse") || combined.includes("ece") || combined.includes("mech") || combined.includes("civil")) {
      items.push(
        `B.E./B.Tech. and M.E./M.Tech. (or relevant Master's degree) in ${deptText} or allied discipline with First Class or equivalent.`
      );
    } else {
      items.push(
        `Postgraduate degree in ${deptText} (or a closely related discipline) with strong academic record from a recognized university.`
      );
    }
  } else if (category) {
    items.push(
      `Relevant Master's degree in ${category} or an allied discipline with First Class or equivalent from a recognized university.`
    );
  } else {
    items.push(
      "Relevant Postgraduate degree in the concerned discipline with First Class or equivalent from a recognized university."
    );
  }

  if (!mentionsPhd) {
    if (roleLower.includes("professor") && !roleLower.includes("assistant")) {
      items.push(
        "Ph.D. in the relevant discipline is mandatory with a strong record of peer-reviewed publications and academic leadership."
      );
    } else if (mentionsAicte || mentionsUgc) {
      items.push(
        "Ph.D. completed or pursuing in the relevant discipline, or NET/SET/SLET qualification as applicable."
      );
    } else {
      items.push(
        "Ph.D. in the relevant discipline / NET / SET qualification will be a strong advantage."
      );
    }
  } else if (mentionsPhdOnly) {
    items.push(
      "Doctoral degree (Ph.D.) must be formally awarded prior to joining; provisional/submitted status may not be considered."
    );
  }

  return items;
};

const generateTemplateSuggestions = (ctx: JobAiContext): JobAiSuggestion[] => {
  const role = (ctx.jobRole || ctx.prompt || "Assistant Professor").trim();
  const institution = (ctx.institution || "our institution").trim();
  const college = (ctx.college || "").trim();
  const category = (ctx.category || "").trim();
  const departments = (ctx.departments || []).map((d) => d.trim()).filter(Boolean);
  const deptText = formatDeptList(departments);
  const experience = (ctx.experience || "").trim();
  const academicResps = (ctx.academicResponsibilities || [])
    .map((r) => r.trim())
    .filter(Boolean);
  const notesLines = parseNotesLines(ctx.additionalNotes);
  const notesLower = (ctx.additionalNotes || "").toLowerCase();

  const orgPhrase = college
    ? `${college} at ${institution}`
    : institution;
  const streamPhrase = category ? ` (${category})` : "";
  const openingsNote =
    ctx.numberOfOpenings && Number(ctx.numberOfOpenings) > 0
      ? ` We are currently inviting applications for ${ctx.numberOfOpenings} ${
          Number(ctx.numberOfOpenings) === 1 ? "opening" : "openings"
        }${ctx.immediateHiring ? " for immediate joining" : ""}.`
      : ctx.immediateHiring
      ? " Candidates available for immediate joining will be given preference."
      : "";

  const extraAcadLines = academicResps.map(
    (r) => `Take active ownership of ${r} and coordinate related departmental initiatives.`
  );

  const degreeLines = inferDegreeGuidance(departments, category, role, ctx.additionalNotes || "");

  const normLine =
    notesLower.includes("aicte") || notesLower.includes("ugc")
      ? null
      : "Eligibility, pay scale, and service conditions as per AICTE / UGC / institutional norms.";

  const experienceLine = experience
    ? `Relevant academic teaching or research experience aligned with ${experience}.`
    : "Demonstrated teaching aptitude with strong subject knowledge and communication skills.";

  const baseQualifications = [
    ...notesLines,
    ...degreeLines,
    experienceLine,
    ...(normLine ? [normLine] : []),
    "Excellent written and verbal English communication skills with a commitment to academic integrity.",
  ];

  // Deduplicate loosely by lowercase string
  const dedupe = (arr: string[]) => {
    const seen = new Set<string>();
    return arr.filter((line) => {
      const key = line.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  return [
    {
      id: "option-1",
      title: "Standard Academic",
      summary: "Formal, AICTE/UGC norms aligned",
      aboutTheRole: `${orgPhrase} invites dedicated and qualified academicians to join as ${role} in the ${
        departments.length ? `Department of ${deptText}` : "department"
      }${streamPhrase}.${openingsNote}\n\nThe selected candidate will deliver high-quality undergraduate and postgraduate instruction, uphold institutional academic standards, guide students toward academic excellence, and contribute constructively to curriculum development and departmental growth.`,
      keyResponsibilities: dedupe([
        `Plan and deliver engaging lectures, tutorials, and practical sessions in ${deptText} in accordance with the approved syllabus.`,
        "Prepare comprehensive lesson plans, course files, lecture notes, and continuous internal assessment materials.",
        "Evaluate student assignments, examinations, and project work accurately and provide timely, constructive feedback.",
        "Mentor and counsel students on academic performance, career readiness, and ethical conduct.",
        "Actively participate in departmental meetings, Board of Studies reviews, and curriculum enhancement activities.",
        "Maintain proper academic documentation required for AICTE, NAAC, NBA, and university audits.",
        ...extraAcadLines,
        "Contribute to co-curricular activities, student clubs, workshops, and institutional events.",
      ]),
      qualifications: dedupe(baseQualifications),
    },
    {
      id: "option-2",
      title: "Research & Innovation Focused",
      summary: "Publications, funded projects & FDP",
      aboutTheRole: `${orgPhrase} is seeking a research-driven ${role} for ${
        departments.length ? `the Department of ${deptText}` : "the academic team"
      }${streamPhrase} who blends strong classroom pedagogy with scholarly excellence.${openingsNote}\n\nYou will play a key role in strengthening the department's research footprint through high-impact publications, collaborative projects, and mentorship of emerging scholars while delivering rigorous academic instruction.`,
      keyResponsibilities: dedupe([
        `Teach core and elective courses in ${deptText}, integrating contemporary research developments into classroom learning.`,
        "Publish original research articles regularly in peer-reviewed, Scopus/WoS/UGC-CARE indexed journals and conferences.",
        "Develop and submit research grant proposals to national and international funding agencies (DST, AICTE, ICSSR, etc.).",
        "Guide student research projects, dissertations, and interdisciplinary innovation initiatives.",
        "Organize and attend Faculty Development Programs (FDPs), seminars, symposiums, and international conferences.",
        "Support patent filings, consultancy projects, and industry-academia collaborative research activities.",
        ...extraAcadLines,
        "Assist in accreditation documentation (NAAC/NIRF/NBA) with emphasis on research metrics and outcomes.",
      ]),
      qualifications: dedupe([
        ...notesLines,
        ...degreeLines,
        "Proven track record of research publications in Scopus / Web of Science / UGC-CARE indexed journals.",
        experienceLine,
        "Experience in writing grant proposals, mentoring student research, or participating in FDPs is preferred.",
        "Strong analytical, academic writing, and collaborative presentation skills.",
      ]),
    },
    {
      id: "option-3",
      title: "Student-Centric & Modern",
      summary: "Outcome-based education & digital pedagogy",
      aboutTheRole: `Join ${orgPhrase} as a passionate ${role} in ${
        departments.length ? `${deptText}` : "our growing faculty team"
      }${streamPhrase} and help shape the next generation of graduates.${openingsNote}\n\nWe value educators who create interactive, inclusive learning environments using Outcome-Based Education (OBE), modern digital tools, and personalized mentoring to prepare students for both higher studies and global careers.`,
      keyResponsibilities: dedupe([
        `Deliver interactive, student-centered classes in ${deptText} leveraging digital pedagogy, LMS platforms, and blended learning.`,
        "Design course outcomes (COs), program outcome (PO) mappings, and innovative assessment rubrics aligned with OBE.",
        "Provide individualized mentoring, remedial coaching, and skill-building support to enhance student retention and success.",
        "Incorporate case studies, experiential learning, and real-world applications to deepen conceptual understanding.",
        "Encourage student participation in hackathons, competitions, certifications, and community outreach initiatives.",
        "Collaborate with peer faculty across disciplines to enrich the academic ecosystem and campus culture.",
        ...extraAcadLines,
        "Continuously gather student feedback and refine teaching strategies for measurable learning impact.",
      ]),
      qualifications: dedupe([
        ...notesLines,
        ...degreeLines,
        experienceLine,
        "Familiarity with Outcome-Based Education (OBE), LMS platforms, and modern digital teaching tools.",
        "Strong interpersonal, mentoring, and classroom facilitation skills.",
        "Commitment to continuous learning, student well-being, and holistic academic development.",
      ]),
    },
  ];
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
      messages: [
        {
          role: "system",
          content: "You generate structured JSON job posting suggestions for Indian higher education HR teams.",
        },
        { role: "user", content: promptText },
      ],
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
      messages: [
        {
          role: "system",
          content: "You generate structured JSON job posting suggestions for Indian higher education HR teams.",
        },
        { role: "user", content: promptText },
      ],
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

  try {
    if (geminiKey) {
      const { suggestions, model } = await callGemini(geminiKey, promptText);
      return res.status(200).json({ suggestions, source: "gemini", model });
    }
    if (openaiKey) {
      const { suggestions, model } = await callOpenAI(openaiKey, promptText);
      return res.status(200).json({ suggestions, source: "openai", model });
    }
    if (mistralKey) {
      const { suggestions, model } = await callMistral(mistralKey, promptText);
      return res.status(200).json({ suggestions, source: "mistral", model });
    }
  } catch (error: any) {
    console.error("AI suggestion provider failed, using smart template fallback:", error?.message);
    return res.status(200).json({
      suggestions: generateTemplateSuggestions(ctx),
      source: "template",
      warning: `Live AI provider failed (${error?.message || "unknown error"}). Showing smart template suggestions instead.`,
    });
  }

  return res.status(200).json({
    suggestions: generateTemplateSuggestions(ctx),
    source: "template",
  });
}
