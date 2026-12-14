"use client";

import { type ChangeEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { Banner, Button } from "@/components/ui";
import { useLanguage } from "@/i18n/LanguageProvider";
import { prepareAudioFile } from "@/lib/asr/audioFile";
import { TranscribeError, transcribeClip } from "@/lib/asr/client";
import type { MajlisApi } from "@/lib/majlis/client";
import {
  type ClipSegment,
  clipLines,
  deleteClip,
  getClip,
  listClips,
  prepareBatches,
  putClip,
  type SavedClip,
} from "@/lib/majlis/clips";
import { READING_LANGUAGES } from "@/lib/majlis/languages";
import { PREPARE_BATCH_LINES } from "@/lib/majlis/limits";
import type { TranslateShortfall } from "@/lib/majlis/types";
import type { ClipPlayerState } from "@/lib/majlis/useClipPlayer";
import styles from "./Host.module.css";

type Props = {
  api: Pick<MajlisApi, "prepare">;
  roomId: string;
  token: string;
  asrUrl: string | null;
  practice: boolean;
  player: {
    state: ClipPlayerState;
    play: (clip: { url: string; segments: readonly ClipSegment[] }) => void;
    stop: () => void;
  };
  // Stops the microphone before the clip plays.
  onBeforePlay: () => void;
};

type Active = { id: string; name: string; duration: number; segments: ClipSegment[]; url: string };

type Prepared = { ready: number; total: number; reason: TranslateShortfall | null };

type Phase = "loading" | "idle" | "writing" | "translating";

const ALL_LANGUAGES = READING_LANGUAGES.map((language) => language.code);

function lengthOf(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function activeFrom(clip: SavedClip): Active {
  const url = URL.createObjectURL(new Blob([clip.audio], { type: clip.type || "audio/wav" }));
  return { id: clip.id, name: clip.name, duration: clip.duration, segments: clip.segments, url };
}

/**
 * The backup for the day: a recorded clip whose captions are written once,
 * kept on this device, and played aloud with its lines going to the room
 * as the audio reaches them. Each time a room opens, the clip's
 * translations are prepared on the server, which costs nothing when they
 * were prepared in the last 24 hours.
 */
export function ClipPanel({ api, roomId, token, asrUrl, practice, player, onBeforePlay }: Props) {
  const { t, plural } = useLanguage();
  const fileId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [active, setActive] = useState<Active | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const activeUrl = useRef<string | null>(null);

  const show = useCallback((next: Active | null) => {
    if (activeUrl.current !== null) URL.revokeObjectURL(activeUrl.current);
    activeUrl.current = next?.url ?? null;
    setActive(next);
  }, []);

  const prepareTranslations = useCallback(
    async (segments: readonly ClipSegment[]) => {
      setPhase("translating");
      let ready = 0;
      let total = 0;
      let reason: TranslateShortfall | null = null;
      for (const batch of prepareBatches(segments, PREPARE_BATCH_LINES)) {
        try {
          const answer = await api.prepare(roomId, token, batch, ALL_LANGUAGES);
          ready += answer.ready;
          total += answer.total;
          reason ??= answer.reason;
        } catch {
          total += batch.length;
          reason ??= "failed";
        }
        setPrepared({ ready, total, reason });
      }
      setPhase("idle");
    },
    [api, roomId, token],
  );

  // The clip kept on this device, with its translations prepared for this
  // room.
  useEffect(() => {
    let gone = false;
    const load = async () => {
      try {
        const clips = await listClips();
        const latest = clips[0] ? await getClip(clips[0].id) : null;
        if (gone) return;
        if (latest === null) {
          setPhase("idle");
          return;
        }
        show(activeFrom(latest));
        await prepareTranslations(latest.segments);
      } catch {
        if (!gone) setPhase("idle");
      }
    };
    void load();
    return () => {
      gone = true;
    };
  }, [prepareTranslations, show]);

  useEffect(
    () => () => {
      if (activeUrl.current !== null) URL.revokeObjectURL(activeUrl.current);
    },
    [],
  );

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    if (practice || asrUrl === null) {
      setError(t.majlis.clipNoService);
      return;
    }
    const checked = prepareAudioFile(file);
    if (!checked.ok) {
      setError(t.clip.errors[checked.problem]);
      return;
    }
    player.stop();
    setPhase("writing");
    try {
      const transcript = await transcribeClip(asrUrl, checked.file);
      const segments = transcript.segments
        .map((segment) => ({ start: segment.start, end: segment.end, text: segment.text.trim() }))
        .filter((segment) => segment.text !== "");
      if (segments.length === 0) {
        setError(t.majlis.clipNoSpeech);
        setPhase("idle");
        return;
      }
      const clip: SavedClip = {
        id: crypto.randomUUID(),
        name: file.name,
        duration: transcript.duration,
        segments,
        modelId: transcript.model_id,
        savedAt: new Date().toISOString(),
        type: checked.file.type,
        audio: await file.arrayBuffer(),
      };
      try {
        // One clip is kept: the new one replaces the one before.
        for (const old of await listClips()) await deleteClip(old.id);
        await putClip(clip);
        setMemoryOnly(false);
      } catch {
        setMemoryOnly(true);
      }
      show(activeFrom(clip));
      setPrepared(null);
      await prepareTranslations(segments);
    } catch (failure) {
      setError(failure instanceof TranscribeError ? t.clip.errors[failure.code] : t.clip.otherProblem);
      setPhase("idle");
    }
  };

  const remove = async () => {
    if (active === null) return;
    player.stop();
    try {
      await deleteClip(active.id);
    } catch {
      // Already gone or storage blocked: the page forgets it either way.
    }
    show(null);
    setPrepared(null);
  };

  const playing = player.state.phase === "playing";
  const lines = active === null ? 0 : clipLines(active.segments).length;

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t.majlis.clipIntro}</p>
      {active !== null ? (
        <div className={styles.clip}>
          <p className={styles.clipName} dir="auto">
            {active.name}
          </p>
          <p className={styles.hint}>
            {t.majlis.clipSummary
              .replace("{lines}", plural(t.majlis.clipLines, lines))
              .replace("{length}", lengthOf(active.duration))}
          </p>
          {phase === "translating" ? (
            <Banner tone="waking">{t.majlis.preparingTranslations}</Banner>
          ) : prepared !== null ? (
            <p className={styles.hint} role="status">
              {t.majlis.translationsReady
                .replace("{ready}", String(prepared.ready))
                .replace("{total}", String(prepared.total))}
            </p>
          ) : null}
          {prepared?.reason ? <Banner tone="info">{t.majlis.translationsShort[prepared.reason]}</Banner> : null}
          {memoryOnly ? <Banner tone="info">{t.majlis.clipNotKept}</Banner> : null}
          {playing ? (
            <p className={styles.activity} role="status">
              {t.majlis.clipPlaying
                .replace("{sent}", String(player.state.sent))
                .replace("{total}", String(player.state.total))}
            </p>
          ) : player.state.phase === "ended" ? (
            <p className={styles.activity} role="status">
              {t.majlis.clipEnded}
            </p>
          ) : player.state.phase === "error" ? (
            <Banner tone="error">{t.majlis.micErrors.clip_unreadable}</Banner>
          ) : null}
          <div className={styles.panelActions}>
            {playing ? (
              <Button variant="dark" icon="stop" onClick={player.stop}>
                {t.majlis.stopClip}
              </Button>
            ) : (
              <Button
                variant="dark"
                icon="play"
                disabled={phase === "writing"}
                onClick={() => {
                  onBeforePlay();
                  player.play({ url: active.url, segments: active.segments });
                }}
              >
                {t.majlis.playClip}
              </Button>
            )}
            <Button variant="textDark" icon="trash" onClick={() => void remove()} disabled={playing}>
              {t.majlis.removeClip}
            </Button>
          </div>
        </div>
      ) : null}
      {phase === "writing" ? <Banner tone="waking">{t.majlis.writingCaptions}</Banner> : null}
      {error !== null ? <Banner tone="error">{error}</Banner> : null}
      <div className={styles.panelActions}>
        <input
          ref={input}
          id={fileId}
          className="sr-only"
          type="file"
          accept="audio/*"
          onChange={(event) => void onFile(event)}
          disabled={phase === "writing" || playing}
        />
        <Button
          variant={active === null ? "dark" : "textDark"}
          icon="upload"
          onClick={() => input.current?.click()}
          disabled={phase === "writing" || playing}
        >
          {t.majlis.chooseClip}
        </Button>
        <p className={styles.hint}>{t.majlis.clipLimits}</p>
      </div>
    </div>
  );
}
