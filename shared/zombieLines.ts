// What the zombies are called and what they mutter. Keys match the game's zombie kinds.

export type TalkerId = "intern" | "runner" | "stalker";

export const ZOMBIE_NAMES: Record<TalkerId, string> = {
  intern: "Intern Zombie",
  runner: "Meeting Zombie",
  stalker: "Manager Boss",
};

export const ZOMBIE_LINES: Record<TalkerId, readonly string[]> = {
  intern: [
    "Sir, access nahi mila",
    "Is this a paid internship?",
    "It works on my machine",
    "Kahan save karna tha?",
    "I have one small doubt",
    "Certificate milega na?",
    "I pushed to main",
    "Lunch kab hai?",
  ],
  runner: [
    "You're on mute",
    "Can everyone see my screen?",
    "Let's take this offline",
    "Do minute lagega bas",
    "Let's circle back",
    "I have a hard stop",
    "Ek aur meeting",
    "Sorry, I was double booked",
  ],
  stalker: [
    "Quick sync!",
    "Got five minutes?",
    "Kal tak ho jayega na?",
    "Leaving early today?",
    "Any update on this?",
    "Please do the needful",
    "Let's connect on Friday, six PM",
    "Where is the deck?",
  ],
};

/** Added to the lines above in Monday Morning mode. */
export const MONDAY_LINES: Record<TalkerId, readonly string[]> = {
  intern: ["Aaj Monday hai kya?", "Password bhool gaya", "Weekend kahan gaya?"],
  runner: ["How was your weekend?", "Monday stand-up, sab aa jao", "Let's plan the week"],
  stalker: ["Happy Monday!", "Weekend khatam, kaam shuru", "Quick Monday sync!"],
};

/** Picks a line, avoiding the previous one so nobody repeats themselves. */
export function pickLine(who: TalkerId, monday: boolean, rng: () => number = Math.random, previous?: string): string {
  const all = monday ? [...ZOMBIE_LINES[who], ...MONDAY_LINES[who]] : ZOMBIE_LINES[who];
  const fresh = all.filter((line) => line !== previous);
  return fresh[Math.floor(rng() * fresh.length)];
}
