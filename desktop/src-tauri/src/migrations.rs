use crate::domain::{AppError, Result};
use rusqlite::{Connection, OptionalExtension};
use std::path::{Path, PathBuf};

pub struct Migration {
    pub version: i64,
    pub name: &'static str,
    pub sql: &'static str,
}

/// Add a step by appending one SQL file and one line. Do not edit the runner.
pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "001_initial",
        sql: include_str!("../migrations/001_initial.sql"),
    },
    Migration {
        version: 2,
        name: "002_app_meta",
        sql: include_str!("../migrations/002_app_meta.sql"),
    },
    Migration {
        version: 3,
        name: "003_telemetry",
        sql: include_str!("../migrations/003_telemetry.sql"),
    },
    Migration {
        version: 4,
        name: "004_programs",
        sql: include_str!("../migrations/004_programs.sql"),
    },
];

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
const KEEP_BACKUPS: usize = 3;

pub fn migrate(conn: &mut Connection, path: &Path) -> Result<()> {
    migrate_steps(conn, path, MIGRATIONS)
}

pub fn migrate_steps(conn: &mut Connection, path: &Path, steps: &[Migration]) -> Result<()> {
    validate(steps)?;
    let version: i64 = conn
        .query_row("PRAGMA user_version", [], |row| row.get(0))
        .map_err(|_| AppError::local())?;
    let latest = steps.len() as i64;
    if version > latest {
        return Err(AppError::new(
            "database_version",
            "This workspace was created by a newer AffGrowKit version.",
        ));
    }
    for step in steps.iter().filter(|step| step.version > version) {
        apply_step(conn, path, steps, step)?;
    }
    Ok(())
}

fn validate(steps: &[Migration]) -> Result<()> {
    for (index, step) in steps.iter().enumerate() {
        if step.version != index as i64 + 1 || step.name.is_empty() {
            return Err(AppError::new(
                "database_migration",
                "The database upgrade list is misconfigured. AffGrowKit did not change your data.",
            ));
        }
    }
    Ok(())
}

fn apply_step(
    conn: &mut Connection,
    path: &Path,
    steps: &[Migration],
    step: &Migration,
) -> Result<()> {
    if !is_memory(path) {
        let dest = backup_path(path, step.version);
        backup_database(conn, &dest).map_err(|_| {
            AppError::new(
                "database_migration",
                &format!(
                    "Could not back up the database before upgrade step {}. Your saved data was left unchanged.",
                    step.version
                ),
            )
        })?;
        prune_backups(path);
    }
    let tx = conn
        .transaction()
        .map_err(|_| migration_failed(step, "Could not start a transaction."))?;
    if let Err(error) = tx.execute_batch(step.sql) {
        return Err(migration_failed(step, &error.to_string()));
    }
    if ledger_exists(&tx).map_err(|error| migration_failed(step, &error.to_string()))? {
        for done in steps.iter().filter(|item| item.version <= step.version) {
            tx.execute(
                "INSERT INTO schema_migrations(version,name,applied_at,app_version) VALUES(?,?,datetime('now'),?) ON CONFLICT(version) DO NOTHING",
                (done.version, done.name, APP_VERSION),
            )
            .map_err(|error| migration_failed(step, &error.to_string()))?;
        }
    }
    tx.execute_batch(&format!("PRAGMA user_version={};", step.version))
        .map_err(|error| migration_failed(step, &error.to_string()))?;
    tx.commit()
        .map_err(|error| migration_failed(step, &error.to_string()))?;
    Ok(())
}

fn ledger_exists(conn: &Connection) -> rusqlite::Result<bool> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'",
            [],
            |_| Ok(1),
        )
        .optional()?
        .is_some())
}

fn migration_failed(step: &Migration, detail: &str) -> AppError {
    let detail = detail.split_whitespace().collect::<Vec<_>>().join(" ");
    let detail: String = detail.chars().take(240).collect();
    AppError::new(
        "database_migration",
        &format!(
            "Database upgrade failed at step {} ({}). Your saved data was left unchanged. {detail}",
            step.version, step.name
        ),
    )
}

fn is_memory(path: &Path) -> bool {
    path == Path::new(":memory:") || path.as_os_str().is_empty()
}

fn backup_path(db: &Path, version: i64) -> PathBuf {
    let name = db.file_name().unwrap_or_default().to_string_lossy();
    db.with_file_name(format!("{name}.before-v{version}.db"))
}

fn backup_database(conn: &Connection, dest: &Path) -> std::result::Result<(), String> {
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
    }
    let partial = dest.with_extension("partial");
    if partial.exists() {
        std::fs::remove_file(&partial).map_err(|error| error.to_string())?;
    }
    let mut destination = Connection::open(&partial).map_err(|error| error.to_string())?;
    {
        let backup = rusqlite::backup::Backup::new(conn, &mut destination)
            .map_err(|error| error.to_string())?;
        loop {
            match backup.step(-1).map_err(|error| error.to_string())? {
                rusqlite::backup::StepResult::Done => break,
                rusqlite::backup::StepResult::Busy | rusqlite::backup::StepResult::Locked => {
                    std::thread::sleep(std::time::Duration::from_millis(25));
                }
                _ => {}
            }
        }
    }
    destination
        .close()
        .map_err(|(_, error)| error.to_string())?;
    if dest.exists() {
        std::fs::remove_file(dest).map_err(|error| error.to_string())?;
    }
    std::fs::rename(&partial, dest).map_err(|error| error.to_string())?;
    Ok(())
}

fn prune_backups(db: &Path) {
    let Some(dir) = db.parent().filter(|dir| !dir.as_os_str().is_empty()) else {
        return;
    };
    let Some(file_name) = db.file_name().and_then(|name| name.to_str()) else {
        return;
    };
    let prefix = format!("{file_name}.before-v");
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        let Some(version) = name
            .strip_prefix(&prefix)
            .and_then(|rest| rest.strip_suffix(".db"))
            .and_then(|number| number.parse::<i64>().ok())
        else {
            continue;
        };
        found.push((version, entry.path()));
    }
    found.sort_by_key(|(version, _)| std::cmp::Reverse(*version));
    for (_, path) in found.into_iter().skip(KEEP_BACKUPS) {
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_version(conn: &Connection) -> i64 {
        conn.query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap()
    }

    fn backup_names(dir: &Path, file: &str) -> Vec<String> {
        let mut names = std::fs::read_dir(dir)
            .unwrap()
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.starts_with(&format!("{file}.before-v")))
            .collect::<Vec<_>>();
        names.sort();
        names
    }

    #[test]
    fn empty_database_reaches_latest_and_second_open_is_a_no_op() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("fresh.sqlite3");
        let db = crate::db::Db::open(&path).unwrap();
        assert_eq!(user_version(&db.conn), MIGRATIONS.len() as i64);
        let rows: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(rows, MIGRATIONS.len() as i64);
        let names: Vec<String> = db
            .conn
            .prepare("SELECT name FROM schema_migrations ORDER BY version")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<std::result::Result<_, _>>()
            .unwrap();
        assert_eq!(
            names,
            vec![
                "001_initial",
                "002_app_meta",
                "003_telemetry",
                "004_programs"
            ]
        );
        let backups = backup_names(temp.path(), "fresh.sqlite3");
        drop(db);
        let db = crate::db::Db::open(&path).unwrap();
        assert_eq!(user_version(&db.conn), 4);
        let rows: i64 = db
            .conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(rows, 4);
        drop(db);
        assert_eq!(backup_names(temp.path(), "fresh.sqlite3"), backups);
    }

    #[test]
    fn version_011_database_keeps_rows_when_upgraded() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("legacy.sqlite3");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(include_str!("../migrations/001_initial.sql"))
                .unwrap();
            conn.execute_batch("PRAGMA user_version=1;").unwrap();
            conn.execute(
                "INSERT INTO projects(id,name,program_url,network,commission_notes) VALUES(1,'Sample','https://example.test','net','note')",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO settings(key,value) VALUES('brake_days','3')",
                [],
            )
            .unwrap();
        }
        let db = crate::db::Db::open(&path).unwrap();
        assert_eq!(user_version(&db.conn), 4);
        let name: String = db
            .conn
            .query_row("SELECT project_name FROM programs WHERE id=1", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(name, "Sample");
        let domain: String = db
            .conn
            .query_row("SELECT domain FROM programs WHERE id=1", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(domain, "example.test");
        assert_eq!(db.setting("brake_days", "").unwrap(), "3");
        let recorded: String = db
            .conn
            .query_row(
                "SELECT name FROM schema_migrations WHERE version=2",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(recorded, "002_app_meta");
        assert!(path.with_file_name("legacy.sqlite3.before-v2.db").exists());
        assert!(path.with_file_name("legacy.sqlite3.before-v3.db").exists());
        assert!(path.with_file_name("legacy.sqlite3.before-v4.db").exists());
        assert!(!path.with_file_name("legacy.sqlite3.before-v1.db").exists());
    }

    #[test]
    fn version_3_database_keeps_the_program_and_its_campaign_links() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("lead.sqlite3");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(include_str!("../migrations/001_initial.sql"))
                .unwrap();
            conn.execute_batch(include_str!("../migrations/002_app_meta.sql"))
                .unwrap();
            conn.execute_batch(include_str!("../migrations/003_telemetry.sql"))
                .unwrap();
            conn.execute_batch("PRAGMA user_version=3;").unwrap();
            conn.execute(
                "INSERT INTO projects(id,name,program_url,network,commission_notes) VALUES(7,'Lead shop','https://www.Lead.example/ref','Impact','pays net 30')",
                [],
            )
            .unwrap();
            for index in 0..242 {
                conn.execute(
                    "INSERT INTO campaigns(customer_id,campaign_id,project_id,report_json,brake_on) VALUES('100',?,?, '{\"status\":\"PAUSED\"}',0)",
                    rusqlite::params![format!("c{index}"), 7],
                )
                .unwrap();
            }
        }
        let db = crate::db::Db::open(&path).unwrap();
        assert_eq!(user_version(&db.conn), 4);
        let row: (String, String, String, String) = db
            .conn
            .query_row(
                "SELECT project_name, domain, platform, notes FROM programs WHERE id=7",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            row,
            (
                "Lead shop".into(),
                "lead.example".into(),
                "Impact".into(),
                "pays net 30".into()
            )
        );
        let status: String = db
            .conn
            .query_row("SELECT status FROM programs WHERE id=7", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(status, "CAMPAIGNING");
        let linked: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM campaigns WHERE project_id=7",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(linked, 242);
        let projects: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='projects'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(projects, 0);
    }

    #[test]
    fn failed_step_rolls_back_and_keeps_the_backup() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("broken.sqlite3");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(include_str!("../migrations/001_initial.sql"))
                .unwrap();
            conn.execute_batch("PRAGMA user_version=1;").unwrap();
            conn.execute(
                "INSERT INTO settings(key,value) VALUES('brake_days','3')",
                [],
            )
            .unwrap();
        }
        let steps = [
            Migration {
                version: 1,
                name: "001_initial",
                sql: include_str!("../migrations/001_initial.sql"),
            },
            Migration {
                version: 2,
                name: "002_bad",
                sql: "INSERT INTO settings(key,value) VALUES('should_rollback','yes'); NOT_SQL;",
            },
        ];
        let mut conn = Connection::open(&path).unwrap();
        let error = migrate_steps(&mut conn, &path, &steps).unwrap_err();
        assert_eq!(error.code, "database_migration");
        assert!(error.message.contains("002_bad"));
        assert_eq!(user_version(&conn), 1);
        let leftover: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key='should_rollback'",
                [],
                |row| row.get(0),
            )
            .optional()
            .unwrap();
        assert_eq!(leftover, None);
        let brake: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key='brake_days'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(brake, "3");
        assert!(path.with_file_name("broken.sqlite3.before-v2.db").exists());
        drop(conn);
        let mut conn = Connection::open(&path).unwrap();
        let error = migrate_steps(&mut conn, &path, &steps).unwrap_err();
        assert_eq!(error.code, "database_migration");
        assert_eq!(user_version(&conn), 1);
    }

    #[test]
    fn newer_database_is_rejected() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("newer.sqlite3");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("PRAGMA user_version=99;").unwrap();
        drop(conn);
        let error = match crate::db::Db::open(&path) {
            Err(error) => error,
            Ok(_) => panic!("newer database was opened"),
        };
        assert_eq!(error.code, "database_version");
        let conn = Connection::open(&path).unwrap();
        assert_eq!(user_version(&conn), 99);
        assert!(backup_names(temp.path(), "newer.sqlite3").is_empty());
    }

    #[test]
    fn only_three_newest_backups_are_kept() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("many.sqlite3");
        let steps = [
            Migration {
                version: 1,
                name: "001_step",
                sql: "SELECT 1;",
            },
            Migration {
                version: 2,
                name: "002_step",
                sql: "SELECT 1;",
            },
            Migration {
                version: 3,
                name: "003_step",
                sql: "SELECT 1;",
            },
            Migration {
                version: 4,
                name: "004_step",
                sql: "SELECT 1;",
            },
        ];
        let mut conn = Connection::open(&path).unwrap();
        migrate_steps(&mut conn, &path, &steps).unwrap();
        assert_eq!(user_version(&conn), 4);
        assert_eq!(
            backup_names(temp.path(), "many.sqlite3"),
            vec![
                "many.sqlite3.before-v2.db",
                "many.sqlite3.before-v3.db",
                "many.sqlite3.before-v4.db",
            ]
        );
    }
}
