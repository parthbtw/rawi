// Where the study clips come from. The start page of the study names the
// dataset, its creators and its licence, and links to both, as the licence
// of Mixat (CC BY-NC-SA 4.0) asks of anyone who shares its clips. The same
// credit is in CREDITS.txt next to the files in the clip store.

/** The copy of Mixat the clips were cut from. */
export const MIXAT_URL = "https://huggingface.co/datasets/sqrk/mixat-tri";

/** The licence of Mixat and of the clips. */
export const LICENCE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";

/**
 * The study plays its own copies of the clips, from the study folder of the
 * clip store: the same recordings set to one even volume (-18 LUFS), so the
 * quietest are as easy to hear on a phone as the loudest. The words and
 * their timing are unchanged. tools/level_clips.py makes the copies, and
 * CREDITS.txt in that folder says so.
 */
export const STUDY_AUDIO_FOLDER = "study";

/** The address of a study clip in the clip store. */
export function studyAudioUrl(samplesBaseUrl: string, clip: string): string {
  return `${samplesBaseUrl}/${STUDY_AUDIO_FOLDER}/${clip}.wav`;
}
