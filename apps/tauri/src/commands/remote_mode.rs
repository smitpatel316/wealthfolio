// Remote Mode config commands: the mode choice (Local vs Remote) and the
// remote server origin for a web build bundled in the Tauri shell.
//
// These are deliberately app-level, not profile-scoped: the existing
// `set_secret` command needs a `ProfileAccess`, and no profile exists yet at
// first run — and the value selects which database the app talks to, so it
// cannot live in that database. The value is a small JSON string
// (`{"mode":"local"}` or `{"mode":"remote","baseUrl":"https://..."}`) kept in
// the OS keychain via the same `SecretStore` the profile registry uses, under
// the app identifier so dev builds keep their own entry.
use tauri::AppHandle;
use wealthfolio_core::secrets::{SecretStore, REMOTE_MODE_CONFIG_KEY, REMOTE_MODE_SESSION_KEY};

use crate::secret_store::shared_secret_store;

fn store(app: &AppHandle) -> std::sync::Arc<dyn SecretStore> {
    shared_secret_store(&app.config().identifier)
}

/// Validate the stored JSON shape before accepting it: an object with
/// `mode: "local"`, or `mode: "remote"` with a non-empty string `baseUrl`.
/// Anything else is refused rather than persisted.
fn validate_config(config: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(config).map_err(|_| "REMOTE_MODE_CONFIG_INVALID".to_string())?;
    let mode = value
        .get("mode")
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| "REMOTE_MODE_CONFIG_INVALID".to_string())?;
    match mode {
        "local" => Ok(()),
        "remote" => {
            let base_url = value.get("baseUrl").and_then(serde_json::Value::as_str);
            match base_url {
                Some(url) if !url.is_empty() => Ok(()),
                _ => Err("REMOTE_MODE_CONFIG_INVALID".to_string()),
            }
        }
        _ => Err("REMOTE_MODE_CONFIG_INVALID".to_string()),
    }
}

fn public_error(error: wealthfolio_core::errors::Error) -> String {
    error.public_error().error_code
}

#[tauri::command]
pub async fn get_remote_mode_config(app: AppHandle) -> Result<Option<String>, String> {
    store(&app)
        .get_secret(REMOTE_MODE_CONFIG_KEY)
        .map_err(public_error)
}

#[tauri::command]
pub async fn set_remote_mode_config(app: AppHandle, config: String) -> Result<(), String> {
    validate_config(&config)?;
    store(&app)
        .set_secret(REMOTE_MODE_CONFIG_KEY, &config)
        .map_err(public_error)
}

#[tauri::command]
pub async fn clear_remote_mode_config(app: AppHandle) -> Result<(), String> {
    store(&app)
        .delete_secret(REMOTE_MODE_CONFIG_KEY)
        .map_err(public_error)
}

/// Read the stored Remote Mode session token (Bearer JWT). Null when no
/// session was stored, e.g. before the first login in the shell.
#[tauri::command]
pub async fn get_remote_mode_session_token(app: AppHandle) -> Result<Option<String>, String> {
    store(&app)
        .get_secret(REMOTE_MODE_SESSION_KEY)
        .map_err(public_error)
}

/// Persist the Remote Mode session token. The token is a JWT minted by the
/// server at login; an empty value is refused rather than stored.
#[tauri::command]
pub async fn set_remote_mode_session_token(app: AppHandle, token: String) -> Result<(), String> {
    if token.trim().is_empty() {
        return Err("REMOTE_MODE_SESSION_INVALID".to_string());
    }
    store(&app)
        .set_secret(REMOTE_MODE_SESSION_KEY, &token)
        .map_err(public_error)
}

/// Remove the stored Remote Mode session token (logout / session expired).
#[tauri::command]
pub async fn clear_remote_mode_session_token(app: AppHandle) -> Result<(), String> {
    store(&app)
        .delete_secret(REMOTE_MODE_SESSION_KEY)
        .map_err(public_error)
}
