import { CARDS, Snapshot, STREET_F, squadAtExit } from "./game";
import { FLOOR5_INDEX } from "./floor5Mystery";
import { canRestorePower } from "./thriller";
import type { RoomSkin } from "./themes";

/** CCTV overlay label — Hindi. */
export function guideSpeaker(floor: number) {
  if (floor === STREET_F) return "अज्ञात — बाहर CAM";
  return `अज्ञात — कैमरा ${12 + (Math.max(0, floor) % 6)}`;
}

export interface GuideLine {
  text: string;
  speaker: string;
  whisper?: boolean;
}

function zone(rooms: RoomSkin[], f: number) {
  if (f === STREET_F) return "Connaught Courtyard";
  return rooms[f]?.name ?? `zone ${f + 1}`;
}

/** Short, crisp Hindi — security command tone. */
export function securityGuideLine(
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: { nearLift: boolean; nearStairs: boolean; stale: boolean },
): GuideLine | null {
  if (snap.phase !== "play" || me.status === "dead") return null;
  const rooms = snap.rooms;
  const speaker = guideSpeaker(me.f);

  if (me.f === STREET_F) {
    return {
      speaker,
      text: "Bahar ho. Loot lo, par building ke andar wapas aao — seedhi se upar, tokens lo, power on, phir exit.",
      whisper: true,
    };
  }

  if (ctx.stale) {
    return {
      speaker,
      text: "Seedhi pakdo. Left core — upar jaao. Lift band hai jab tak power nahi.",
      whisper: true,
    };
  }

  const missing = CARDS - snap.cards.length;
  if (!snap.hasFloor5Artifact && !snap.cards.includes(FLOOR5_INDEX)) {
    const wing = zone(rooms, FLOOR5_INDEX);
    return {
      speaker,
      text: `${wing}. Helix drive pehle. Fuse tabhi khulega.`,
      whisper: true,
    };
  }

  if (missing > 0) {
    const hint = ctx.nearStairs
      ? "Seedhi se upar — agla room."
      : "Core ke paas seedhi dhundo — har room me token.";
    return { speaker, text: `${missing} room baaki. ${hint}` };
  }

  if (!snap.hasFloor5Artifact) {
    return {
      speaker,
      text: `Helix drive. ${zone(rooms, FLOOR5_INDEX)}. Bina iske power nahi milega.`,
    };
  }

  if (!snap.power) {
    return {
      speaker,
      text: canRestorePower({ cards: snap.cards, hasFloor5Artifact: snap.hasFloor5Artifact, power: snap.power })
        ? "Fuse box. E dabaye rakho. Jaldi."
        : "Fuse room. Power restore karo.",
    };
  }

  if (ctx.nearLift) {
    return {
      speaker,
      text: "Lift chal rahi hai. Neeche lobby — sab saath, phir bahar.",
    };
  }

  if (me.f === 0) {
    if (squadAtExit(snap.players)) {
      return { speaker, text: "Exit khula. Niklo. Ab." };
    }
    return {
      speaker,
      text: "Lobby. Exit ke paas ruko. Ya courtyard se loot — phir wapas andar.",
      whisper: true,
    };
  }

  return {
    speaker,
    text: snap.power
      ? "Power on. Seedhi ya lift — neeche lobby. Exit."
      : "Neeche jao. Seedhi left core. Lift tab tak mat socho.",
  };
}

export const GUIDE_MATCH_START: GuideLine = {
  speaker: guideSpeaker(0),
  text: "Sun. Dus minute. Har room ka token. Helix drive. Power. Sab saath bahar. Main dekh raha hoon.",
};

export function guideFloorChange(f: number, roomName: string): GuideLine {
  if (f === STREET_F) {
    return {
      speaker: guideSpeaker(STREET_F),
      text: "Courtyard. Khula area. Andar wapas — main entrance.",
    };
  }
  if (f === 0) {
    return {
      speaker: guideSpeaker(0),
      text: "Lobby. Courtyard side se andar aao. Exit tab tak band.",
    };
  }
  return {
    speaker: guideSpeaker(f),
    text: `${roomName}. Seedhi left core — upar ya neeche. Lift = power ke baad.`,
  };
}