-- A lesson's points don't move the dancer's plan until the coach has validated them.
--
-- 2026-12-15: Marius opened a couple lesson to review; Alexandra's Train swapped
-- her plan (Knee Bounce, Stay Left, Rib Cage Travel) for the three points still
-- waiting on him (Hip Settle Logic, Ronde Control, Foot Activation). Train's
-- slots are get_lesson_readiness' first focuses, and it anchored on the newest
-- lesson holding ANY point that wasn't past or locked — pending_coach included,
-- as soon as the class opened to the coach.
--
-- The couple side (get_couple_readiness) has always skipped pending_coach. The
-- solo side now does the same, in both places: choosing the lesson, and listing
-- its focuses. So a lesson whose points all wait on the coach is skipped and the
-- dancer keeps the previous lesson's plan; once the coach validates (or the 18h
-- auto-publish does), the new lesson takes over. Coaches, guardians and the
-- server read the same thing (one number everywhere).
--
-- Body = the prod definition of 2026-12-15 with only those two filters changed.

CREATE OR REPLACE FUNCTION public.get_lesson_readiness(p_user uuid, p_category text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  latin        text[] := ARRAY['Cha Cha','Samba','Rumba','Paso Doble','Jive'];
  v_uid        uuid := auth.uid();
  v_trainer    boolean := coalesce((auth.jwt() ->> 'email') = public.admin_email(), false);
  -- The service key (edge functions such as yoda-score) bypassed every policy.
  v_service    boolean := coalesce(auth.role() = 'service_role', false);
  v_self       boolean;
  v_guardian   boolean;
  v_coach      boolean;
  v_logs       boolean;
  v_last       record;
  v_focuses    jsonb;
  v_target_sum int := 0;
  v_done_sum   int := 0;
  v_percent    int := 0;
  -- More focus points: the lesson's cycle (base / bonus / locked).
  v_cycle      record;
  v_bonus      jsonb := '[]'::jsonb;
  v_bonus_total int := 0;
  v_bonus_done  int := 0;
  v_locked     int := 0;
  v_offer      text;
  v_request    uuid;
BEGIN
  -- Who may read this dancer's readiness — the focus_points read policy, checked
  -- once instead of on every row (row policies cost ~40x here).
  v_self := v_uid IS NOT NULL AND v_uid = p_user;
  v_guardian := public.is_guardian_of(p_user);
  v_coach := v_uid IS NOT NULL AND (
    EXISTS (SELECT 1 FROM coach_requests cr WHERE cr.coach_id = v_uid AND cr.student_id = p_user AND cr.status = 'accepted')
    OR EXISTS (SELECT 1 FROM users u WHERE u.id = p_user AND (u.latin_coach_id = v_uid OR u.ballroom_coach_id = v_uid))
  );
  IF NOT (v_service OR v_self OR v_guardian OR v_coach OR v_trainer) THEN
    RETURN NULL;
  END IF;
  -- practice_logs' read policy has no trainer branch.
  v_logs := v_service OR v_self OR v_guardian OR v_coach;

  SELECT ci.id, ci.created_at
    INTO v_last
  FROM class_inputs ci
  WHERE ci.id IN (
          SELECT DISTINCT fp.class_input_id
          FROM focus_points fp
          WHERE fp.user_id = p_user
            AND fp.is_other = false
            AND fp.is_deleted IS NOT TRUE
            AND fp.is_archived IS NOT TRUE
            AND fp.status NOT IN ('past', 'locked', 'pending_coach')
            AND fp.focus_role IS DISTINCT FROM 'bonus'
            AND fp.class_input_id IS NOT NULL
            AND (
              p_category IS NULL
              OR fp.dance IS NULL OR cardinality(fp.dance) = 0
              OR (p_category = 'latin'    AND fp.dance && latin)
              OR (p_category = 'ballroom' AND NOT (fp.dance && latin))
            )
        )
    AND (ci.lesson_type IN ('private', 'couple') OR ci.lesson_type IS NULL)
    AND ci.is_deleted IS NOT TRUE
    -- the focus points' admin-approval policy, and the class read policy
    AND (v_service OR v_trainer OR ci.coach_released_at IS NOT NULL)
    AND (
      v_service
      OR v_trainer
      OR (ci.couple_id IS NOT NULL AND public.is_couple_participant(ci.couple_id))
      OR public.guardian_can_read_class_input(ci.id)
      OR ci.user_id = v_uid
      OR ci.student_id = v_uid
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = ci.user_id AND (u.latin_coach_id = v_uid OR u.ballroom_coach_id = v_uid))
      OR EXISTS (SELECT 1 FROM users u WHERE u.id = v_uid AND (u.latin_coach_id = ci.user_id OR u.ballroom_coach_id = ci.user_id)
                   AND (ci.student_id = v_uid
           OR (ci.student_id IS NULL
               AND ci.couple_id IS NULL
               AND COALESCE(ci.lesson_type, '') <> 'couple')))
      OR ci.user_id IN (SELECT cr.student_id FROM coach_requests cr WHERE cr.coach_id = v_uid AND cr.status = 'accepted')
    )
  ORDER BY ci.created_at DESC
  LIMIT 1;

  IF v_last.id IS NULL THEN
    RETURN NULL;
  END IF;

  -- The lesson's cycle, when it has one (lessons before "More focus points"
  -- have none and read exactly as before).
  SELECT fc.* INTO v_cycle FROM focus_cycles fc
   WHERE fc.user_id = p_user AND fc.class_input_id = v_last.id;

  WITH fps AS (
    SELECT fp.id, fp.name, fp.tier, fp.train_target, fp.focus_rank
    FROM focus_points fp
    WHERE fp.user_id = p_user
      AND fp.class_input_id = v_last.id
      AND fp.is_other = false
      AND fp.is_deleted IS NOT TRUE
      AND fp.is_archived IS NOT TRUE
      AND fp.status NOT IN ('past', 'locked', 'pending_coach')
      AND (v_cycle.id IS NULL OR fp.focus_role = 'base')
      AND (
        p_category IS NULL
        OR fp.dance IS NULL OR cardinality(fp.dance) = 0
        OR (p_category = 'latin'    AND fp.dance && latin)
        OR (p_category = 'ballroom' AND NOT (fp.dance && latin))
      )
  ),
  counts AS (
    SELECT pl.focus_point_id, count(*) AS done
    FROM practice_logs pl
    WHERE v_logs
      AND pl.student_id = p_user
      AND pl.focus_point_id IN (SELECT id FROM fps)
      AND pl.completed_at IS NOT NULL
      AND pl.completed_at >= v_last.created_at
    GROUP BY pl.focus_point_id
  ),
  rows AS (
    SELECT
      fps.id,
      fps.name,
      fps.tier,
      COALESCE(fps.train_target, CASE WHEN fps.tier = 'critical' THEN 3 ELSE 2 END) AS target,
      LEAST(COALESCE(fps.train_target, CASE WHEN fps.tier = 'critical' THEN 3 ELSE 2 END), COALESCE(c.done, 0)) AS done,
      -- With a cycle the base reads in the lesson's order; before, by tier.
      (CASE WHEN v_cycle.id IS NOT NULL THEN COALESCE(fps.focus_rank, 99) ELSE 0 END) AS rank_order,
      (CASE fps.tier WHEN 'critical' THEN 0 WHEN 'important' THEN 1 WHEN 'supporting' THEN 2 ELSE 99 END) AS tier_order
    FROM fps
    LEFT JOIN counts c ON c.focus_point_id = fps.id
  )
  SELECT
    COALESCE(jsonb_agg(
      jsonb_build_object('focusPointId', id, 'name', name, 'tier', tier, 'target', target, 'done', done)
      ORDER BY rank_order, tier_order, id
    ), '[]'::jsonb),
    COALESCE(sum(target), 0),
    COALESCE(sum(done), 0)
    INTO v_focuses, v_target_sum, v_done_sum
  FROM rows;

  IF v_focuses IS NULL OR jsonb_array_length(v_focuses) = 0 THEN
    RETURN NULL;
  END IF;

  v_percent := CASE WHEN v_target_sum > 0 THEN round((v_done_sum::numeric / v_target_sum) * 100)::int ELSE 0 END;

  -- The bonus (unlocked) and how many still wait, locked (a number only).
  IF v_cycle.id IS NOT NULL THEN
    SELECT
      COALESCE(jsonb_agg(jsonb_build_object('focusPointId', b.id, 'name', b.name, 'target', b.target, 'done', b.done)
               ORDER BY b.rank, b.id), '[]'::jsonb),
      COALESCE(sum(b.target), 0), COALESCE(sum(b.done), 0)
      INTO v_bonus, v_bonus_total, v_bonus_done
      FROM (
        SELECT fp.id, fp.name, COALESCE(fp.focus_rank, 99) AS rank,
               COALESCE(fp.train_target, 2) AS target,
               LEAST(COALESCE(fp.train_target, 2), (
                 SELECT count(*) FROM practice_logs pl
                  WHERE v_logs AND pl.student_id = p_user AND pl.focus_point_id = fp.id
                    AND pl.completed_at IS NOT NULL AND pl.completed_at >= v_last.created_at))::int AS done
          FROM focus_points fp
         WHERE fp.user_id = p_user AND fp.class_input_id = v_last.id
           AND fp.focus_role = 'bonus' AND fp.status = 'active' AND fp.is_deleted IS NOT TRUE
      ) b;
    -- A bonus that could not be written (bonus_failed_at) counts as none.
    v_locked := CASE WHEN v_cycle.unlocked_at IS NULL AND v_cycle.frozen_at IS NULL AND v_cycle.bonus_failed_at IS NULL
                     THEN v_cycle.bonus_count ELSE 0 END;
    IF v_self THEN
      SELECT cr.level_offer, cr.id INTO v_offer, v_request FROM coach_requests cr WHERE cr.id = v_cycle.coach_request_id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'cycleId',          v_cycle.id,
    'baseCount',        v_cycle.base_count,
    'bonus',            v_bonus,
    'bonusTotal',       v_bonus_total,
    'bonusDone',        v_bonus_done,
    'bonusCount',       COALESCE(jsonb_array_length(v_bonus), 0),
    'lockedCount',      v_locked,
    'plus',             (v_percent >= 100 AND v_cycle.unlocked_at IS NOT NULL AND v_cycle.bonus_failed_at IS NULL
                         AND jsonb_array_length(v_bonus) > 0),
    'unlockedAt',       v_cycle.unlocked_at,
    'unlockSeen',       (v_cycle.unlock_seen_at IS NOT NULL),
    'levelOffer',       v_offer,
    'coachRequestId',   v_request,
    'lastClassDate',    v_last.created_at,
    'focuses',          v_focuses,
    'percent',          v_percent,
    'minutesRemaining', GREATEST(0, v_target_sum - v_done_sum) * 7
  );
END;
$function$;
