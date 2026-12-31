import { Sparkles } from "lucide-react";

type AiSuggestionBannerProps = {
  enabled: boolean;
  missingFields: string[];
  onOpen: () => void;
  mode?: "create" | "update";
};

export default function AiSuggestionBanner({
  enabled,
  missingFields,
  onOpen,
  mode = "create",
}: AiSuggestionBannerProps) {
  return (
    <div className="mt-6 rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#243f90] text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900">
              Generate Job Content with AI
            </h3>
            {enabled ? (
              <p className="mt-1 text-sm text-gray-600">
                {mode === "update" ? (
                  <>
                    Want fresh suggestions? Generate, choose, and edit{" "}
                    <span className="font-semibold text-gray-800">About the Role</span>,{" "}
                    <span className="font-semibold text-gray-800">Key Responsibilities</span>, and{" "}
                    <span className="font-semibold text-gray-800">Qualifications</span> in one click.
                  </>
                ) : (
                  <>
                    Entered the client&apos;s basic details? Generate, choose, and edit{" "}
                    <span className="font-semibold text-gray-800">About the Role</span>,{" "}
                    <span className="font-semibold text-gray-800">Key Responsibilities</span>, and{" "}
                    <span className="font-semibold text-gray-800">Qualifications</span> in one click.
                  </>
                )}
              </p>
            ) : (
              <p className="mt-1 text-sm font-medium text-amber-800">
                Fill the required fields above to enable AI Suggestions.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpen}
          disabled={!enabled}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-[#243f90] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1d3478] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          AI Suggestions
        </button>
      </div>

      {!enabled && missingFields.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">
            Required fields still needed
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {missingFields.map((field) => (
              <span
                key={field}
                className="inline-flex items-center rounded-full border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900"
              >
                {field}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
