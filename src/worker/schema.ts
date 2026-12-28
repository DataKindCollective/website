// Database schema. Append a new entry to change it; never edit an entry that has shipped.
//
// The relationship model:
//   organizations 1 ── n projects        (each project belongs to exactly one nonprofit)
//   projects      n ── n users           (project_members: one or more volunteers and mentors)
//   A mentor can be active on several projects. A volunteer can be active on one, unless an
//   admin records an exception (enforced by the one_active_project index below).
export const migrations: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('student','mentor','nonprofit','admin')),
    name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','needs_info','approved','declined')),
    status_note TEXT NOT NULL DEFAULT '',
    submitted_at INTEGER,
    decided_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE login_tokens (
    hash TEXT PRIMARY KEY, email TEXT NOT NULL, role TEXT, expires_at INTEGER NOT NULL
  );
  CREATE TABLE sessions (
    hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
  );
  CREATE TABLE mail_log (recipient TEXT NOT NULL, ip TEXT NOT NULL, sent_at INTEGER NOT NULL);
  CREATE INDEX mail_log_at ON mail_log(sent_at);

  CREATE TABLE organizations (
    id INTEGER PRIMARY KEY,
    legal_name TEXT NOT NULL,
    org_type TEXT NOT NULL CHECK (org_type IN ('501c3','school','church','community','other')),
    ein TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    mission TEXT NOT NULL,
    size TEXT NOT NULL,
    exception_reason TEXT NOT NULL DEFAULT '',
    registry_status TEXT NOT NULL DEFAULT 'not_checked',
    registry_detail TEXT NOT NULL DEFAULT '',
    registry_checked_at INTEGER
  );
  CREATE TABLE nonprofit_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    org_id INTEGER NOT NULL REFERENCES organizations(id),
    title TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    has_authority INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE student_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    birth_date TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('high_school','college')),
    grade TEXT NOT NULL,
    school TEXT NOT NULL,
    skills TEXT NOT NULL DEFAULT '',
    causes TEXT NOT NULL DEFAULT '',
    hours_per_week INTEGER NOT NULL
  );
  CREATE TABLE mentor_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    company TEXT NOT NULL,
    job_title TEXT NOT NULL,
    expertise TEXT NOT NULL,
    linkedin TEXT NOT NULL DEFAULT '',
    hours_per_month INTEGER NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 10),
    company_program INTEGER NOT NULL DEFAULT 0,
    conduct_agreed_at INTEGER
  );

  -- One row per review step: kyb, stakeholder, call, school, parent, identity, background, training.
  -- requested: we emailed someone. signed: they signed or a document was uploaded. passed: an admin confirmed.
  CREATE TABLE checks (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('requested','signed','passed','failed')),
    note TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, kind)
  );
  -- Links emailed to a parent or a school contact, and what they signed.
  CREATE TABLE signatures (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('parent','school')),
    contact_name TEXT NOT NULL,
    contact_email TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    signed_name TEXT,
    signed_title TEXT,
    statement TEXT,
    signed_at INTEGER,
    declined_at INTEGER
  );
  CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE document_chunks (
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (document_id, seq)
  );

  CREATE TABLE projects (
    id INTEGER PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id),
    stakeholder_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    type TEXT NOT NULL,
    objective TEXT NOT NULL,
    success TEXT NOT NULL,
    sensitive_data TEXT NOT NULL DEFAULT '',
    workspace_url TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','open','active','review','completed','declined')),
    status_note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    completed_at INTEGER,
    CHECK (end_date > start_date)
  );
  CREATE INDEX projects_org ON projects(org_id);
  CREATE TABLE project_members (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL CHECK (role IN ('volunteer','mentor')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','removed')),
    exception_reason TEXT NOT NULL DEFAULT '',
    joined_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX one_seat_per_project ON project_members(project_id, user_id) WHERE status = 'active';
  CREATE UNIQUE INDEX one_active_project ON project_members(user_id)
    WHERE role = 'volunteer' AND status = 'active' AND exception_reason = '';
  CREATE TABLE milestones (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL,
    due_date TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done')),
    done_at INTEGER
  );
  CREATE INDEX milestones_project ON milestones(project_id);
  CREATE TABLE hours (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    work_date TEXT NOT NULL,
    hours REAL NOT NULL CHECK (hours > 0 AND hours <= 24),
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX hours_project ON hours(project_id, work_date);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL
  );
  `,
  // Volunteers who aren't in school: a third level, and an optional LinkedIn profile. SQLite can't change a CHECK,
  // so the table is copied. "Student" in table and role names means any volunteer.
  `
  CREATE TABLE volunteer_profiles_new (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    birth_date TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('high_school','college','not_in_school')),
    grade TEXT NOT NULL,
    school TEXT NOT NULL,
    skills TEXT NOT NULL DEFAULT '',
    causes TEXT NOT NULL DEFAULT '',
    hours_per_week INTEGER NOT NULL,
    linkedin TEXT NOT NULL DEFAULT ''
  );
  INSERT INTO volunteer_profiles_new (user_id, birth_date, level, grade, school, skills, causes, hours_per_week)
    SELECT user_id, birth_date, level, grade, school, skills, causes, hours_per_week FROM student_profiles;
  DROP TABLE student_profiles;
  ALTER TABLE volunteer_profiles_new RENAME TO student_profiles;
  `,
];
