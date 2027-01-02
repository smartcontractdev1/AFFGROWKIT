#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod db;
mod domain;
mod gateway;
mod migrations;
mod program_store;
mod programs;
mod service;
mod telemetry;
mod updater;
use std::sync::{Arc, Mutex};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;
type Shared = Arc<Mutex<service::Service>>;
#[tauri::command]
async fn bootstrap(state: tauri::State<'_, Shared>) -> domain::Result<serde_json::Value> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        state
            .lock()
            .map_err(|_| domain::AppError::local())?
            .bootstrap()
    })
    .await
    .map_err(|_| domain::AppError::local())?
}
#[tauri::command]
async fn execute(
    state: tauri::State<'_, Shared>,
    action: String,
    payload: serde_json::Value,
) -> domain::Result<serde_json::Value> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        state
            .lock()
            .map_err(|_| domain::AppError::local())?
            .execute(&action, payload)
    })
    .await
    .map_err(|_| domain::AppError::local())?
}
#[tauri::command]
async fn get_setting(
    state: tauri::State<'_, Shared>,
    key: String,
) -> domain::Result<serde_json::Value> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        state
            .lock()
            .map_err(|_| domain::AppError::local())?
            .get_setting(&key)
    })
    .await
    .map_err(|_| domain::AppError::local())?
}
#[tauri::command]
async fn set_setting(
    state: tauri::State<'_, Shared>,
    key: String,
    value: String,
) -> domain::Result<serde_json::Value> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        state
            .lock()
            .map_err(|_| domain::AppError::local())?
            .set_setting(&key, &value)
    })
    .await
    .map_err(|_| domain::AppError::local())?
}
#[tauri::command]
async fn report_ui_crash(state: tauri::State<'_, Shared>) -> domain::Result<()> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        state
            .lock()
            .map_err(|_| domain::AppError::local())?
            .note_error("ui_crash", "ui");
        Ok(())
    })
    .await
    .map_err(|_| domain::AppError::local())?
}
fn main() {
    telemetry::install_panic_hook();
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            updater::start(app.handle());
            let handle = app.handle().clone();
            let opener: service::BrowserOpener = Box::new(move |url| handle.opener().open_url(url, None::<&str>).map_err(|_| domain::AppError::new("browser_error", "Could not open your default browser. Check Windows default browser settings and try again.")));
            let service = service::Service::new(app.path().app_data_dir()?, opener).map_err(|_| {
                std::io::Error::other("Could not initialize AffGrowKit local storage.")
            })?;
            app.manage(Arc::new(Mutex::new(service)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            execute,
            get_setting,
            set_setting,
            report_ui_crash,
            updater::update_offer,
            updater::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Could not start AffGrowKit");
}
