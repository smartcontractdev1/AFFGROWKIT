use crate::domain::{AppError, Result};
use crate::service::Service;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

fn note_update(app: &AppHandle, ok: bool) {
    let Some(state) = app.try_state::<Arc<Mutex<Service>>>() else {
        return;
    };
    let Ok(mut guard) = state.lock() else { return };
    if ok {
        guard.note_event("update_install");
    } else {
        guard.note_error("update_failed", "install_update");
    }
}

pub const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const LOG_LIMIT: u64 = 256 * 1024;

pub struct UpdateOffer {
    version: std::sync::Mutex<Option<String>>,
}

pub fn start(app: &AppHandle) {
    app.manage(UpdateOffer {
        version: std::sync::Mutex::new(None),
    });
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            if let Err(message) = check(&app).await {
                log_failure(&app, &message);
            }
            tokio::time::sleep(CHECK_INTERVAL).await;
        }
    });
}

async fn check(app: &AppHandle) -> std::result::Result<(), String> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| safe_error(&error.to_string()))?;
    match updater.check().await {
        Ok(Some(update)) => {
            let version = update.version.clone();
            if let Some(state) = app.try_state::<UpdateOffer>() {
                if let Ok(mut guard) = state.version.lock() {
                    *guard = Some(version.clone());
                }
            }
            let _ = app.emit(
                "update-available",
                serde_json::json!({ "version": version }),
            );
            Ok(())
        }
        Ok(None) => Ok(()),
        Err(error) => Err(safe_error(&error.to_string())),
    }
}

fn log_failure(app: &AppHandle, message: &str) {
    let Ok(dir) = app.path().app_data_dir() else {
        return;
    };
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("updater.log");
    if let Ok(meta) = std::fs::metadata(&path) {
        if meta.len() > LOG_LIMIT {
            let _ = std::fs::rename(&path, dir.join("updater.log.1"));
        }
    }
    let line = format!(
        "{} check_failed {message}\n",
        chrono::Utc::now().to_rfc3339()
    );
    let _ = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .and_then(|mut file| {
            use std::io::Write;
            file.write_all(line.as_bytes())
        });
}

fn safe_error(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.contains("bearer")
        || lower.contains("private key")
        || lower.contains("password")
        || lower.contains("tauri_signing")
    {
        return "Update check failed.".into();
    }
    let compact = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let compact: String = compact.chars().take(240).collect();
    if compact.is_empty() {
        "Update check failed.".into()
    } else {
        compact
    }
}

#[tauri::command]
pub fn update_offer(app: AppHandle) -> Option<String> {
    app.try_state::<UpdateOffer>()
        .and_then(|state| state.version.lock().ok().and_then(|guard| guard.clone()))
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<()> {
    let updater = app.updater().map_err(|_| {
        note_update(&app, false);
        AppError::new(
            "update_failed",
            "Could not start the updater. Your current version is unchanged.",
        )
    })?;
    let Some(update) = updater.check().await.map_err(|_| {
        note_update(&app, false);
        AppError::new(
            "update_failed",
            "Could not download the update. Check your connection and try again.",
        )
    })?
    else {
        return Err(AppError::new("update_none", "No update is available."));
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|_| {
            note_update(&app, false);
            AppError::new(
                "update_failed",
                "Could not install the update. Your current version is unchanged.",
            )
        })?;
    note_update(&app, true);
    app.restart();
}
