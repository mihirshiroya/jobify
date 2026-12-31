PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS platforms(id INTEGER PRIMARY KEY,code TEXT UNIQUE,name TEXT,min_delay_seconds REAL DEFAULT 4,max_pages_default INTEGER DEFAULT 10,blocked_until INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY,name TEXT NOT NULL,normalized_name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS company_aliases(company_id INTEGER REFERENCES companies,normalized_alias TEXT,PRIMARY KEY(company_id,normalized_alias));
CREATE TABLE IF NOT EXISTS company_platform_identities(company_id INTEGER REFERENCES companies,platform_id INTEGER REFERENCES platforms,slug TEXT,external_company_id TEXT,UNIQUE(platform_id,slug),UNIQUE(platform_id,external_company_id));
CREATE TABLE IF NOT EXISTS search_targets(id INTEGER PRIMARY KEY,company_id INTEGER REFERENCES companies,platform_id INTEGER REFERENCES platforms,keywords TEXT NOT NULL,location_text TEXT DEFAULT 'India',location_external_id TEXT,time_window_seconds INTEGER DEFAULT 86400,extra_params TEXT DEFAULT '{}',max_pages INTEGER DEFAULT 10,scrape_interval_minutes INTEGER DEFAULT 360,closed_after_days INTEGER DEFAULT 14,is_active INTEGER DEFAULT 1,last_run_at TEXT,UNIQUE(company_id,platform_id,keywords,location_text,time_window_seconds));
CREATE TABLE IF NOT EXISTS scrape_runs(id INTEGER PRIMARY KEY,target_id INTEGER REFERENCES search_targets,started_at TEXT DEFAULT CURRENT_TIMESTAMP,finished_at TEXT,status TEXT DEFAULT 'running',outcome TEXT,request_url TEXT,pages_fetched INTEGER DEFAULT 0,reported_total_results INTEGER,items_seen INTEGER DEFAULT 0,items_matched INTEGER DEFAULT 0,items_uncertain INTEGER DEFAULT 0,items_rejected INTEGER DEFAULT 0,items_new INTEGER DEFAULT 0,items_updated INTEGER DEFAULT 0,http_status_summary TEXT,error_message TEXT);
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,platform_id INTEGER REFERENCES platforms,external_job_id TEXT NOT NULL,url TEXT NOT NULL,title TEXT NOT NULL,location_raw TEXT,listed_company_name TEXT NOT NULL,listed_company_slug TEXT,listed_company_ext_id TEXT,company_id INTEGER REFERENCES companies,matched_target_id INTEGER REFERENCES search_targets,match_status TEXT,match_method TEXT,match_score REAL,posted_date TEXT,posted_text TEXT,badge TEXT,city TEXT,state TEXT,country TEXT,detail_json TEXT,description_text TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.description_text')) VIRTUAL,employment_type TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.employment_type')) VIRTUAL,seniority TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.seniority')) VIRTUAL,work_mode TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.work_mode')) VIRTUAL,apply_url TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.apply_url')) VIRTUAL,skills_json TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.skills')) VIRTUAL,salary_min REAL GENERATED ALWAYS AS (json_extract(detail_json,'$.salary_min')) VIRTUAL,salary_max REAL GENERATED ALWAYS AS (json_extract(detail_json,'$.salary_max')) VIRTUAL,salary_currency TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.salary_currency')) VIRTUAL,salary_period TEXT GENERATED ALWAYS AS (json_extract(detail_json,'$.salary_period')) VIRTUAL,detail_status TEXT DEFAULT 'pending',detail_attempts INTEGER DEFAULT 0,detail_retry_at INTEGER DEFAULT 0,content_hash TEXT,fingerprint TEXT,possible_duplicate_of INTEGER REFERENCES jobs,raw_json TEXT,first_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,last_seen_at TEXT DEFAULT CURRENT_TIMESTAMP,lifecycle_status TEXT DEFAULT 'active',closed_at TEXT,UNIQUE(platform_id,external_job_id));
CREATE TABLE IF NOT EXISTS job_sightings(job_id INTEGER REFERENCES jobs,run_id INTEGER REFERENCES scrape_runs,match_status TEXT,match_method TEXT,match_score REAL,page_number INTEGER,position INTEGER,posted_text TEXT,badge TEXT,seen_at TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(job_id,run_id));
CREATE TABLE IF NOT EXISTS job_events(id INTEGER PRIMARY KEY,job_id INTEGER REFERENCES jobs,run_id INTEGER REFERENCES scrape_runs,event_type TEXT,changed_fields TEXT,old_values TEXT,new_values TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,notified_at TEXT);
CREATE TABLE IF NOT EXISTS raw_responses(id INTEGER PRIMARY KEY,run_id INTEGER REFERENCES scrape_runs,page_number INTEGER,url TEXT,http_status INTEGER,body_sha256 TEXT,body_path TEXT,fetched_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS ix_detail ON jobs(detail_status,detail_retry_at);
CREATE INDEX IF NOT EXISTS ix_fingerprint ON jobs(fingerprint);
BEGIN IMMEDIATE;
DROP VIEW IF EXISTS v_active_matched_jobs;
CREATE VIEW v_active_matched_jobs AS SELECT j.*,c.name company_name,p.name platform FROM jobs j JOIN companies c ON c.id=j.company_id JOIN platforms p ON p.id=j.platform_id WHERE p.code IN ('workday','lever','greenhouse') AND match_status='matched' AND lifecycle_status='active' AND (p.code<>'workday' OR posted_date>=date('now','+330 minutes','-2 days'));
DROP VIEW IF EXISTS v_pending_events;
CREATE VIEW v_pending_events AS SELECT e.*,j.title,j.url,j.company_name FROM job_events e JOIN v_active_matched_jobs j ON j.id=e.job_id WHERE notified_at IS NULL;
INSERT OR IGNORE INTO platforms(code,name) VALUES('workday','Workday'),('greenhouse','Greenhouse'),('lever','Lever');
UPDATE search_targets SET is_active=0 WHERE platform_id IN (SELECT id FROM platforms WHERE code='linkedin');
COMMIT;

CREATE TABLE IF NOT EXISTS collection_settings (
  code TEXT PRIMARY KEY REFERENCES platforms(code),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  minutes INTEGER NOT NULL DEFAULT 360 CHECK(minutes BETWEEN 15 AND 10080)
);
INSERT OR IGNORE INTO collection_settings(code) VALUES('workday'),('lever'),('greenhouse');
CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL,
  status INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
