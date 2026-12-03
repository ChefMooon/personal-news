import { app, BrowserWindow } from "electron";
import { IPC } from "../../shared/ipc-types";
import type { SyncStateSnapshot } from "../../shared/sync";
import { syncRegistry } from "./registry";

let initialized = false;

function broadcast(snapshot: SyncStateSnapshot): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed())
      window.webContents.send(IPC.SYNC_STATE_CHANGED, snapshot);
  }
}

export function initSyncBridge(): void {
  if (initialized) return;
  initialized = true;
  syncRegistry.subscribe(broadcast);
  app.on("before-quit", () => syncRegistry.abortAll());
}
