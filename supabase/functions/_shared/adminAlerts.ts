// Sends to Telegram the ai_alerts nobody has been told about yet: the ones the
// database writes itself, and a lesson alert whose first message did not go out.

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { escapeHtml, sendTelegramMessage } from './telegram.ts'

const TITLES: Record<string, string> = {
  daily_spend: '💸 AI spending is high today',
  transcription_failed: '🛑 Transcription stopped after 5 tries',
  lesson_analysis_failed: '🛑 Lesson analysis stopped',
}

export async function sendPendingAlerts(supabase: SupabaseClient): Promise<number> {
  let sent = 0
  try {
    const { data, error } = await supabase
      .from('ai_alerts')
      .select('id, kind, error_code, error_message, class_input_id, recording_id')
      .is('telegram_sent_at', null)
      .is('resolved_at', null)
      .or(`kind.neq.lesson_analysis_failed,created_at.lt.${new Date(Date.now() - 2 * 60_000).toISOString()}`) // yoda-extract sends its own first
      .order('created_at')
      .limit(10)
    if (error) throw new Error(error.message)
    for (const a of data ?? []) {
      // Marked before it is sent: a mark that fails must not mean a message every 5 minutes.
      const { data: mine } = await supabase.from('ai_alerts')
        .update({ telegram_sent_at: new Date().toISOString() })
        .eq('id', a.id).is('telegram_sent_at', null).select('id')
      if (!mine?.length) continue
      const { ok } = await sendTelegramMessage([
        `<b>${TITLES[a.kind] ?? escapeHtml(a.kind)}</b>`,
        '',
        `Code: <b>${escapeHtml(a.error_code)}</b>`,
        ...(a.class_input_id ? [`Lesson: <code>${a.class_input_id}</code>`] : []),
        ...(a.recording_id ? [`Recording: <code>${a.recording_id}</code>`] : []),
        '',
        escapeHtml(String(a.error_message ?? '').split('\n')[0].slice(0, 300)),
        ...(a.kind === 'daily_spend' ? ['Nothing has been stopped.'] : []),
      ].join('\n'))
      if (ok) sent += 1
      else await supabase.from('ai_alerts').update({ telegram_sent_at: null }).eq('id', a.id)
    }
  } catch (err) {
    console.error('[admin-alerts]', err instanceof Error ? err.message : err)
  }
  return sent
}
