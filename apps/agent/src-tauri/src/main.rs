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

    // Detect if the user uninstalled BOOM TEAM previously or just ran an interactive reinstall
    let (was_uninstalled, reopen_window_requested) = db::consume_reinstall_markers();
    if was_uninstalled {
        let reset_vault = vault.clone();
        rt.block_on(async move {
            let (ack, rx) = oneshot::channel();
            if reset_vault
                .tx
                .send(DbWriteCmd::ClearPairing {
                    reset_lock: true,
                    ack,
                })
                .await
                .is_ok()
            {
                let _ = rx.await;
            }
        });
    }

    let is_paired = !vault.get_kv("device_token").unwrap_or_default().is_empty();
    let show_window_on_boot = !is_paired || reopen_window_requested;
    updater::ensure_windows_autostart();
    if let Err(error) = db::sync_windows_lock_hash(vault.effective_lock_hash().as_deref()) {
        eprintln!("Could not mirror the admin password hash for Windows uninstall: {error}");
    }
    tracker::spawn_tracker_loop(vault.clone(), live.clone());
    capture::spawn_capture_loop(vault.clone(), live.clone());
    sync_engine::spawn_sync_loop(vault.clone(), live.clone());
    backfill::spawn_historical_backfill(vault.clone());
    spawn_retention_pruner(vault.clone());
    updater::spawn_auto_updater_loop(vault.clone());

    let app_state = AppState { vault, live };

    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .manage(app_state)
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(move |app| {
            if show_window_on_boot {
                if let Some(w) = app.get_webview_window("tray") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }

            // Keep a tray available even when a lock arrives after startup. The menu handler
            // checks the current policy hash before honoring Quit or Re-Pair.
            let lock_active = app.state::<AppState>().vault.effective_lock_hash().is_some();
            let show_item = MenuItem::with_id(app, "show", "Open BOOM TEAM", true, None::<&str>)?;
            let repair_item = MenuItem::with_id(app, "repair", "Re-Pair / Switch Account...", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &repair_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("main")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("tray") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "repair" => {
                        if let Some(w) = app.get_webview_window("tray") {
                            let _ = w.show();
                            let _ = w.set_focus();
                            let _ = w.emit("boomteam://re-pair", ());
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
            if lock_active {
                tray_builder = tray_builder.tooltip("BOOM TEAM (protected)");
            }
            let _tray = tray_builder.build(app)?;

            let tray_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    let state = tray_handle.state::<AppState>();
                    let visible =
                        state.vault.effective_lock_hash().is_some()
                            || state.vault.get_policy().mode == "visible"
                            || state.vault.get_kv("device_token").unwrap_or_default().is_empty();
                    drop(state);
                    if let Some(tray) = tray_handle.tray_by_id("main") {
                        let _ = tray.set_visible(visible);
                    }
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            });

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
            commands::verify_admin_password,
            commands::toggle_pause,
            commands::quit_with_password,
            commands::select_project_task,
            commands::submit_manual_time,
            commands::pair_with_code,
            commands::complete_pairing,
            commands::unpair_workstation,
            commands::hide_setup_window,
            commands::get_sync_deltas,
            commands::mark_synced_through,
            commands::get_full_screenshot,
            commands::apply_org_config,
            commands::check_agent_update,
            commands::open_web_dashboard,
        ])
        .run(tauri::generate_context!())
        .expect("error running PulseLite agent");
}
