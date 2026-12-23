// Ask InBetween (studio dashboard, Studio Pro).
//
// A studio member asks a question about their studio; Claude answers from the
// same numbers the dashboard already shows them. Every read goes through the
// studio_dashboard_* functions WITH THE MEMBER'S SESSION, so membership, the Pro
// plan and each coach's sharing choice are enforced by the database: a private
// coach's students reach the model as counts, never names. No lesson content
// beyond focus topics, no audio, no transcripts.
//
// POST { studio_id, question, chat_id? }  (Authorization: Bearer <member JWT>)
// → { chat_id, message: ChatMessage }

import { callAnthropic, createClient } from '../_shared/aiLogger.ts'

const MODEL = 'claude-opus-5-5'
const DAILY_LIMIT = 60
const SITE = 'https://www.useinbetween.com/studio'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

// The answer's shape (structured output). Turned into the dashboard's chat blocks below.
const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string', description: 'The answer in one short sentence (shown in bold).' },
    detail: { type: 'string', description: 'One to three sentences of context. Plain words, no jargon.' },
    bars: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            title: { type: 'string' },
            tone: { type: 'string', enum: ['bad', 'neutral'] },
            rows: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  value: { type: 'number' },
                  total: { type: 'number' },
                  private: { type: 'boolean', description: 'True when the row is a private coach (counts only).' },
                },
                required: ['label', 'value', 'total', 'private'],
                additionalProperties: false,
              },
            },
          },
          required: ['title', 'tone', 'rows'],
          additionalProperties: false,
        },
      ],
    },
    students: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            title: { type: 'string' },
            ids: { type: 'array', items: { type: 'string' }, description: 'Student ids from the data, at most 8.' },
          },
          required: ['title', 'ids'],
          additionalProperties: false,
        },
      ],
    },
    tiles: {
      type: 'array',
      description: 'Up to 3 key numbers.',
      items: {
        type: 'object',
        properties: { value: { type: 'number' }, label: { type: 'string' } },
        required: ['value', 'label'],
        additionalProperties: false,
      },
    },
    followup: {
      anyOf: [
        { type: 'null' },
        {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'One suggested next step.' },
            page: { type: 'string', enum: ['students', 'coaches', 'insights', 'competitions', 'overview'] },
          },
          required: ['text', 'page'],
          additionalProperties: false,
        },
      ],
    },
  },
  required: ['headline', 'detail', 'bars', 'students', 'tiles', 'followup'],
  additionalProperties: false,
}

const SYSTEM = `You are Ask InBetween, the assistant inside a dance studio's dashboard. The studio owner asks about their studio; you answer ONLY from the JSON data you are given (their coaches, students, readiness, lessons, practice, insights and competitions).

Rules:
- Use only the data. If it does not answer the question, say so in the headline and point to where they could look. Never invent people, numbers, dates or events.
- Some coaches keep lesson details private: their students appear only as counts ("private_group"). Never guess who those students are and never ask for names; talk about them as a group.
- Readiness is a percentage (70+ ready, 60-69 on track, below 60 behind).
- Be brief and concrete, like a good studio manager. British English. No markdown.
- Only put student ids that appear in the data in "students.ids".
- Questions that are not about the studio (or ask for health, legal or medical advice): answer politely that you can only help with the studio's dashboard.`

type Json = Record<string, unknown>

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Unauthorized' }, 401)

  let body: { studio_id?: string; question?: string; chat_id?: string | null }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const studio = body.studio_id ?? ''
  const question = (body.question ?? '').trim().slice(0, 500)
  const chatId = body.chat_id && /^[0-9a-f-]{36}$/i.test(body.chat_id) ? body.chat_id : null
  if (!/^[0-9a-f-]{36}$/i.test(studio) || question.length < 2) return json({ error: 'Ask a question about your studio.' }, 400)

  const url = Deno.env.get('SUPABASE_URL')!
  // The member's own session: the database decides what they may read.
  const sb = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: { user } } = await service.auth.getUser(authHeader.slice(7))
  if (!user) return json({ error: 'Unauthorized' }, 401)

  const rpc = async <T>(fn: string, args: Json): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args)
    if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code })
    return data as T
  }

  try {
    const used = await rpc<number>('studio_ask_quota', { p_studio: studio })
    if (used >= DAILY_LIMIT) return json({ error: `You have asked ${DAILY_LIMIT} questions today. Ask again tomorrow.` }, 429)
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === '42501') return json({ error: 'Ask InBetween is part of Studio Pro.' }, 403)
    throw e
  }

  // The studio as the dashboard shows it.
  const p = { p_studio: studio }
  const [profile, stats, overview, coaches, students, insights, competitions, previous] = await Promise.all([
    rpc<Json>('studio_dashboard_studio', p),
    rpc<Json>('studio_dashboard_student_stats', p),
    rpc<Json | null>('studio_dashboard_overview', p),
    rpc<Json[]>('studio_dashboard_coaches', p),
    rpc<Json[]>('studio_dashboard_students', p),
    rpc<Json>('studio_dashboard_insights_next', p),
    rpc<Json | null>('studio_dashboard_competitions', p),
    chatId ? rpc<Json | null>('studio_ask_chat', { p_studio: studio, p_chat: chatId }) : Promise.resolve(null),
  ])

  const named = new Map<string, Json>()
  for (const s of students) if (s.kind === 'named') named.set(String(s.id), s)

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  const data = {
    today,
    studio: { name: profile?.name, city: profile?.city, avg_spend_per_student_gbp: profile?.avg_spend_per_student_gbp },
    student_counts: stats,
    this_month: overview,
    coaches,
    students: students.map((s) =>
      s.kind === 'named'
        ? {
            id: s.id, name: s.full_name, coach: s.coach_name, style: s.style, readiness: s.readiness,
            lessons_this_month: s.lesson_count, last_lesson: s.last_lesson_at, last_practice: s.last_practice_at,
            minor: s.is_minor,
          }
        : s,
    ),
    insights,
    competitions,
  }

  // Earlier turns of this conversation (text only), so follow-up questions make sense.
  const history: Array<{ role: string; content: string }> = []
  for (const m of ((previous?.messages as Json[] | undefined) ?? []).slice(-6)) {
    if (m.role === 'user' && typeof m.text === 'string') history.push({ role: 'user', content: m.text })
    if (m.role === 'assistant') {
      const t = (m.blocks as Json[] | undefined)?.find((b) => b.type === 'text')
      if (t) history.push({ role: 'assistant', content: `${t.strong} ${t.text}` })
    }
  }

  let answer: {
    headline: string; detail: string
    bars: { title: string; tone: 'bad' | 'neutral'; rows: { label: string; value: number; total: number; private: boolean }[] } | null
    students: { title: string; ids: string[] } | null
    tiles: { value: number; label: string }[]
    followup: { text: string; page: string } | null
  }
  try {
    const res = await callAnthropic(
      {
        model: MODEL,
        max_tokens: 16000,
        system: `${SYSTEM}\n\nStudio data (JSON):\n${JSON.stringify(data)}`,
        messages: [...history, { role: 'user', content: question }],
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
        fallbacks: 'default',
        betas: ['server-side-fallback-2026-07-01'],
      },
      { supabase: service, function_name: 'studio-ask', context: 'studio_ask', user_id: user.id },
    )
    if (res.stop_reason === 'refusal') {
      return json({ error: 'That question cannot be answered here. Try asking about your students, coaches or lessons.' }, 422)
    }
    const text = res.content?.find((b) => b.type === 'text')?.text ?? ''
    answer = JSON.parse(text)
  } catch (e) {
    console.error('[studio-ask]', e instanceof Error ? e.message : e)
    return json({ error: 'Ask InBetween could not answer just now. Try again in a minute.' }, 502)
  }

  // Dashboard chat blocks. Students are looked up here: only ids the member can see.
  const blocks: Json[] = [{ type: 'text', strong: answer.headline, text: answer.detail }]
  if (answer.bars && answer.bars.rows.length > 0) {
    blocks.push({ type: 'bars', title: answer.bars.title, tone: answer.bars.tone, rows: answer.bars.rows.slice(0, 8) })
  }
  const picked = (answer.students?.ids ?? []).map((id) => named.get(id)).filter((s): s is Json => !!s).slice(0, 8)
  if (answer.students && picked.length > 0) {
    blocks.push({
      type: 'students',
      title: answer.students.title,
      href: `${SITE}/students`,
      students: picked.map((s) => ({ id: s.id, full_name: s.full_name, readiness: s.readiness ?? 0 })),
    })
  }
  if (answer.tiles.length > 0) blocks.push({ type: 'tiles', tiles: answer.tiles.slice(0, 3) })

  const sharing = coaches.filter((c) => c.sharing === 'shares_details').length
  const message: Json = {
    role: 'assistant',
    blocks,
    source: `From: ${stats?.total ?? 0} students · ${coaches.length} coaches${sharing < coaches.length ? ` (${coaches.length - sharing} private)` : ''} · ${today}`,
    ...(answer.followup
      ? { followup: { text: answer.followup.text, tag: answer.followup.page, href: `/studio${answer.followup.page === 'overview' ? '' : `/${answer.followup.page}`}` } }
      : {}),
  }

  const saved = await rpc<string>('studio_ask_save', { p_studio: studio, p_chat: chatId, p_question: question, p_answer: message })
  return json({ chat_id: saved, message: { ...message, id: crypto.randomUUID() } })
})
