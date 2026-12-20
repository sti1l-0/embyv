/**
 * Lightweight runtime platform detection for Tauri Desktop vs. Mobile (iOS / iPadOS / Android).
 * Note: iPadOS Safari/WKWebView often reports "Macintosh" in `navigator.userAgent`,
 * so we also check `navigator.maxTouchPoints > 1`.
 */
export function isIosPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1) return true;
  return false;
}

export function isAndroidPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
}

export function isMobilePlatform(): boolean {
  return isIosPlatform() || isAndroidPlatform();
}
