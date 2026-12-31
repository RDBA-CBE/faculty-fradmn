import React, { useCallback, useEffect, useRef, useState } from "react";
import Modal from "@/components/modal/modal.component";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  GraduationCap,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import type {
  JobAiContext,
  JobAiResponse,
  JobAiSuggestion,
} from "@/pages/api/job-ai-suggestions";
import JobEditorJs, {
  buildListEditorData,
  countEditorItems,
  extractEditorListItems,
  JobEditorJsHandle,
} from "./JobEditorJs";

export interface AppliedJobAiSections {
  includeAbout: boolean;
  includeResponsibilities: boolean;
  includeQualifications: boolean;
  aboutTheRole: string;
  keyResponsibilities: string[];
  qualifications: string[];
  keyResponsibilitiesData?: any;
  qualificationsData?: any;
  selectedOptionTitle?: string;
}

export interface ExistingJobContent {
  about?: string;
  responsibilitiesData?: any;
  qualificationsData?: any;
}

interface JobAiSuggestionModalProps {
  open: boolean;
  close: () => void;
  context: JobAiContext;
  initialNotes?: string;
  mode?: "create" | "update";
  persistKey?: string;
  existingContent?: ExistingJobContent;
  onApply: (sections: AppliedJobAiSections) => void;
}

const JOB_AI_STORAGE_PREFIX = "faculty-job-ai:";

type PersistedJobAiState = {
  suggestions: JobAiSuggestion[];
  notes: string;
  source: JobAiResponse["source"] | null;
  warning: string;
  selectedAboutIdx: number;
  selectedRespIdx: number;
  selectedQualIdx: number;
  draftAbout: string;
  respEditorData: any;
  qualEditorData: any;
  hasGeneratedOnce: boolean;
  hasRegeneratedOnce?: boolean;
  regenerateCount?: number;
};

const MAX_REGENERATE_COUNT = 2;

const getSavedRegenerateCount = (saved: PersistedJobAiState) => {
  if (typeof saved.regenerateCount === "number") {
    return Math.max(0, saved.regenerateCount);
  }
  return saved.hasRegeneratedOnce ? 1 : 0;
};

const getJobAiStorageKey = (persistKey?: string) =>
  persistKey ? `${JOB_AI_STORAGE_PREFIX}${persistKey}` : "";

export const clearJobAiSession = (persistKey?: string) => {
  if (typeof window === "undefined" || !persistKey) return;
  try {
    localStorage.removeItem(getJobAiStorageKey(persistKey));
  } catch {
    // ignore storage errors
  }
};

const readJobAiSession = (persistKey?: string): PersistedJobAiState | null => {
  if (typeof window === "undefined" || !persistKey) return null;
  try {
    const raw = localStorage.getItem(getJobAiStorageKey(persistKey));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved?.hasGeneratedOnce || !Array.isArray(saved?.suggestions) || !saved.suggestions.length) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
};

const writeJobAiSession = (persistKey: string | undefined, state: PersistedJobAiState) => {
  if (typeof window === "undefined" || !persistKey) return;
  try {
    localStorage.setItem(getJobAiStorageKey(persistKey), JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
};

const getNonEmptyBlocks = (data: any): any[] => {
  const blocks = data?.blocks;
  if (!Array.isArray(blocks)) return [];
  return blocks.filter((block: any) => {
    if (block?.type === "list" && Array.isArray(block?.data?.items)) {
      return block.data.items.some((item: any) =>
        String(typeof item === "string" ? item : item?.content || "")
          .replace(/<[^>]*>/g, "")
          .trim()
      );
    }
    if (block?.data?.text) {
      return Boolean(String(block.data.text).replace(/<[^>]*>/g, "").trim());
    }
    if (block?.type === "table") {
      return Array.isArray(block?.data?.content) && block.data.content.length > 0;
    }
    return false;
  });
};

const blocksToPlainText = (blocks: any[]): string =>
  blocks
    .map((block: any) => {
      if (block?.type === "list" && Array.isArray(block?.data?.items)) {
        return block.data.items
          .map((item: any) =>
            String(typeof item === "string" ? item : item?.content || "")
              .replace(/<br\s*\/?>/gi, "\n")
              .replace(/<[^>]*>/g, "")
              .trim()
          )
          .filter(Boolean)
          .map((line: string) => `• ${line}`)
          .join("\n");
      }
      if (block?.data?.text) {
        return String(block.data.text)
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]*>/g, "")
          .trim();
      }
      if (block?.type === "table" && Array.isArray(block?.data?.content)) {
        return block.data.content
          .map((row: any[]) =>
            row
              .map((cell) => String(cell || "").replace(/<[^>]*>/g, "").trim())
              .join(" | ")
          )
          .join("\n");
      }
      return "";
    })
    .filter(Boolean)
    .join("\n\n");

function ExistingContentBox({
  tab,
  aboutText,
  blocks,
}: {
  tab: TabKey;
  aboutText: string;
  blocks: any[];
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = tab === "about" ? aboutText.trim() : blocksToPlainText(blocks);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
  };

  return (
    <div className="mb-4 shrink-0 overflow-hidden rounded-xl border border-gray-200 bg-gray-50/90">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-100/80 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-800">
            Current Content
          </span>
          <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-gray-500 ring-1 ring-gray-200">
            Read-only
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700 transition hover:border-[#243f90] hover:text-[#243f90]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="max-h-[140px] select-text overflow-y-auto px-4 py-3 text-sm leading-relaxed text-gray-700">
        {tab === "about" ? (
          <p className="whitespace-pre-wrap">{aboutText}</p>
        ) : (
          <div className="space-y-2">
            {blocks.map((block: any, idx: number) => {
              if (block?.type === "header") {
                return (
                  <p key={idx} className="font-semibold text-gray-900">
                    <span
                      dangerouslySetInnerHTML={{
                        __html: String(block?.data?.text || ""),
                      }}
                    />
                  </p>
                );
              }
              if (block?.type === "list" && Array.isArray(block?.data?.items)) {
                const ListTag =
                  block?.data?.style === "ordered" ? "ol" : "ul";
                return (
                  <ListTag
                    key={idx}
                    className={`space-y-1 pl-5 ${
                      ListTag === "ol" ? "list-decimal" : "list-disc"
                    }`}
                  >
                    {block.data.items.map((item: any, i: number) => (
                      <li
                        key={i}
                        dangerouslySetInnerHTML={{
                          __html:
                            typeof item === "string"
                              ? item
                              : String(item?.content || ""),
                        }}
                      />
                    ))}
                  </ListTag>
                );
              }
              if (block?.type === "table" && Array.isArray(block?.data?.content)) {
                return (
                  <div key={idx} className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <tbody>
                        {block.data.content.map((row: any[], rIdx: number) => (
                          <tr key={rIdx}>
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="border border-gray-300 px-2 py-1"
                                dangerouslySetInnerHTML={{
                                  __html: String(cell || ""),
                                }}
                              />
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }
              return (
                <p
                  key={idx}
                  dangerouslySetInnerHTML={{
                    __html: String(block?.data?.text || ""),
                  }}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

type TabKey = "about" | "responsibilities" | "qualifications";

const TABS: Array<{ key: TabKey; label: string; shortLabel: string }> = [
  { key: "about", label: "About the Role", shortLabel: "About" },
  {
    key: "responsibilities",
    label: "Key Responsibilities",
    shortLabel: "Responsibilities",
  },
  {
    key: "qualifications",
    label: "Qualifications",
    shortLabel: "Qualifications",
  },
];

const SOURCE_LABEL: Record<JobAiResponse["source"], string> = {
  gemini: "Gemini AI",
  openai: "OpenAI",
  mistral: "Mistral AI",
  template: "Smart Templates",
};

export default function JobAiSuggestionModal({
  open,
  close,
  context,
  initialNotes = "",
  mode = "create",
  persistKey,
  existingContent,
  onApply,
}: JobAiSuggestionModalProps) {
  const isUpdateMode = mode === "update";
  const [activeTab, setActiveTab] = useState<TabKey>("about");
  const [notes, setNotes] = useState("");
  const [showNotesInput, setShowNotesInput] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [source, setSource] = useState<JobAiResponse["source"] | null>(null);
  const [suggestions, setSuggestions] = useState<JobAiSuggestion[]>([]);

  // Per-tab selected suggestion index
  const [selectedAboutIdx, setSelectedAboutIdx] = useState(0);
  const [selectedRespIdx, setSelectedRespIdx] = useState(0);
  const [selectedQualIdx, setSelectedQualIdx] = useState(0);

  // Editable state for About + live Editor.js data for Responsibilities & Qualifications
  const [draftAbout, setDraftAbout] = useState("");
  const [respEditorData, setRespEditorData] = useState<any>(null);
  const [qualEditorData, setQualEditorData] = useState<any>(null);

  const respEditorRef = useRef<JobEditorJsHandle | null>(null);
  const qualEditorRef = useRef<JobEditorJsHandle | null>(null);

  // Once generated for this job session, never auto-regenerate unless HR clicks Regenerate
  const hasGeneratedOnceRef = useRef<boolean>(false);
  const regenerateCountRef = useRef<number>(0);
  const [regenerateCount, setRegenerateCount] = useState(0);

  const persistCurrentSession = (overrides: Partial<PersistedJobAiState> = {}) => {
    if (!persistKey || !hasGeneratedOnceRef.current) return;
    const nextSuggestions = overrides.suggestions ?? suggestions;
    if (!nextSuggestions.length) return;
    writeJobAiSession(persistKey, {
      suggestions: nextSuggestions,
      notes: overrides.notes ?? notes,
      source: overrides.source ?? source,
      warning: overrides.warning ?? warning,
      selectedAboutIdx: overrides.selectedAboutIdx ?? selectedAboutIdx,
      selectedRespIdx: overrides.selectedRespIdx ?? selectedRespIdx,
      selectedQualIdx: overrides.selectedQualIdx ?? selectedQualIdx,
      draftAbout: overrides.draftAbout ?? draftAbout,
      respEditorData: overrides.respEditorData ?? respEditorData,
      qualEditorData: overrides.qualEditorData ?? qualEditorData,
      hasGeneratedOnce: true,
      regenerateCount: overrides.regenerateCount ?? regenerateCountRef.current,
      hasRegeneratedOnce:
        (overrides.regenerateCount ?? regenerateCountRef.current) >=
        MAX_REGENERATE_COUNT,
    });
  };

  const restorePersistedSession = () => {
    const saved = readJobAiSession(persistKey);
    if (!saved) return false;
    setSuggestions(saved.suggestions);
    setNotes(saved.notes || "");
    setSource(saved.source || null);
    setWarning(saved.warning || "");
    setSelectedAboutIdx(saved.selectedAboutIdx || 0);
    setSelectedRespIdx(saved.selectedRespIdx || 0);
    setSelectedQualIdx(saved.selectedQualIdx || 0);
    setDraftAbout(saved.draftAbout || "");
    setRespEditorData(saved.respEditorData || null);
    setQualEditorData(saved.qualEditorData || null);
    hasGeneratedOnceRef.current = true;
    const savedCount = getSavedRegenerateCount(saved);
    regenerateCountRef.current = savedCount;
    setRegenerateCount(savedCount);
    return true;
  };

  const loadSuggestionsIntoTabs = (list: JobAiSuggestion[]) => {
    const first = list[0];
    if (!first) return;
    const nextAbout = first.aboutTheRole || "";
    const nextRespData = buildListEditorData(first.keyResponsibilities || []);
    const nextQualData = buildListEditorData(first.qualifications || []);

    setSelectedAboutIdx(0);
    setSelectedRespIdx(0);
    setSelectedQualIdx(0);
    setDraftAbout(nextAbout);
    setRespEditorData(nextRespData);
    setQualEditorData(nextQualData);

    // If editors are already mounted (e.g. after Regenerate), push new data directly
    respEditorRef.current?.setData(nextRespData);
    qualEditorRef.current?.setData(nextQualData);
  };

  const generate = useCallback(
    async (customNotes?: string, regenerate = false) => {
      const notesToSend = (customNotes ?? notes).trim();
      if (regenerate && !notesToSend) {
        setError("Enter client notes before regenerating.");
        return;
      }
      // 2-time regenerate limit is temporarily disabled for new job and update job.
      // if (regenerate && regenerateCountRef.current >= MAX_REGENERATE_COUNT) {
      //   setError("Regenerate can be used only 2 times for this job.");
      //   return;
      // }
      setLoading(true);
      setError("");
      setWarning("");

      try {
        const response = await fetch("/api/job-ai-suggestions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...context,
            additionalNotes: notesToSend,
            regenerate,
          }),
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.error || "Unable to generate suggestions.");
        }

        const list: JobAiSuggestion[] = Array.isArray(data?.suggestions)
          ? data.suggestions
          : [];
        if (!list.length) {
          throw new Error("No suggestions were returned. Please try again.");
        }

        const nextSource = data?.source || "gemini";
        const nextWarning = data?.warning || "";
        setSuggestions(list);
        setSource(nextSource);
        setWarning(nextWarning);
        loadSuggestionsIntoTabs(list);
        hasGeneratedOnceRef.current = true;
        if (regenerate) {
          const nextCount = regenerateCountRef.current + 1;
          regenerateCountRef.current = nextCount;
          setRegenerateCount(nextCount);
        }
        const first = list[0];
        persistCurrentSession({
          suggestions: list,
          notes: notesToSend,
          source: nextSource,
          warning: nextWarning,
          selectedAboutIdx: 0,
          selectedRespIdx: 0,
          selectedQualIdx: 0,
          draftAbout: first?.aboutTheRole || "",
          respEditorData: buildListEditorData(first?.keyResponsibilities || []),
          qualEditorData: buildListEditorData(first?.qualifications || []),
          regenerateCount: regenerateCountRef.current,
        });
      } catch (err: any) {
        setError(err?.message || "Unable to generate suggestions.");
      } finally {
        setLoading(false);
      }
    },
    [context, notes, persistKey]
  );

  useEffect(() => {
    if (!open) return;
    setActiveTab("about");
    setError("");

    // Keep previous suggestions, notes, and HR edits intact until Regenerate is clicked
    if (hasGeneratedOnceRef.current) return;

    if (restorePersistedSession()) {
      setShowNotesInput(false);
      return;
    }

    setNotes("");
    setShowNotesInput(false);

    const canAutoRun = Boolean(
      context.jobRole ||
      context.departments?.length ||
      context.category ||
      context.college
    );

    if (canAutoRun) {
      hasGeneratedOnceRef.current = true;
      generate("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, persistKey]);

  useEffect(() => {
    if (!persistKey || loading || !hasGeneratedOnceRef.current || !suggestions.length) {
      return;
    }
    persistCurrentSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    persistKey,
    loading,
    suggestions,
    notes,
    source,
    warning,
    selectedAboutIdx,
    selectedRespIdx,
    selectedQualIdx,
    draftAbout,
    respEditorData,
    qualEditorData,
    regenerateCount,
  ]);

  const handlePickOption = async (tab: TabKey, idx: number) => {
    const picked = suggestions[idx];
    if (!picked) return;
    if (tab === "about") {
      setSelectedAboutIdx(idx);
      setDraftAbout(picked.aboutTheRole || "");
    } else if (tab === "responsibilities") {
      const nextData = buildListEditorData(picked.keyResponsibilities || []);
      setSelectedRespIdx(idx);
      setRespEditorData(nextData);
      await respEditorRef.current?.setData(nextData);
    } else {
      const nextData = buildListEditorData(picked.qualifications || []);
      setSelectedQualIdx(idx);
      setQualEditorData(nextData);
      await qualEditorRef.current?.setData(nextData);
    }
  };

  const existingAboutText = isUpdateMode ? (existingContent?.about || "").trim() : "";
  const existingRespBlocks = isUpdateMode
    ? getNonEmptyBlocks(existingContent?.responsibilitiesData)
    : [];
  const existingQualBlocks = isUpdateMode
    ? getNonEmptyBlocks(existingContent?.qualificationsData)
    : [];

  const hasExistingForActiveTab =
    isUpdateMode &&
    (activeTab === "about"
      ? Boolean(existingAboutText)
      : activeTab === "responsibilities"
      ? existingRespBlocks.length > 0
      : existingQualBlocks.length > 0);

  const cleanAbout = draftAbout.trim();
  const respCount = countEditorItems(respEditorData);
  const qualCount = countEditorItems(qualEditorData);

  const canApply =
    suggestions.length > 0 &&
    !loading &&
    !applying &&
    (cleanAbout.length > 0 || respCount > 0 || qualCount > 0);

  const handleApply = async () => {
    if (!canApply) return;
    setApplying(true);
    try {
      const [latestRespData, latestQualData] = await Promise.all([
        respEditorRef.current?.getData(),
        qualEditorRef.current?.getData(),
      ]);

      const finalRespData = latestRespData || respEditorData;
      const finalQualData = latestQualData || qualEditorData;
      const finalRespItems = extractEditorListItems(finalRespData);
      const finalQualItems = extractEditorListItems(finalQualData);

      onApply({
        includeAbout: cleanAbout.length > 0,
        includeResponsibilities:
          Boolean(finalRespData?.blocks?.length) &&
          countEditorItems(finalRespData) > 0,
        includeQualifications:
          Boolean(finalQualData?.blocks?.length) &&
          countEditorItems(finalQualData) > 0,
        aboutTheRole: cleanAbout,
        keyResponsibilities: finalRespItems,
        qualifications: finalQualItems,
        keyResponsibilitiesData: finalRespData,
        qualificationsData: finalQualData,
        selectedOptionTitle: suggestions[selectedAboutIdx]?.title,
      });
      persistCurrentSession({
        respEditorData: finalRespData,
        qualEditorData: finalQualData,
        draftAbout: cleanAbout,
      });
      close();
    } finally {
      setApplying(false);
    }
  };

  const activeIndex = TABS.findIndex((t) => t.key === activeTab);
  const prevTab = activeIndex > 0 ? TABS[activeIndex - 1] : null;
  const nextTab = activeIndex < TABS.length - 1 ? TABS[activeIndex + 1] : null;

  const summaryItems = [
    context.jobRole,
    context.college || context.institution,
    context.departments?.length ? context.departments.join(", ") : "",
    context.experience,
    context.salary,
    context.numberOfOpenings ? `${context.numberOfOpenings} openings` : "",
  ].filter(Boolean);

  const getTabIcon = (key: TabKey) => {
    if (key === "about") return <Briefcase className="h-4 w-4" />;
    if (key === "responsibilities") return <ClipboardList className="h-4 w-4" />;
    return <GraduationCap className="h-4 w-4" />;
  };

  const getTabCount = (key: TabKey) => {
    if (key === "about") return cleanAbout ? "✓" : "";
    if (key === "responsibilities") return respCount || "";
    return qualCount || "";
  };

  const selectedIdx =
    activeTab === "about"
      ? selectedAboutIdx
      : activeTab === "responsibilities"
        ? selectedRespIdx
        : selectedQualIdx;

  const hasNotes = notes.trim().length > 0;
  // 2-time regenerate limit is temporarily disabled for new job and update job.
  // const remainingRegenerates = Math.max(0, MAX_REGENERATE_COUNT - regenerateCount);
  // const canRegenerate = hasNotes && !loading && remainingRegenerates > 0;
  const canRegenerate = hasNotes && !loading;
  // const regenerateLimitText =
  //   remainingRegenerates === 0
  //     ? "Regenerate has already been used 2 times for this job."
  //     : regenerateCount === 0
  //       ? "Regenerate can be used 2 times for this job."
  //       : `Regenerate can be used 2 times for this job. ${remainingRegenerates} remaining.`;
  const regenerateLimitText = "";

  return (
    <Modal
      closeIcon
      maxWidth="max-w-6xl"
      padding="p-0"
      subTitle={
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#243f90]/10 text-[#243f90]">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold text-gray-900">
            AI Job Suggestions
          </span>
          {source && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${source === "template"
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                  : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                }`}
            >
              {SOURCE_LABEL[source]}
            </span>
          )}
        </div>
      }
      open={open}
      close={close}
      renderComponent={() => (
        <div className="flex h-[78vh] max-h-[660px] min-h-[460px] flex-col overflow-hidden">
          <style jsx global>{`
            .job-modal-editor .codex-editor {
              padding-left: 44px;
              padding-right: 4px;
            }
            .job-modal-editor .codex-editor__redactor {
              padding-bottom: 24px !important;
            }
            .job-modal-editor .ce-block__content,
            .job-modal-editor .ce-toolbar__content {
              max-width: 100% !important;
              margin: 0 !important;
            }
            .job-modal-editor .ce-toolbar__actions {
              left: -44px !important;
              right: auto !important;
            }
            .job-modal-editor .ce-inline-toolbar,
            .job-modal-editor .ce-popover,
            .job-modal-editor .ce-conversion-toolbar,
            .job-modal-editor .ce-settings {
              z-index: 70 !important;
            }
            .job-modal-editor .cdx-list {
              padding-left: 20px;
              list-style-position: outside;
            }
            .job-modal-editor .cdx-list--unordered {
              list-style-type: disc;
            }
            .job-modal-editor .cdx-list--ordered {
              list-style-type: decimal;
            }
            .job-modal-editor .cdx-list__item {
              padding: 4px 0 4px 4px;
              line-height: 1.55;
            }
            .job-modal-editor h2.ce-header {
              font-size: 1.25rem;
              font-weight: 700;
            }
            .job-modal-editor h3.ce-header {
              font-size: 1.05rem;
              font-weight: 600;
            }
            .job-modal-editor h4.ce-header {
              font-size: 0.95rem;
              font-weight: 600;
            }
          `}</style>

          {/* 1. Compact Single-Row Top Context Bar */}
          <div className="shrink-0 border-b border-gray-200 bg-gray-50/80 px-5 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
                {summaryItems.length > 0 ? (
                  summaryItems.map((item, i) => (
                    <span
                      key={i}
                      title={item}
                      className="max-w-[260px] shrink-0 truncate rounded-full bg-white px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200"
                    >
                      {item}
                    </span>
                  ))
                ) : (
                  <span className="inline-flex items-center gap-1.5 truncate text-xs text-amber-700">
                    <Info className="h-3.5 w-3.5 shrink-0" />
                    Enter Role or Department in the form (or add client notes)
                  </span>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowNotesInput((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${showNotesInput
                      ? "border-[#243f90] bg-indigo-50 text-[#243f90]"
                      : "border-[#243f90]/25 bg-white text-[#243f90] hover:bg-indigo-50"
                    }`}
                >
                  {showNotesInput ? "Hide notes" : "+ Client notes"}
                  {!showNotesInput && hasNotes && (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#243f90]" />
                  )}
                </button>
                {hasNotes && !showNotesInput && (
                  <button
                    type="button"
                    onClick={() => generate(notes, true)}
                    disabled={!canRegenerate}
                    title={regenerateLimitText}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#243f90] px-3.5 py-1.5 text-[13px] font-semibold text-white transition hover:bg-[#1d3478] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {loading ? "Generating..." : "Regenerate"}
                  </button>
                )}
              </div>
            </div>

            {error && (
              <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
                {error}
              </p>
            )}
            {warning && (
              <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                {warning}
              </p>
            )}
            {/* 2-time regenerate limit message is temporarily disabled.
            {(showNotesInput || hasNotes) && (
              <p className="mt-2 text-xs font-medium text-amber-800">
                {regenerateLimitText}
              </p>
            )}
            */}
          </div>

          {/* 2. Compact Common Notes Strip (above the 3 tabs) */}
          {showNotesInput && (
            <div className="shrink-0 border-b border-indigo-100 bg-indigo-50/40 px-5 py-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <label
                      htmlFor="ai-client-notes"
                      className="shrink-0 text-xs font-semibold leading-5 text-gray-900"
                    >
                      Client Notes / Special Requirements
                    </label>
                    <span className="inline-flex min-w-0 items-center gap-1 text-xs leading-5 text-indigo-800">
                      <Info className="h-3.5 w-3.5 shrink-0 text-[#243f90]" />
                      <span className="leading-5">
                        Common for all 3 tabs — paste AICTE/UGC norms, Ph.D. rules, or skills.
                      </span>
                    </span>
                  </div>
                  <textarea
                    id="ai-client-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={
                      "Example (one per line):\nAs per AICTE norms\nPh.D. completed candidates only apply"
                    }
                    className="h-[80px] w-full resize-none overflow-y-auto rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-sm leading-relaxed text-gray-800 outline-none transition placeholder:text-gray-400 focus:border-[#243f90] focus:ring-2 focus:ring-indigo-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    generate(notes, true);
                    setShowNotesInput(false);
                  }}
                  disabled={!canRegenerate}
                  title={regenerateLimitText}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#243f90] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#1d3478] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {loading ? "Generating..." : "Regenerate"}
                </button>
              </div>
            </div>
          )}

          {/* 3. Clean 3 Tabs Bar */}
          <div className="shrink-0 border-b border-gray-200 bg-white px-5">
            <div className="grid grid-cols-3 gap-1">
              {TABS.map((tab) => {
                const isActive = activeTab === tab.key;
                const badge = getTabCount(tab.key);
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative flex items-center justify-center gap-2 px-3 py-2.5 text-sm font-semibold transition ${isActive
                        ? "text-[#243f90]"
                        : "text-gray-500 hover:text-gray-800"
                      }`}
                  >
                    {getTabIcon(tab.key)}
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{tab.shortLabel}</span>
                    {badge !== "" && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${isActive
                            ? "bg-[#243f90]/10 text-[#243f90]"
                            : "bg-gray-100 text-gray-600"
                          }`}
                      >
                        {badge}
                      </span>
                    )}
                    {isActive && (
                      <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t bg-[#243f90]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Fixed-Height Split Body: Left (Full Editor) | Right (Suggestions Scroll) */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {loading ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#243f90]" />
                <p className="mt-3 text-sm font-semibold text-gray-800">
                  Generating suggestions with AI...
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  Preparing About the Role, Key Responsibilities, and Qualifications.
                </p>
              </div>
            ) : suggestions.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-[#243f90]">
                  <Sparkles className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-gray-800">
                  Click Generate to get AI suggestions
                </p>
                <p className="mt-1 max-w-sm text-xs text-gray-500">
                  We will create 3 options for About the Role, Key Responsibilities,
                  and Qualifications based on your entered details.
                </p>
              </div>
            ) : (
              <div className="grid h-full min-h-0 grid-cols-1 lg:grid-cols-[1fr_340px]">
                {/* LEFT SIDE: Full Editable Content */}
                <div className="flex min-h-0 flex-col bg-white">
                  <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                        Final Content — {TABS[activeIndex]?.label}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-[#243f90]">
                        Option {selectedIdx + 1}
                      </span>
                    </div>
                    {(activeTab === "responsibilities" ||
                      activeTab === "qualifications") && (
                        <span className="text-xs text-gray-500">Rich Editor</span>
                      )}
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto p-5">
                    {hasExistingForActiveTab && (
                      <ExistingContentBox
                        tab={activeTab}
                        aboutText={existingAboutText}
                        blocks={
                          activeTab === "responsibilities"
                            ? existingRespBlocks
                            : existingQualBlocks
                        }
                      />
                    )}

                    {hasExistingForActiveTab && (
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                          AI Generated Content (Editable)
                        </span>
                        <span className="text-xs text-gray-400">
                          Copy from above if you want to include anything
                        </span>
                      </div>
                    )}

                    {/* Keep all 3 panels mounted so rich-text edits persist across tab switches */}
                    <div
                      className={
                        activeTab === "about"
                          ? hasExistingForActiveTab
                            ? ""
                            : "h-full"
                          : "hidden"
                      }
                    >
                      <textarea
                        value={draftAbout}
                        onChange={(e) => setDraftAbout(e.target.value)}
                        placeholder="Write or edit About the Role..."
                        className={`w-full resize-none rounded-xl border border-gray-200 bg-white p-4 text-sm leading-relaxed text-gray-800 outline-none transition focus:border-[#243f90] focus:ring-2 focus:ring-indigo-100 ${
                          hasExistingForActiveTab
                            ? "min-h-[190px]"
                            : "h-full min-h-[220px]"
                        }`}
                      />
                    </div>

                    <div
                      className={
                        activeTab === "responsibilities" ? "h-full" : "hidden"
                      }
                    >
                      <JobEditorJs
                        ref={respEditorRef}
                        id="aiModalResponsibilitiesEditor"
                        initialData={respEditorData}
                        placeholder="Add or edit key responsibilities..."
                        onChange={setRespEditorData}
                      />
                    </div>

                    <div
                      className={
                        activeTab === "qualifications" ? "h-full" : "hidden"
                      }
                    >
                      <JobEditorJs
                        ref={qualEditorRef}
                        id="aiModalQualificationsEditor"
                        initialData={qualEditorData}
                        placeholder="Add or edit qualifications..."
                        onChange={setQualEditorData}
                      />
                    </div>
                  </div>
                </div>

                {/* RIGHT SIDE: Suggestions (Vertical Scroll Only Here) */}
                <aside className="flex min-h-0 flex-col border-t border-gray-200 bg-gray-50/80 lg:border-l lg:border-t-0">
                  <div className="flex shrink-0 items-center justify-between border-b border-gray-200/80 px-4 py-2.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-600">
                      AI Suggestions
                    </span>
                    <span className="text-xs text-gray-500">
                      Click to select
                    </span>
                  </div>

                  <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3.5">
                    {suggestions.map((opt, idx) => {
                      const isSelected = selectedIdx === idx;
                      const listItems =
                        activeTab === "responsibilities"
                          ? opt.keyResponsibilities
                          : activeTab === "qualifications"
                            ? opt.qualifications
                            : [];

                      return (
                        <button
                          key={`${activeTab}-${opt.id || idx}`}
                          type="button"
                          onClick={() => handlePickOption(activeTab, idx)}
                          className={`w-full rounded-xl border p-3.5 text-left transition ${isSelected
                              ? "border-[#243f90] bg-indigo-50/80 shadow-sm ring-1 ring-[#243f90]"
                              : "border-gray-200 bg-white hover:border-indigo-300 hover:bg-white"
                            }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${isSelected
                                  ? "bg-[#243f90] text-white"
                                  : "bg-gray-100 text-gray-600"
                                }`}
                            >
                              Option {idx + 1}
                            </span>
                            {isSelected && (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#243f90]" />
                            )}
                          </div>

                          <p className="mt-2 text-sm font-semibold text-gray-900">
                            {opt.title}
                          </p>
                          {opt.summary && (
                            <p className="mt-0.5 text-xs text-gray-500">
                              {opt.summary}
                            </p>
                          )}

                          {activeTab === "about" ? (
                            <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-gray-600">
                              {opt.aboutTheRole}
                            </p>
                          ) : (
                            <ul className="mt-2 space-y-1 text-xs leading-relaxed text-gray-600">
                              {listItems.slice(0, 3).map((line, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gray-400" />
                                  <span className="line-clamp-1">{line}</span>
                                </li>
                              ))}
                              {listItems.length > 3 && (
                                <li className="pl-3 text-[11px] font-medium text-gray-400">
                                  +{listItems.length - 3} more
                                </li>
                              )}
                            </ul>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </aside>
              </div>
            )}
          </div>

          {/* 5. Fixed Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">
            <div className="flex items-center gap-2">
              {prevTab && (
                <button
                  type="button"
                  onClick={() => setActiveTab(prevTab.key)}
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-semibold text-gray-700 transition hover:bg-gray-100"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {prevTab.shortLabel}
                </button>
              )}
              {nextTab && suggestions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab(nextTab.key)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#243f90]/30 bg-indigo-50 px-3 py-2 text-xs font-semibold text-[#243f90] transition hover:bg-indigo-100"
                >
                  Next: {nextTab.shortLabel}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={!canApply}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#243f90] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1d3478] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {applying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                {applying ? "Applying..." : "Apply to Job Form"}
              </button>
            </div>
          </div>
        </div>
      )}
    />
  );
}
