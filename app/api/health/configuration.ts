// Presence only. Never include credential values or imply valid authorization.
export function runtimeConfiguration(env: Record<string, string | undefined>) {
  return {
    gemini: Boolean(env.GEMINI_API_KEY?.trim()),
    githubWrite: Boolean(env.GITHUB_TOKEN?.trim()),
    operatorAccess: typeof env.REPOPILOT_OPERATOR_TOKEN === "string" && env.REPOPILOT_OPERATOR_TOKEN.length === 64 && /^[a-f0-9]{64}$/i.test(env.REPOPILOT_OPERATOR_TOKEN),
  };
}
