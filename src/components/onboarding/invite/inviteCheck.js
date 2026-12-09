// Checking a partner's invite code before an account exists (boards
// DO-Invite-*). The server's invite_preview is rate-limited, so a code is
// checked once it is complete (NAME-XXXXXX), after a short pause in typing,
// and a code already checked is not asked again.
import { useEffect, useRef, useState } from 'react';
import { GUEST_LIVE, getInvitePreview, normalizeInviteCode } from '../../../services/couple/guestPartner';

// THEO-4K7Q2X: the guest's first name, a dash, six letters or digits.
export const INVITE_CODE_RE = /^[^\s-][^\s]*-[A-Z0-9]{6}$/;
export const isInviteCode = (raw) => INVITE_CODE_RE.test(normalizeInviteCode(raw));

// DEV ONLY — what the previews show while the server side is off.
export const DEV_INVITE_PREVIEW = {
  guest_first_name: 'Theo', inviter_first_name: 'Alexandra', coach_first_name: 'Marius',
  lessons_together: 3, couple_points: 2, own_points: 4,
};

// The real call once guests are live. Before that, dev builds answer any
// THEO-… code with the sample above (anything else is "unknown"), and release
// builds get the service's own GUEST_NOT_LIVE error.
export async function previewInvite(raw) {
  const code = normalizeInviteCode(raw);
  if (GUEST_LIVE || !__DEV__) return getInvitePreview(code);
  await new Promise((r) => setTimeout(r, 450));
  return code.startsWith('THEO-') ? DEV_INVITE_PREVIEW : null;
}

// { code, status: 'idle' | 'checking' | 'ok' | 'bad' | 'error', preview, message }
// `seed` ({ code, preview }) is a code already checked elsewhere (the landing).
export function useInviteCheck(raw, seed) {
  const code = normalizeInviteCode(raw);
  // Typed without its dash, the code only looks complete part-way through
  // (THEO4K7 → T-HEO4K7): wait for a longer pause before asking the server.
  const typedDash = /[-\u2010-\u2015\u2212]/.test(String(raw || ''));
  const cache = useRef(new Map());
  if (seed?.code && seed.preview && !cache.current.has(normalizeInviteCode(seed.code))) {
    cache.current.set(normalizeInviteCode(seed.code), seed.preview);
  }
  const [state, setState] = useState({ code: '', status: 'idle', preview: null, message: '' });
  useEffect(() => {
    if (!INVITE_CODE_RE.test(code)) { setState({ code, status: 'idle', preview: null, message: '' }); return undefined; }
    if (cache.current.has(code)) {
      const p = cache.current.get(code);
      setState({ code, status: p ? 'ok' : 'bad', preview: p, message: '' });
      return undefined;
    }
    let alive = true;
    setState({ code, status: 'checking', preview: null, message: '' });
    const t = setTimeout(() => {
      previewInvite(code)
        .then((p) => {
          cache.current.set(code, p || null);
          if (alive) setState({ code, status: p ? 'ok' : 'bad', preview: p || null, message: '' });
        })
        .catch((e) => { if (alive) setState({ code, status: 'error', preview: null, message: e?.message || '' }); });
    }, typedDash ? 400 : 1200);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  if (state.code === code) return state;
  return { code, status: INVITE_CODE_RE.test(code) ? 'checking' : 'idle', preview: null, message: '' };
}

// "AL" from "Alexandra Lukey", "T" from "Theo".
export function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}
