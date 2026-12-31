type SelectValue = { value?: any; label?: string } | string | null | undefined;

type JobAiRequiredFieldsState = {
  jobRole?: SelectValue;
  institution?: SelectValue;
  college?: SelectValue;
  department?: SelectValue | SelectValue[];
  priority?: SelectValue;
  experience?: SelectValue;
  profile?: {
    institution?: { id?: any; name?: string };
    college?:
      | { college_id?: any; college_name?: string; short_name?: string }
      | Array<{ college_id?: any; college_name?: string; short_name?: string }>;
    department?: { id?: any; name?: string; department_name?: string };
  } | null;
};

const hasSelectValue = (value: SelectValue) => {
  if (value == null || value === "") return false;
  if (typeof value === "object") {
    return Boolean(value.value || value.label);
  }
  return Boolean(String(value).trim());
};

const hasInstitution = (institution: SelectValue, profile?: JobAiRequiredFieldsState["profile"]) =>
  hasSelectValue(institution) ||
  Boolean(profile?.institution?.id || profile?.institution?.name);

const hasCollege = (college: SelectValue, profile?: JobAiRequiredFieldsState["profile"]) => {
  if (hasSelectValue(college)) return true;
  const profileCollege = profile?.college;
  if (Array.isArray(profileCollege)) {
    return Boolean(
      profileCollege[0]?.college_id ||
        profileCollege[0]?.college_name ||
        profileCollege[0]?.short_name
    );
  }
  return Boolean(
    profileCollege?.college_id ||
      profileCollege?.college_name ||
      profileCollege?.short_name
  );
};

const hasDepartment = (
  department: SelectValue | SelectValue[],
  profile?: JobAiRequiredFieldsState["profile"]
) => {
  if (Array.isArray(department)) {
    return department.some((item) => hasSelectValue(item));
  }
  if (hasSelectValue(department)) return true;
  return Boolean(
    profile?.department?.id ||
      profile?.department?.name ||
      profile?.department?.department_name
  );
};

export const getMissingAiSuggestionFields = (state: JobAiRequiredFieldsState): string[] => {
  const missing: string[] = [];
  if (!hasSelectValue(state.jobRole)) missing.push("Job Role");
  if (!hasInstitution(state.institution, state.profile)) missing.push("Institution");
  if (!hasCollege(state.college, state.profile)) missing.push("College");
  if (!hasDepartment(state.department, state.profile)) missing.push("Department");
  if (!hasSelectValue(state.priority)) missing.push("Job Validity Period");
  if (!hasSelectValue(state.experience)) missing.push("Experience");
  return missing;
};

export const canEnableAiSuggestions = (state: JobAiRequiredFieldsState) =>
  getMissingAiSuggestionFields(state).length === 0;
