// Remote Mode configuration: which mode this installation runs in, and —
// for Remote Mode — which server origin the web adapter talks to.
//
// The config lives in the Tauri secure store (OS keychain / credential
// manager / Android keystore) via the `get/set/clear_remote_mode_config`
// Tauri commands, NOT in Settings/SQLite: settings live in the database the
// remote mode is trying to reach (chicken-and-egg), and the value is
// per-installation, not per-profile. The existing profile-scoped
// `set_secret` command cannot serve this: it needs a profile, and no profile
// exists yet at first run.

import { invoke } from "@tauri-apps/api/core";

export type RemoteModeConfig = { mode: "local" } | { mode: "remote"; baseUrl: string };

/** Parse a stored config value; null when absent, corrupt, or unknown. */
export function parseRemoteModeConfig(raw: unknown): RemoteModeConfig | null {
  if (typeof raw !== "string" || !raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as { mode?: unknown; baseUrl?: unknown };
  if (record.mode === "local") return { mode: "local" };
  if (record.mode === "remote") {
    if (typeof record.baseUrl !== "string" || !record.baseUrl) return null;
    return { mode: "remote", baseUrl: record.baseUrl };
  }
  return null;
}

export function serializeRemoteModeConfig(config: RemoteModeConfig): string {
  return JSON.stringify(config);
}

/**
 * True when the frontend runs inside a Tauri WebView. The Tauri IPC bridge
 * (`window.__TAURI_INTERNALS__`) is only present there; a plain browser
 * never has it.
 */
export function isTauriShell(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Pure decision helper, kept separate so tests can cover it without a build. */
export function shouldOfferRemoteMode(buildTarget: string, inTauriShell: boolean): boolean {
  // Remote Mode only exists for a web build bundled in the Tauri shell
  // (BUILD_TARGET=web). A plain browser build has no secure store to keep
  // the server URL in, and a Tauri build already has its local database.
  return buildTarget === "web" && inTauriShell;
}

/** True when this build can offer Remote Mode at all. */
export function isRemoteModeBuild(): boolean {
  return shouldOfferRemoteMode(__BUILD_TARGET__, isTauriShell());
}

/**
 * Read the stored config from the Tauri secure store. Returns null when
 * nothing was stored, the store is unavailable, or this is not a Tauri shell.
 */
export async function loadRemoteModeConfig(): Promise<RemoteModeConfig | null> {
  try {
    const raw = await invoke<string | null>("get_remote_mode_config");
    return parseRemoteModeConfig(raw);
  } catch {
    return null;
  }
}

/** Persist the config in the Tauri secure store. */
export async function saveRemoteModeConfig(config: RemoteModeConfig): Promise<void> {
  await invoke("set_remote_mode_config", { config: serializeRemoteModeConfig(config) });
}

/** Remove the stored config from the Tauri secure store. */
export async function clearRemoteModeConfig(): Promise<void> {
  await invoke("clear_remote_mode_config");
}
