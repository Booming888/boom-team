#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backfill;
mod capture;
mod commands;
mod db;
mod idle;
mod sync_engine;
mod tracker;
mod updater;

use std::sync::{Arc, RwLock};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tokio::sync::oneshot;
use url::Url;

use commands::AppState;
use db::{DbWriteCmd, VaultHandle};
use tracker::LiveTrackerState;

fn spawn_retention_pruner(vault: VaultHandle) {
    tokio::spawn(async move {
        loop {
            let days = vault.get_policy().retention_days;
            let (ack, _rx) = oneshot::channel();
            let _ = vault
                .tx
                .send(DbWriteCmd::PruneExpired {
                    retention_days: days,
                    ack,
                })
                .await;
            tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
        }
    });
}

fn handle_deep_link(app: &tauri::AppHandle, url_str: &str) {
    let Ok(parsed) = Url::parse(url_str) else { return };
    if parsed.scheme() != "boomteam" && parsed.scheme() != "pulselite" {
        return;
    }
    let mut company_id = String::new();
    let mut emp_id = String::new();
    let mut signaling = "https://pulselite-web.pages.dev".to_string();
    for (k, v) in parsed.query_pairs() {
        if k == "company" || k == "code" {
            company_id = v.trim().to_uppercase();
        } else if k == "emp" || k == "employeeCode" || k == "email" {
            emp_id = v.trim().to_string();
        } else if k == "signaling" {
            signaling = v.to_string();
        }
    }
    if company_id.len() >= 3 && !emp_id.is_empty() {
        let state = app.state::<AppState>();
        let vault = state.vault.clone();
        tauri::async_runtime::spawn(async move {
            let _ = commands::pair_with_code_internal(vault, signaling, company_id, emp_id).await;
        });
    }
}

fn main() {
    let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
    let _guard = rt.enter();

    let vault = db::spawn_vault().expect("Failed to initialize ~/.pulselite/vault.db");
    let live = Arc::new(RwLock::new(LiveTrackerState::default()));

    let is_paired = !vault.get_kv("device_token").unwrap_or_default().is_empty();
    let policy_mode = vault.get_policy().mode;

    updater::ensure_windows_autostart();
    db::sync_windows_lock_hash(vault.effective_lock_hash().as_deref());
    tracker::spawn_tracker_loop(vault.clone(), live.clone());
    capture::spawn_capture_loop(vault.clone(), live.clone());
    sync_engine::spawn_sync_loop(vault.clone(), live.clone());
    backfill::spawn_historical_backfill(vault.clone());
    spawn_retention_pruner(vault.clone());
    updater::spawn_auto_updater_loop();

    let app_state = AppState { vault, live };

    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .manage(app_state)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "tray" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            if !is_paired {
                if let Some(w) = app.get_webview_window("tray") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }

            if !is_paired || policy_mode == "visible" {
                let show_item = MenuItem::with_id(app, "show", "Open BOOM TEAM", true, None::<&str>)?;
                let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

                let mut tray_builder = TrayIconBuilder::with_id("main")
                    .menu(&menu)
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => {
                            if let Some(w) = app.get_webview_window("tray") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                        "quit" => {
                            let state = app.state::<AppState>();
                            if state.vault.effective_lock_hash().is_some() {
                                if let Some(w) = app.get_webview_window("tray") {
                                    let _ = w.show();
                                    let _ = w.set_focus();
                                    let _ = w.emit("boomteam://unlock-quit", ());
                                }
                            } else {
                                app.exit(0);
                            }
                        }
                        _ => {}
                    });
                if let Some(ic) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(ic);
                }
                let _tray = tray_builder.build(app)?;
            }

            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    handle_deep_link(&handle, url.as_str());
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_agent_snapshot,
            commands::get_sync_credentials,
            commands::toggle_pause,
            commands::set_local_lock_password,
            commands::quit_with_password,
            commands::select_project_task,
            commands::submit_manual_time,
            commands::pair_with_code,
            commands::complete_pairing,
            commands::hide_setup_window,
            commands::get_sync_deltas,
            commands::mark_synced_through,
            commands::get_full_screenshot,
            commands::apply_org_config,
            commands::open_web_dashboard,
        ])
        .run(tauri::generate_context!())
        .expect("error running PulseLite agent");
}
