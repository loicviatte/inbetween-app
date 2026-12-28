// A short code for why a lesson's analysis failed, for the admin's alert.
export function analysisErrorCode(message: string): string {
  if (/credit balance is too low/i.test(message)) return 'AI_CREDIT_EMPTY'
  const api = /Anthropic API (\d{3})/.exec(message)
  if (api) return `AI_HTTP_${api[1]}`
  if (/Anthropic API network error/i.test(message)) return 'AI_NETWORK'
  if (/JSON parse failed \(stop_reason=max_tokens\)/.test(message)) return 'AI_ANSWER_CUT'
  if (/JSON parse failed/.test(message)) return 'AI_ANSWER_NOT_JSON'
  if (/raw_ai_json update failed/.test(message)) return 'DB_WRITE'
  return 'UNKNOWN'
}
