// Language-detect + Claude translation for transcript chunks.
//
// The primary assemblyai-webhook path detects a non-English class and translates
// its utterances/text to English before storing. The retry cron
// (transcribe-class-retry) writes chunk transcripts too, on the webhook-lost
// path, and must apply the SAME normalization — otherwise a recovered
// non-English class lands as an untranslated transcript. This module is the
// shared implementation so both paths agree.
//
// Every call is written to ai_call_logs, so it counts in the day's spending.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { callAnthropic } from './aiLogger.ts'

export function isEnglishLang(languageCode: string): boolean {
  const l = String(languageCode || '').toLowerCase()
  return !l || l === 'en' || l.startsWith('en_') || l.startsWith('en-')
}

async function callClaudeForTranslation(
  supabase: SupabaseClient,
  prompt: string,
  maxTokens: number,
): Promise<string | null> {
  try {
    const data = await callAnthropic(
      { model: 'claude-haiku-4-5', max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] },
      // deno-lint-ignore no-explicit-any
      { function_name: 'transcribe-class-retry', context: 'translate', supabase: supabase as any },
    )
    const text = data?.content?.[0]?.text
    return typeof text === 'string' ? text : null
  } catch (err) {
    console.warn('[translate] threw:', err instanceof Error ? err.message : err)
    return null
  }
}

export async function translateUtterancesToEnglish(
  supabase: SupabaseClient,
  utterances: Array<{ start: number; end: number; speaker: string; text: string }>,
  sourceLang: string,
): Promise<Array<{ start: number; end: number; speaker: string; text: string }> | null> {
  if (!Array.isArray(utterances) || utterances.length === 0) return utterances
  const inputs = utterances.map((u) => String(u.text ?? ''))
  const prompt =
    `Translate each string in the JSON array below from ${sourceLang || 'the source language'} to English. ` +
    `Preserve dance terminology (waltz, rumba, paso doble, frame, hold, lead, follow, CBM, etc.) verbatim — do not translate dance terms. ` +
    `Preserve proper names. Keep tone natural. ` +
    `Return ONLY a JSON array of strings, same length and order as the input. No preamble, no markdown fences.\n\n` +
    `Input:\n${JSON.stringify(inputs)}`
  const raw = await callClaudeForTranslation(supabase, prompt, 8192)
  if (!raw) return null
  const cleaned = raw.replace(/^```(?:json)?\s*|\s*```$/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(cleaned)
  } catch {
    console.warn('[translate] utterances parse failed:', cleaned.slice(0, 200))
    return null
  }
  if (!Array.isArray(parsed) || parsed.length !== utterances.length) {
    console.warn('[translate] utterances bad shape', { expected: utterances.length, got: Array.isArray(parsed) ? parsed.length : 'not-array' })
    return null
  }
  return utterances.map((u, i) => ({
    ...u,
    text: typeof parsed[i] === 'string' ? (parsed[i] as string) : String(u.text ?? ''),
  }))
}

export async function translateTextToEnglish(
  supabase: SupabaseClient,
  text: string,
  sourceLang: string,
): Promise<string | null> {
  if (!text || !text.trim()) return text
  const prompt =
    `Translate the following text from ${sourceLang || 'the source language'} to English. ` +
    `Preserve dance terminology (waltz, rumba, paso doble, frame, hold, lead, follow, CBM, etc.) verbatim — do not translate dance terms. ` +
    `Preserve proper names. Return ONLY the translation, no preamble.\n\n` +
    text
  const raw = await callClaudeForTranslation(supabase, prompt, 8192)
  if (!raw) return null
  return raw.trim()
}
