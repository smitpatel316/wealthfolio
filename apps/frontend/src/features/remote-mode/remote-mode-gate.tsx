// First-run Remote Mode gate. Mounted above the auth provider in `App`, so
// no profile or settings load can run before the mode is decided.
//
// - Builds that cannot offer Remote Mode (plain browser, desktop Tauri)
//   render children unchanged with Local mode.
// - A web build inside the Tauri shell reads the stored mode from the Tauri
//   secure store: Local or Remote with a server URL goes straight through
//   (the remote origin is installed into the web adapter first); nothing
//   stored yet shows the mode-choice screen.
import { clearRemoteBaseUrl, setRemoteBaseUrl } from "../../adapters/web/remote-base-url";
import { StartupScreen } from "@/components/startup-screen";
import { reloadApplication } from "@/lib/reload-application";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  isRemoteModeBuild,
  loadRemoteModeConfig,
  saveRemoteModeConfig,
  clearRemoteModeConfig,
  type RemoteModeConfig,
} from "./remote-mode-config";
import { clearRemoteSessionToken } from "./remote-session-token";
import { RemoteModeContext, type RemoteModeState } from "./remote-mode-context";
import { RemoteModeSetup } from "./remote-mode-setup";

export function RemoteModeGate({ children }: { children: ReactNode }) {
  const [canUseRemoteMode] = useState(isRemoteModeBuild);
  const [phase, setPhase] = useState<"checking" | "choose" | "ready">(
    canUseRemoteMode ? "checking" : "ready",
  );
  const [config, setConfig] = useState<RemoteModeConfig | null>(null);

  useEffect(() => {
    if (!canUseRemoteMode) return;
    let cancelled = false;
    void loadRemoteModeConfig().then((stored) => {
      if (cancelled) return;
      if (stored?.mode === "remote") {
        setRemoteBaseUrl(stored.baseUrl);
        setConfig(stored);
        setPhase("ready");
      } else if (stored?.mode === "local") {
        setConfig(stored);
        setPhase("ready");
      } else {
        setPhase("choose");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canUseRemoteMode]);

  const chooseLocal = useCallback(async () => {
    const next: RemoteModeConfig = { mode: "local" };
    await saveRemoteModeConfig(next);
    setConfig(next);
    setPhase("ready");
  }, []);

  const chooseRemote = useCallback(async (baseUrl: string) => {
    const next: RemoteModeConfig = { mode: "remote", baseUrl };
    await saveRemoteModeConfig(next);
    setRemoteBaseUrl(baseUrl);
    setConfig(next);
    setPhase("ready");
  }, []);

  const disconnect = useCallback(async () => {
    await clearRemoteModeConfig();
    // A stale token must not survive the disconnect: reconnecting to a
    // different server would otherwise send the old server's token first.
    await clearRemoteSessionToken();
    clearRemoteBaseUrl();
    // Reload back to the mode-choice screen; the in-memory profile session
    // and query caches must not survive the switch.
    reloadApplication();
  }, []);

  const value = useMemo<RemoteModeState>(
    () => ({
      isRemoteMode: config?.mode === "remote",
      baseUrl: config?.mode === "remote" ? config.baseUrl : null,
      canUseRemoteMode,
      config,
      disconnect,
    }),
    [config, canUseRemoteMode, disconnect],
  );

  if (phase === "checking") {
    return <StartupScreen />;
  }
  if (phase === "choose") {
    return <RemoteModeSetup onLocal={chooseLocal} onRemote={chooseRemote} />;
  }
  return <RemoteModeContext.Provider value={value}>{children}</RemoteModeContext.Provider>;
}
