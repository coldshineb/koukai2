const { execFileSync } = require("node:child_process");

/** Ensure Windows AppContainer sandbox SID (*S-1-15-2-1) has RX access on win-unpacked across restricted NTFS drives. */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== "win32" || !context.appOutDir) return;
  try {
    execFileSync("icacls", [context.appOutDir, "/grant", "*S-1-15-2-1:(OI)(CI)(RX)", "/Q"], { stdio: "inherit" });
  } catch (e) {
    console.warn("icacls ACL grant skipped:", e.message);
  }
};
