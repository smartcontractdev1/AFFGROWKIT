#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod db;
mod domain;
mod gateway;
mod service;
use std::sync::{Arc, Mutex};
use tauri::Manager;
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
fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let service = service::Service::new(app.path().app_data_dir()?).map_err(|_| {
                std::io::Error::other("Could not initialize AffGrowKit local storage.")
            })?;
            app.manage(Arc::new(Mutex::new(service)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![bootstrap, execute])
        .run(tauri::generate_context!())
        .expect("Could not start AffGrowKit");
}
