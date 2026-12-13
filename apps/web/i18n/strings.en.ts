// English interface text. The Arabic text for the same keys is in
// strings.ar.ts. Add a key here first, then the same key there.

/** Plural forms, picked with Intl.PluralRules. "{n}" is replaced by the number. */
export type Plural = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

/** Version of the Voice card consent text below; stored with every card. */
export const CONSENT_VERSION = 1;

export const en = {
  app: {
    name: "Rawi",
    tagline: "Captions for Emirati Arabic",
  },
  common: {
    loading: "Loading",
    wakingModel: "Waking the speech model. This usually takes about 30 seconds.",
    offline: "You are offline. Saved captions still work.",
    error: "Something went wrong.",
    tryAgain: "Try again",
    close: "Close",
    back: "Back",
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Could not copy. Select the text and copy it by hand.",
    share: "Share",
    more: "More",
    example: "Example",
    exampleComputerVoice: "Example, computer voice",
    savedCaptions: "Saved captions",
    empty: "Nothing here yet.",
    syntheticSpeech: "Synthetic speech",
    realSpeechMixat: "Real speech, from Mixat",
    chosenExamples: "Chosen examples where general speech models go wrong, not a sample of typical accuracy.",
  },
  language: {
    english: "English",
    arabic: "Arabic",
    appLanguage: "App language",
    readingLanguage: "Reading language",
    textSize: "Text size",
  },
  welcome: {
    menu: "Menu",
    headline: "Al Dhafra’s voices, understood.",
    sentence: "Rawi writes down Emirati speech as it is spoken, translates each line and explains the heritage words.",
    start: "Start listening",
    join: "Join a Majlis",
  },
  home: {
    search: "Search words and stories",
    joinMajlis: "Join a Majlis",
    passport: "Word passport",
    tabs: "Collections",
    words: "Words",
    stories: "Stories",
    places: "Places",
    voiceCards: "Your Voice cards",
    addVoiceCard: "Make a Voice card",
    actions: "Actions",
    listen: "Listen",
    majlis: "Majlis",
    voiceCard: "Voice card",
    passportTile: "Passport",
    moreTile: "More",
    viewAll: "View all",
    region: "Al Dhafra",
    heritageWords: {
      zero: "No heritage words",
      one: "1 heritage word",
      other: "{n} heritage words",
    } satisfies Plural,
  },
  voiceCard: {
    // Consent text version 1, drafted by the Voice card thread. The version
    // number is stored with every card together with the language shown.
    recordNotice: "Your voice is sent to Rawi's speech model to write the captions. Nothing is saved until you publish.",
    consentTitle: "Before you publish",
    consentPoints: {
      publicCard: "Your voice, the words, your name and place, and your WhatsApp number if you add one, go on a public card.",
      anyoneWithLink: "Anyone with the link or the QR code can see and hear it.",
      ownVoice: "Record only your own voice, or the voices of people who agreed.",
      translation: "The words, not your voice, are sent to a translation service to write the English lines.",
      deleteLink: "You get a private link that deletes the card and the recording at any time.",
    },
    agree: "I agree. Publish my card.",
    keepPrivateLink: "Keep this private link. Anyone who has it can delete your card.",
    // Voice card screens, drafted by the Voice card thread. common has
    // exampleComputerVoice, savedCaptions, wakingModel, tryAgain, copy and
    // share. The screens fill {n}, {name}, {url}, {model} and {date}.
    // Making a card
    makeTitle: "Make a Voice card",
    makeIntro: "Record up to 60 seconds about your craft, your stall or a story. Then check the words and publish.",
    start: "Start recording",
    stop: "Stop",
    secondsLeft: {
      one: "1 second left",
      other: "{n} seconds left",
    } satisfies Plural,
    weaving: "Your pattern weaves itself while you speak.",
    tooShort: "Record at least 1 second.",
    noWords: "No words were heard. Try again closer to the phone.",
    micBlocked: "Rawi cannot use the microphone. Allow it in the browser settings, then try again.",
    checkTitle: "Check the words",
    checkHint: "Tap a line to fix a wrong word.",
    edited: "Fixed by the speaker",
    recordAgain: "Record again",
    detailsTitle: "About you",
    name: "Your name",
    place: "Place",
    placeHint: "For example Liwa or Madinat Zayed",
    whatsapp: "WhatsApp number (optional)",
    whatsappHint: "Visitors can message you. The number shows on the public card.",
    nameMissing: "Add your name.",
    placeMissing: "Add a place.",
    whatsappInvalid: "This is not a phone number.",
    // Publishing
    publish: "Publish",
    steps: {
      saving: "Saving",
      uploading: "Sending your voice",
      weaving: "Weaving your pattern",
      done: "Your card is ready",
    },
    errors: {
      network: "The connection dropped. Check the signal and try again.",
      cardsFull: "Rawi cannot take more Voice cards right now. Try again tomorrow.",
      rateLimited: "Many cards were made from this network just now. Try again in a few minutes.",
      unavailable: "Voice cards are not available here yet.",
      audioInvalid: "The recording could not be used. Record again.",
    },
    // After publishing
    openCard: "Open my card",
    privateLinkTitle: "Your private link",
    copyPrivateLink: "Copy the private link",
    // The card page
    play: "Play",
    pause: "Pause",
    showQr: "Show the QR code",
    showCard: "Show the card",
    scanToListen: "Scan to listen",
    messageOnWhatsapp: "Message on WhatsApp",
    whatsappMessage: "Salam {name}, I listened to your Voice card on Rawi: {url}",
    heritageWords: "Heritage words",
    captionsBy: "Captions by {model}, saved on {date}",
    machineTranslation: "English by machine translation",
    patternNote: "Pattern inspired by Al Sadu weaving",
    printCards: "Print cards",
    notFound: "There is no card here. It may have been deleted.",
    // The private delete page
    deleteTitle: "Delete this Voice card?",
    deleteText: "This deletes the card and the recording for good.",
    deleteButton: "Delete the card",
    deleted: "Your card and recording are deleted.",
    deleteLinkBroken: "This link does not work. The card may already be deleted.",
    // The print page
    printTitle: "Print Voice cards",
    printHint: "The cards fit on one A4 sheet. Cut along the lines.",
  },
  // Titles of the built-in sample clips, by clip id (lib/clip/samples.ts).
  sampleTitles: {
    "heritage-2": "A wedding, lunch and the fish market",
    "mixat-test-00564": "They got a full scholarship",
    "mixat-test-00565": "No scholarship, every dirham paid",
    "mixat-test-01490": "Healing near the people who hurt you",
    "mixat-test-00767": "The day we signed up for university",
  },
  // Word passport (/passport), and the place and time of year rows of a
  // heritage word, which the word sheet can use too. plural() fills {n};
  // the screen fills {total}, {term} and {date}. Category keys are the
  // glossary's category ids. Publisher keys are the `source` values of
  // packages/glossary/events.json. Place and event names come from
  // events.json (names_en, name_ar) and month names from Intl, so they are
  // not here.
  passport: {
    title: "Word passport",
    intro: "Every heritage word you hear in Rawi is kept here, on this phone.",
    privacy: "No account. Your words never leave this phone.",
    loading: "Opening your passport",
    ofTotal: "of {total} heritage words",
    categoryProgress: "{n} of {total}",
    categoryEmpty: "No words yet",
    stillToFind: "Still to find",
    counterLabel: {
      zero: "Word passport, no words yet",
      one: "Word passport, 1 word",
      other: "Word passport, {n} words",
    } satisfies Plural,
    added: "{term} is now in your passport",
    empty: {
      title: "Your passport is empty",
      body: "Play a clip or a story, or join a Majlis. Every heritage word you hear lands here, with its place in Al Dhafra and, where there is one, a time of year to visit.",
      action: "Try a clip",
    },
    notSaved: "This browser does not let Rawi keep words on this phone. They stay until you close the page.",
    heard: {
      one: "Heard once",
      other: "Heard {n} times",
    } satisfies Plural,
    firstHeard: "First heard {date}",
    heardIn: "Heard in",
    sources: {
      listen: "Live",
      clip: "Clip",
      story: "Story",
      majlis: "Majlis",
      card: "Voice card",
    },
    word: {
      say: "How to say it",
      meaning: "Meaning",
      connection: "In Al Dhafra",
    },
    visit: {
      place: "Place",
      timeOfYear: "Time of year",
      event: "Event",
      source: "Source",
      eventPage: "Open the event page",
      noTimeOfYear: "No dated event yet",
    },
    publishers: {
      "Abu Dhabi Media Office": "Abu Dhabi Media Office",
      "Visit Abu Dhabi": "Visit Abu Dhabi",
    },
    categories: {
      camels_mazayna: "Camels and Mazayna",
      dates_palms: "Dates and palms",
      falconry: "Falconry",
      nabati_poetry: "Nabati poetry",
      crafts: "Crafts",
      desert_life: "Desert life",
      pearling_sea: "Pearling and the sea",
      food_hospitality: "Food and hospitality",
      festival_events: "Festivals and events",
    },
    share: {
      button: "Share my passport",
      save: "Save the picture",
      making: "Making your picture",
      savedInstead: "This browser cannot share pictures, so the picture was saved instead.",
      failed: "The picture could not be made. Try again.",
      pictureTitle: "My Word passport",
      pictureCount: {
        one: "1 heritage word from Al Dhafra",
        other: "{n} heritage words from Al Dhafra",
      } satisfies Plural,
      pictureMore: {
        one: "and 1 more",
        other: "and {n} more",
      } satisfies Plural,
      text: {
        one: "I collected 1 Al Dhafra heritage word with Rawi.",
        other: "I collected {n} Al Dhafra heritage words with Rawi.",
      } satisfies Plural,
      pictureAlt: "My Word passport: my heritage words, the Rawi logo and the link",
    },
    clear: {
      button: "Empty my passport",
      confirm: "Remove every word from this phone? This cannot be undone.",
      yes: "Empty it",
      no: "Keep my words",
    },
  },
  // Caption lines (components/ui/Caption.tsx).
  caption: {
    label: "Captions",
    translationFailed: "This line could not be translated.",
  },
  // The code keypad (components/ui/Keypad.tsx).
  keypad: {
    delete: "Delete the last digit",
  },
  // Card carousels (components/ui/Carousel.tsx): screen readers hear the
  // role and the position of the card in the middle.
  carousel: {
    roleDescription: "carousel",
    position: "{n} of {total}",
  },
  pill: {
    navigation: "Main",
    home: "Home",
    record: "Record",
    more: "More",
    stopRecording: "Stop recording",
    recordingFor: {
      one: "Recording, 1 second",
      other: "Recording, {n} seconds",
    } satisfies Plural,
  },
} as const;

type Widen<T> = T extends string
  ? string
  : T extends Plural
    ? Plural
    : { readonly [K in keyof T]: Widen<T[K]> };

/** The shape every language file must fill. */
export type Strings = Widen<typeof en>;
