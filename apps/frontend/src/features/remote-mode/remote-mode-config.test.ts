import { describe, expect, it } from "vitest";
import {
  parseRemoteModeConfig,
  serializeRemoteModeConfig,
  shouldOfferRemoteMode,
} from "./remote-mode-config";

describe("parseRemoteModeConfig", () => {
  it("parses a local config", () => {
    expect(parseRemoteModeConfig(JSON.stringify({ mode: "local" }))).toEqual({
      mode: "local",
    });
  });

  it("parses a remote config", () => {
    expect(
      parseRemoteModeConfig(
        JSON.stringify({ mode: "remote", baseUrl: "https://wealth.example.com" }),
      ),
    ).toEqual({ mode: "remote", baseUrl: "https://wealth.example.com" });
  });

  it.each([
    [null],
    [undefined],
    [""],
    ["not json"],
    [JSON.stringify({})],
    [JSON.stringify({ mode: "remote" })],
    [JSON.stringify({ mode: "remote", baseUrl: "" })],
    [JSON.stringify({ mode: "remote", baseUrl: 42 })],
    [JSON.stringify({ mode: "other" })],
  ])("rejects %s", (raw) => {
    expect(parseRemoteModeConfig(raw)).toBeNull();
  });

  it("ignores an extra baseUrl on a local config", () => {
    expect(
      parseRemoteModeConfig(
        JSON.stringify({ mode: "local", baseUrl: "https://wealth.example.com" }),
      ),
    ).toEqual({ mode: "local" });
  });

  it("round-trips through serialize", () => {
    const config = { mode: "remote", baseUrl: "https://wealth.example.com" } as const;
    expect(parseRemoteModeConfig(serializeRemoteModeConfig(config))).toEqual(config);
  });
});

describe("shouldOfferRemoteMode", () => {
  it("offers only a web build inside the Tauri shell", () => {
    expect(shouldOfferRemoteMode("web", true)).toBe(true);
    expect(shouldOfferRemoteMode("web", false)).toBe(false);
    expect(shouldOfferRemoteMode("tauri", true)).toBe(false);
    expect(shouldOfferRemoteMode("tauri", false)).toBe(false);
  });
});
