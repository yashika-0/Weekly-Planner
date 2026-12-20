-- Weekly Planner schema (MySQL 8). All user-owned tables carry user_id and a
-- UNIQUE (user_id, id) key so child tables can use composite foreign keys that
-- make cross-user references impossible at the database level.

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  email VARCHAR(254) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  display_name VARCHAR(80) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE folders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(100) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_folders_user_id (user_id, id),
  UNIQUE KEY uq_folders_user_name (user_id, name),
  CONSTRAINT fk_folders_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE weeks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  status ENUM('active','closed') NOT NULL DEFAULT 'active',
  capacities JSON NOT NULL,
  schedule JSON NULL,
  -- 1 while active, NULL when closed: UNIQUE (user_id, active_flag) allows at
  -- most one active week per user (NULLs do not collide).
  active_flag TINYINT GENERATED ALWAYS AS (IF(status = 'active', 1, NULL)) STORED,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_weeks_user_id (user_id, id),
  UNIQUE KEY uq_weeks_one_active (user_id, active_flag),
  KEY ix_weeks_user_start (user_id, start_date),
  CONSTRAINT fk_weeks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE commitments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  week_id BIGINT UNSIGNED NOT NULL,
  day ENUM('mon','tue','wed','thu','fri','sat','sun') NOT NULL,
  name VARCHAR(120) NOT NULL,
  minutes INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_commitments_user_id (user_id, id),
  KEY ix_commitments_week (week_id),
  CONSTRAINT ck_commitments_minutes CHECK (minutes > 0),
  CONSTRAINT fk_commitments_week FOREIGN KEY (user_id, week_id) REFERENCES weeks (user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  folder_id BIGINT UNSIGNED NULL,
  week_id BIGINT UNSIGNED NULL,
  carried_from_week_id BIGINT UNSIGNED NULL,
  depends_on_task_id BIGINT UNSIGNED NULL,
  name VARCHAR(255) NOT NULL,
  estimated_minutes INT UNSIGNED NOT NULL,
  deadline DATE NULL,
  status ENUM('active','done') NOT NULL DEFAULT 'active',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tasks_user_id (user_id, id),
  KEY ix_tasks_user_week (user_id, week_id),
  KEY ix_tasks_user_status (user_id, status),
  CONSTRAINT ck_tasks_minutes CHECK (estimated_minutes > 0),
  -- Same-owner checks for folder_id / depends_on_task_id (and self/cycle
  -- checks) are done in the service layer inside the write transaction,
  -- because a composite FK cannot SET NULL only one column.
  CONSTRAINT fk_tasks_folder FOREIGN KEY (folder_id) REFERENCES folders (id) ON DELETE SET NULL,
  CONSTRAINT fk_tasks_depends FOREIGN KEY (depends_on_task_id) REFERENCES tasks (id) ON DELETE SET NULL,
  CONSTRAINT fk_tasks_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_tasks_week FOREIGN KEY (user_id, week_id) REFERENCES weeks (user_id, id),
  CONSTRAINT fk_tasks_carried FOREIGN KEY (user_id, carried_from_week_id) REFERENCES weeks (user_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE mini_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  task_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  estimated_minutes INT UNSIGNED NOT NULL DEFAULT 0,
  position SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_mini_user_id (user_id, id),
  UNIQUE KEY uq_mini_task_pos (task_id, position),
  CONSTRAINT fk_mini_task FOREIGN KEY (user_id, task_id) REFERENCES tasks (user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per ticked item (replaces the IndexedDB dailyRecords arrays).
-- Exactly one of task_id / mini_task_id / commitment_id matches `kind`; that
-- is enforced by the service (MySQL forbids CHECKs on cascading FK columns).
CREATE TABLE completions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  week_id BIGINT UNSIGNED NOT NULL,
  day ENUM('mon','tue','wed','thu','fri','sat','sun') NOT NULL,
  kind ENUM('task','mini_task','commitment') NOT NULL,
  task_id BIGINT UNSIGNED NULL,
  mini_task_id BIGINT UNSIGNED NULL,
  commitment_id BIGINT UNSIGNED NULL,
  completed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_comp_task (week_id, day, task_id),
  UNIQUE KEY uq_comp_mini (week_id, day, mini_task_id),
  UNIQUE KEY uq_comp_commit (week_id, day, commitment_id),
  KEY ix_comp_user (user_id),
  CONSTRAINT fk_comp_week FOREIGN KEY (user_id, week_id) REFERENCES weeks (user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_comp_task FOREIGN KEY (user_id, task_id) REFERENCES tasks (user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_comp_mini FOREIGN KEY (user_id, mini_task_id) REFERENCES mini_tasks (user_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_comp_commit FOREIGN KEY (user_id, commitment_id) REFERENCES commitments (user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE weekly_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  week_id BIGINT UNSIGNED NOT NULL,
  start_date DATE NOT NULL,
  total_items INT UNSIGNED NOT NULL DEFAULT 0,
  completed_items INT UNSIGNED NOT NULL DEFAULT 0,
  pct TINYINT UNSIGNED NULL,
  payload JSON NOT NULL,
  closed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY ix_reports_user_start (user_id, start_date),
  CONSTRAINT fk_reports_week FOREIGN KEY (user_id, week_id) REFERENCES weeks (user_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE import_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  batch_key CHAR(64) NOT NULL,
  summary JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_import_user_batch (user_id, batch_key),
  CONSTRAINT fk_import_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
