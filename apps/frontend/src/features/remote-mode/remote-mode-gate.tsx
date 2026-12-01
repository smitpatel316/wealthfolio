// First-run Remote Mode gate. Mounted above the auth provider in `App`, so
// no profile or settings load can run before the mode is decided.
//
// - Builds that cannot offer Remote Mode (plain browser, desktop Tauri)
//   render children unchanged with Local mode.
// - A web build inside the Tauri shell reads the stored mode from the Tauri
//   secure store: Remote with a server URL goes straight through (the remote
//   origin is installed into the web adapter first); nothing stored — or a
//   stored Local choice, which has no backend in this bundle — shows the
//   mode-choice screen.
import { clearRemoteBaseUrl, setRemoteBaseUrl } from "../../adapters/web/remote-base-url";
import { StartupScreen } from "@/components/startup-screen";
import { reloadApplication } from "@/lib/reload-application";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  isRemoteModeBuild,
  isTauriShell,
  loadRemoteModeConfig,
  saveRemoteModeConfig,
  clearRemoteModeConfig,
  type RemoteModeConfig,
} from "./remote-mode-config";
import { clearRemoteSessionToken } from "./remote-session-token";
import {
  exchangeOidcCode,
  hasStoredSessionToken,
  parseOidcReturnUrl,
} from "./oidc-return";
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
      } else {
        // Nothing stored — or a stored Local choice. Local mode has no
        // backend in this web bundle (the web adapter talks HTTP to a
        // configured origin; nothing serves /api/v1 at tauri://localhost),
        // so passing a stored Local choice through lands in an error
        // boundary. Show the choice screen instead; the stored value is
        // overwritten when the user connects to a server.
        setPhase("choose");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canUseRemoteMode]);

  // OIDC return: the deep link arrives while the app is running, or launched
  // it. Exchange the one-time code for the session token and reload so the
  // auth provider re-checks /auth/me with it. An error return goes back
  // through the bundle's ?oidc_error= path, which the auth provider already
  // surfaces on the login screen. The gate stays mounted for the life of the
  // app, so this listener covers every return.
  useEffect(() => {
    if (!canUseRemoteMode || !isTauriShell()) return;
    let cancelled = false;
    const consumed = new Set<string>();
    const handleReturn = async (raw: string) => {
      const parsed = parseOidcReturnUrl(raw);
      if (!parsed || cancelled) return;
      if ("error" in parsed) {
        window.location.assign(`/?oidc_error=${encodeURIComponent(parsed.error)}`);
        return;
      }
      if (consumed.has(parsed.code)) return;
      consumed.add(parsed.code);
      // A reload after an exchange replays the launch URL; the stored token
      // means the code is already spent.
      if (await hasStoredSessionToken()) return;
      try {
        await exchangeOidcCode(parsed.code);
        reloadApplication();
      } catch {
        // The code is single-use and short-lived; a stale replay lands on
        // the login screen, where the user can sign in again.
      }
    };
    const handleUrls = (urls: string[]) => {
      void Promise.all(urls.map(handleReturn));
    };
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrent } = await import("@tauri-apps/plugin-deep-link");
        const { listen } = await import("@tauri-apps/api/event");
        if (cancelled) return;
        handleUrls((await getCurrent()) ?? []);
        unlisten = await listen<string[]>("deep-link-received", (event) => {
          const payload = event.payload;
          handleUrls(Array.isArray(payload) ? payload : [payload]);
        });
      } catch {
        // No deep-link plugin in this shell — OIDC falls back to the
        // server-origin page, as before.
      }
    })();
    return () => {
      cancelled = true;
      try {
        unlisten?.();
      } catch {
        // Listener was never fully registered — safe to ignore.
      }
    };
  }, [canUseRemoteMode]);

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
    return <RemoteModeSetup onRemote={chooseRemote} />;
  }
  return <RemoteModeContext.Provider value={value}>{children}</RemoteModeContext.Provider>;
}
