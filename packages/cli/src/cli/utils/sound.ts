// Copyright (c) 2026 Open-i18n contributors. Apache-2.0.

import { exec } from "child_process";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Play a success/failure sound from the bundled assets. Best-effort: resolves
 * after the player exits or a 3s timeout, whichever comes first, so it never
 * blocks the command. Platform-specific players are tried in order.
 */
export function playSound(type: "success" | "failure"): Promise<void> {
  const platform = os.platform();

  return new Promise<void>((resolve) => {
    const assetDir = path.join(__dirname, "../assets");
    const soundFiles = [path.join(assetDir, `${type}.mp3`)];

    let command = "";

    if (platform === "linux") {
      command = soundFiles
        .map(
          (file) =>
            `mpg123 -q "${file}" 2>/dev/null || aplay "${file}" 2>/dev/null`,
        )
        .join(" || ");
    } else if (platform === "darwin") {
      command = soundFiles.map((file) => `afplay "${file}"`).join(" || ");
    } else if (platform === "win32") {
      command = `powershell -c "try { (New-Object Media.SoundPlayer '${soundFiles[1]}').PlaySync() } catch { Start-Process -FilePath '${soundFiles[0]}' -WindowStyle Hidden -Wait }"`;
    } else {
      command = soundFiles
        .map(
          (file) =>
            `aplay "${file}" 2>/dev/null || afplay "${file}" 2>/dev/null`,
        )
        .join(" || ");
    }

    exec(command, () => {
      resolve();
    });
    setTimeout(resolve, 3000);
  });
}
