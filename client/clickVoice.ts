/** Short English hints on user click only — no automatic speech loops. */

function synth(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

export function stopUiSpeech() {
  synth()?.cancel();
}

export function speakUiHint(text: string) {
  const s = synth();
  const line = text.trim();
  if (!s || !line) return;
  s.cancel();
  const u = new SpeechSynthesisUtterance(line);
  u.lang = "en-US";
  const voices = s.getVoices();
  u.voice =
    voices.find((v) => /^en(-|_)US/i.test(v.lang)) ??
    voices.find((v) => /^en(-|_)GB/i.test(v.lang)) ??
    voices.find((v) => /^en/i.test(v.lang)) ??
    null;
  u.rate = 0.94;
  u.pitch = 0.88;
  u.volume = 0.86;
  s.speak(u);
}