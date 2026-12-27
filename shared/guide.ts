import { CARDS, Snapshot, squadAtExit } from "./game";
import { FLOOR5_INDEX } from "./floor5Mystery";
import { canRestorePower } from "./thriller";
import type { RoomSkin } from "./themes";

/** CCTV overlay label — Hindi. */
export function guideSpeaker(floor: number) {
  return `अज्ञात — कैमरा ${12 + (floor % 6)}`;
}

export interface GuideLine {
  text: string;
  speaker: string;
  whisper?: boolean;
}

function zone(rooms: RoomSkin[], f: number) {
  return rooms[f]?.name ?? `मंज़िल ${f + 1}`;
}

/** Hindi / Hinglish security-camera directions for HUD + TTS. */
export function securityGuideLine(
  snap: Snapshot,
  me: { f: number; status: string },
  ctx: { nearLift: boolean; stale: boolean },
): GuideLine | null {
  if (snap.phase !== "play" || me.status === "dead") return null;
  const rooms = snap.rooms;
  const speaker = guideSpeaker(me.f);

  if (ctx.stale) {
    return {
      speaker,
      text: "Seedhi bayein taraf lo — yahi chakkar me mat ghoomo. Access token khud nahi milega.",
      whisper: true,
    };
  }

  const missing = CARDS - snap.cards.length;
  if (!snap.hasFloor5Artifact && !snap.cards.includes(FLOOR5_INDEX)) {
    const wing = zone(rooms, FLOOR5_INDEX);
    return {
      speaker,
      text: `${wing} — Helix wing me drive dhoondo. Fuse box tab tak band, jab tak woh drive na mile.`,
      whisper: true,
    };
  }

  if (missing > 0) {
    const need = snap.cards.length
      ? `Agla token shayad ${zone(rooms, snap.cards[snap.cards.length - 1]! + 1)} ya kisi aur room me ho.`
      : "Upar wale rooms me jao — lobby ke alawa har zone me access token chhupa hai.";
    return { speaker, text: `${missing} room baaki. ${need}` };
  }

  if (!snap.hasFloor5Artifact) {
    return {
      speaker,
      text: `Pehle ${zone(rooms, FLOOR5_INDEX)} se Helix drive uthao — tabhi fuse box maanega.`,
    };
  }

  if (!snap.power) {
    return {
      speaker,
      text: canRestorePower({ cards: snap.cards, hasFloor5Artifact: snap.hasFloor5Artifact, power: snap.power })
        ? "Fuse box ready hai — E dabaye rakho, jab tak power wapas na aa jaye."
        : "Saare token mil gaye. Fuse room dhoondo aur power restore karo.",
    };
  }

  if (ctx.nearLift) {
    return {
      speaker,
      text: "Lift chal rahi hai. Neeche lobby jao — darwaza tabhi khulega jab sab saath hon.",
    };
  }

  if (me.f === 0) {
    return squadAtExit(snap.players)
      ? { speaker, text: "Sab exit pe hain — bahar nikal jao. Tumne kar dikhaya." }
      : { speaker, text: "Lobby exit pe ruko — kisi ko peeche mat chhodo.", whisper: true };
  }

  return {
    speaker,
    text: me.f > 0
      ? "Neeche seedhi ya lift — power aa gaya, lift chal rahi hai. Lobby exit hi rasta hai."
      : "Poori squad front door pe ikattha karo.",
  };
}

/** Match-start line (Hindi). */
export const GUIDE_MATCH_START: GuideLine = {
  speaker: guideSpeaker(0),
  text: "Night shift shuru. Har room ka access token lo, phir power, phir lobby se bahar. Main dekh raha hoon.",
};

/** Floor-change prompt. */
export function guideFloorChange(f: number, roomName: string): GuideLine {
  return f === 0
    ? {
        speaker: guideSpeaker(0),
        text: "Lobby zone — exit tab tak band jab tak poori squad saath na ho.",
      }
    : {
        speaker: guideSpeaker(f),
        text: `Ab tum ${roomName} zone me ho. Seedhi bayein taraf — lift tab tak band, jab tak power wapas nahi.`,
      };
}