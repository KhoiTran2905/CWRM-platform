-- WP-046 only. Verify Docker target and role before running.
BEGIN READ ONLY;
DO $$
DECLARE
  ws constant uuid := '44444444-4444-4444-8444-444444444444';
  marketing constant uuid := '55555555-5555-4555-8555-555555555555';
  ads constant uuid := '55555555-5555-4555-8555-555555555556';
  launch constant uuid := '88888888-8888-4888-8888-888888888888';
  manager constant uuid := '11111111-1111-4111-8111-111111111111';
  content constant uuid := '22222222-2222-4222-8222-222222222222';
  designer constant uuid := '33333333-3333-4333-8333-333333333333';
  an constant uuid := '33333333-3333-4333-8333-333333333334';
  outsider constant uuid := '33333333-3333-4333-8333-333333333335';
  content_task constant uuid := '99999999-9999-4999-8999-999999999991';
  poster_task constant uuid := '99999999-9999-4999-8999-999999999992';
  ads_task constant uuid := '99999999-9999-4999-8999-999999999993';
BEGIN
  IF current_database() NOT IN ('cwrm_wp046_demo', 'cwrm_wp046_restore_v02', 'cwrm_wp046_smoke_v02') OR current_user <> 'cwrm' THEN
    RAISE EXCEPTION 'Wrong database or role';
  END IF;
  IF (SELECT count(*) FROM accounts WHERE is_active AND (id, email::text) IN
    ((manager,'manager@example.com'),(content,'content@example.com'),
     (designer,'designer@example.com'),(an,'ads@example.com'),(outsider,'outsider@example.com'))) <> 5
    OR NOT EXISTS (SELECT FROM workspaces WHERE id = ws AND name = 'Marketing Demo')
    OR (SELECT count(*) FROM teams WHERE workspace_id = ws) <> 2
    OR (SELECT count(*) FROM teams WHERE workspace_id = ws AND (id, name::text) IN
      ((marketing,'Marketing'),(ads,'Ads'))) <> 2 THEN
    RAISE EXCEPTION 'Unexpected demo accounts, workspace or teams';
  END IF;
  IF (SELECT count(*) FROM workspace_memberships WHERE workspace_id = ws) <> 4
    OR (SELECT count(*) FROM workspace_memberships WHERE workspace_id = ws AND status = 'ACTIVE'
      AND (user_id, role::text) IN ((manager,'MANAGER'),(content,'MEMBER'),(designer,'MEMBER'),(an,'MEMBER'))) <> 4
    OR (SELECT count(*) FROM team_memberships WHERE team_id IN (marketing,ads)) <> 5
    OR (SELECT count(*) FROM team_memberships WHERE status = 'ACTIVE' AND (team_id,user_id) IN
      ((marketing,manager),(marketing,content),(marketing,designer),(ads,manager),(ads,an))) <> 5 THEN
    RAISE EXCEPTION 'Unexpected demo memberships';
  END IF;
  IF (SELECT count(*) FROM milestones WHERE team_id IN (marketing,ads)) <> 1
    OR NOT EXISTS (SELECT FROM milestones WHERE id = launch AND team_id = marketing AND name = 'Campaign Launch' AND status = 'OPEN')
    OR (SELECT count(*) FROM tasks WHERE team_id IN (marketing,ads)) <> 3
    OR (SELECT count(*) FROM tasks WHERE accountable_user_id = manager AND status = 'TO_DO'
          AND progress = 0 AND required_people = 1 AND version = 1 AND (
        (id = content_task AND team_id = marketing AND milestone_id = launch AND assignment_mode = 'DIRECT') OR
        (id = poster_task AND team_id = marketing AND milestone_id = launch AND assignment_mode = 'OPEN_WORK'
          AND priority = 'HIGH' AND deadline_at - open_work_opened_at = interval '40 hours') OR
        (id = ads_task AND team_id = ads AND milestone_id IS NULL AND assignment_mode = 'DIRECT'))) <> 3
    OR EXISTS (SELECT FROM assignments WHERE task_id IN (content_task,poster_task,ads_task)) THEN
    RAISE EXCEPTION 'Unexpected demo milestone, task baseline or assignment';
  END IF;
  IF (SELECT count(*) FROM task_dependencies WHERE predecessor_task_id IN (content_task,poster_task,ads_task)
      OR successor_task_id IN (content_task,poster_task,ads_task)) <> 1
    OR NOT EXISTS (SELECT FROM task_dependencies WHERE predecessor_task_id = poster_task
         AND successor_task_id = ads_task AND created_by_user_id = manager) THEN
    RAISE EXCEPTION 'Unexpected demo dependency';
  END IF;
  RAISE NOTICE 'PASS SEED-01/03/04/05: targeted accounts, team and workspace memberships, tasks, milestone and dependency';
END $$;
SELECT id, email, is_active FROM accounts WHERE email IN
 ('manager@example.com','content@example.com','designer@example.com','ads@example.com','outsider@example.com') ORDER BY id;
SELECT id, name FROM workspaces WHERE id = '44444444-4444-4444-8444-444444444444';
SELECT id, workspace_id, name FROM teams WHERE workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY id;
SELECT id,user_id,role,status FROM workspace_memberships WHERE workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY id;
SELECT m.id,m.team_id,m.user_id,m.main_role_id,m.status FROM team_memberships m JOIN teams t ON t.id=m.team_id
 WHERE t.workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY m.id;
SELECT m.id,m.team_id,m.name,m.status FROM milestones m JOIN teams t ON t.id=m.team_id
 WHERE t.workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY m.id;
SELECT a.id,a.team_id,a.milestone_id,a.accountable_user_id,a.assignment_mode,a.status,a.progress,a.required_people,a.version
 FROM tasks a JOIN teams t ON t.id=a.team_id WHERE t.workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY a.id;
SELECT d.id,d.predecessor_task_id,d.successor_task_id,d.created_by_user_id FROM task_dependencies d
 WHERE d.predecessor_task_id = '99999999-9999-4999-8999-999999999992' ORDER BY d.id;
SELECT user_id,status,declared_weekly_hours,approved_weekly_hours FROM member_capacities
 WHERE workspace_id = '44444444-4444-4444-8444-444444444444' ORDER BY user_id;
COMMIT;
