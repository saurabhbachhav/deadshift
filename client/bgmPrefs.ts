const KEY = "deadshift-bgm-personal-mute";

export function isPersonalBgmMuted(): boolean {
  if (typeof sessionStorage === "undefined") return false;
  return sessionStorage.getItem(KEY) === "1";
}

export function setPersonalBgmMuted(muted: boolean) {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(KEY, muted ? "1" : "0");
}