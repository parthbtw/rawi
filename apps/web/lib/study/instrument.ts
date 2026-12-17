// The questions of the listener study, in English and Arabic.
//
// Written on 14 December 2026 from the human reference transcripts of the
// Mixat test split only, before any model's captions of these clips were
// read, so no answer or wrong answer was shaped by what a model wrote. The
// Arabic is simple standard Arabic and has not been checked by a native
// reader yet. Once the first person has taken part, the text below does not
// change: a change makes a new STUDY_VERSION and a new study.

export const STUDY_VERSION = 1;

export type StudyLang = "en" | "ar";
export type Bilingual = Record<StudyLang, string>;

/** True once a native reader has checked the Arabic of the questions. */
export const arabicCheckedByNativeReader = false;

/** Question 1 for one clip: the right answer is always the first option. */
export type GistQuestion = {
  /** The right answer first, then three wrong ones. Shown in mixed order. */
  options: [Bilingual, Bilingual, Bilingual, Bilingual];
};

/** Asked for every clip, with its own four answers. */
export const GIST_PROMPT: Bilingual = {
  en: "What does the speaker say?",
  ar: "ماذا يقول المتحدث؟",
};

export type ScaleQuestion = {
  prompt: Bilingual;
  /** Five answers, from 1 (lowest) to 5 (highest). */
  options: [Bilingual, Bilingual, Bilingual, Bilingual, Bilingual];
};

/** Question 2: how much the person feels they understood. */
export const UNDERSTOOD: ScaleQuestion = {
  prompt: {
    en: "How much of what was said did you understand?",
    ar: "كم فهمت مما قيل في المقطع؟",
  },
  options: [
    { en: "Nothing", ar: "لا شيء" },
    { en: "A little", ar: "القليل" },
    { en: "About half", ar: "حوالي النصف" },
    { en: "Most of it", ar: "معظمه" },
    { en: "All of it", ar: "كله" },
  ],
};

/** Question 3: how far the person trusts the captions they read. */
export const TRUST: ScaleQuestion = {
  prompt: {
    en: "How much do you trust these captions?",
    ar: "إلى أي حد تثق بهذا النص المكتوب؟",
  },
  options: [
    { en: "Not at all", ar: "لا أثق به أبدًا" },
    { en: "A little", ar: "قليلًا" },
    { en: "Somewhat", ar: "إلى حد ما" },
    { en: "Mostly", ar: "في الغالب" },
    { en: "Completely", ar: "تمامًا" },
  ],
};

/**
 * Question 1 of each study clip, by clip id. The ten clips and two reserves
 * are those of the draw in lib/study/draw.json, in the order of the draw.
 */
export const GIST_QUESTIONS: Record<string, GistQuestion> = {
  "mixat-test-01191": {
    options: [
      {
        en: "Some days I lean too far toward femininity and some days toward masculinity, and I try to stay aware of the change.",
        ar: "في بعض الأيام أميل كثيرًا إلى الأنوثة، وفي أيام أخرى إلى الذكورة، وأحاول أن أنتبه لهذا التغيير.",
      },
      { en: "I train every day so that I can reach a healthy weight.", ar: "أتمرن كل يوم حتى أصل إلى وزن صحي." },
      {
        en: "Men and women should share the work at home equally.",
        ar: "على الرجال والنساء أن يتقاسموا أعمال البيت بالتساوي.",
      },
      {
        en: "Some days I feel more tired than others, so I rest when I need to.",
        ar: "في بعض الأيام أتعب أكثر من غيرها، فأرتاح عندما أحتاج.",
      },
    ],
  },
  "mixat-test-00017": {
    options: [
      {
        en: "I do not just believe what people say: I read, then I spend time alone to think it over.",
        ar: "لا أصدق كل ما يقوله الناس: أقرأ، ثم أختلي بنفسي لأفكر فيه.",
      },
      { en: "I believe what most people tell me, and I rarely read.", ar: "أصدق ما يقوله لي معظم الناس، ونادرًا ما أقرأ." },
      {
        en: "I read with friends every evening and we talk about each book.",
        ar: "أقرأ مع أصدقائي كل مساء ونتحدث عن كل كتاب.",
      },
      { en: "I stopped reading because it made me feel lonely.", ar: "توقفت عن القراءة لأنها جعلتني أشعر بالوحدة." },
    ],
  },
  "mixat-test-00163": {
    options: [
      { en: "The ways I can get money are unlimited and never run out.", ar: "الطرق التي أحصل بها على المال لا حدود لها ولا تنتهي." },
      { en: "Money is hard to earn and easy to lose.", ar: "المال صعب الكسب وسهل الضياع." },
      { en: "I save energy by switching off the lights at home.", ar: "أوفر الطاقة بإطفاء الأنوار في البيت." },
      { en: "I spend too much money and I want to stop.", ar: "أنفق الكثير من المال وأريد أن أتوقف." },
    ],
  },
  "mixat-test-01370": {
    options: [
      {
        en: "I protected myself from any harm, whether from people close to me, my family or strangers.",
        ar: "حميت نفسي من أي أذى، سواء من المقربين مني أو من أهلي أو من الغرباء.",
      },
      { en: "I work to protect children from harm at school.", ar: "أعمل على حماية الأطفال من الأذى في المدرسة." },
      { en: "My family protected me when I was young.", ar: "حماني أهلي في صغري." },
      { en: "I am afraid of strangers, so I stay at home.", ar: "أخاف من الغرباء، لذلك أبقى في البيت." },
    ],
  },
  "mixat-test-00164": {
    options: [
      { en: "I never imagined that talking could earn me money.", ar: "لم أتخيل يومًا أن الكلام يمكن أن يجلب لي المال." },
      { en: "Someone lent me money and I could not pay it back.", ar: "أقرضني شخص مالًا ولم أستطع أن أرده." },
      { en: "I was told to talk less at work.", ar: "طُلب مني أن أقلل الكلام في العمل." },
      { en: "I earn money by selling things online.", ar: "أكسب المال من بيع الأشياء على الإنترنت." },
    ],
  },
  "mixat-test-00137": {
    options: [
      {
        en: "Losing my father and my other hardships are signs that God loves me.",
        ar: "فقدان أبي والمصائب الأخرى علامات على أن الله يحبني.",
      },
      { en: "My father taught me to love God when I was a child.", ar: "علمني أبي أن أحب الله في صغري." },
      { en: "I fell into a hole while walking in the desert.", ar: "سقطت في حفرة وأنا أمشي في الصحراء." },
      { en: "I thank God that my father recovered from his illness.", ar: "أحمد الله أن أبي شُفي من مرضه." },
    ],
  },
  "mixat-test-00668": {
    options: [
      {
        en: "I cannot get myself out of it unless I become aware enough and understand enough.",
        ar: "لا أستطيع أن أخرج نفسي منه إلا إذا وعيت وفهمت بما يكفي.",
      },
      { en: "A doctor helped me leave the hospital quickly.", ar: "ساعدني طبيب على الخروج من المستشفى بسرعة." },
      { en: "I always tell you to ask a friend for money.", ar: "أقول لكم دائمًا: اطلبوا المال من صديق." },
      { en: "I left my job because I did not understand it.", ar: "تركت عملي لأنني لم أفهمه." },
    ],
  },
  "mixat-test-00994": {
    options: [
      {
        en: "Crying and feeling upset have their place, but I should not stay in them long, because they waste my time.",
        ar: "البكاء والضيق لهما حقهما، لكن لا يجب أن أطيل البقاء فيهما لأنهما يضيعان وقتي.",
      },
      { en: "I cried for a long time because I lost my job.", ar: "بكيت وقتًا طويلًا لأنني فقدت عملي." },
      {
        en: "I was sad for a long time after moving to a new city.",
        ar: "حزنت وقتًا طويلًا بعد أن انتقلت إلى مدينة جديدة.",
      },
      { en: "When you feel sad, talk to a doctor.", ar: "إذا حزنتم فتحدثوا إلى طبيب." },
    ],
  },
  "mixat-test-00943": {
    options: [
      {
        en: "Everything in the universe balances itself, like night and day or summer and winter, so we should follow it.",
        ar: "كل شيء في الكون يوازن نفسه، مثل الليل والنهار والصيف والشتاء، فعلينا أن نتبعه.",
      },
      { en: "I love winter more than summer and wait for it all year.", ar: "أحب الشتاء أكثر من الصيف وأنتظره طوال العام." },
      { en: "I cannot sleep at night, so I rest during the day.", ar: "لا أستطيع النوم في الليل، لذلك أرتاح في النهار." },
      { en: "The world changes too fast for people to keep up.", ar: "العالم يتغير بسرعة لا يستطيع الناس اللحاق بها." },
    ],
  },
  "mixat-test-00087": {
    options: [
      { en: "Getting closer to myself is the same as getting closer to God.", ar: "الاقتراب من نفسي هو نفسه الاقتراب من ربي." },
      { en: "I moved closer to my family to help my parents.", ar: "انتقلت للسكن قرب أهلي لأساعد والديّ." },
      { en: "I learned to pray from my grandmother.", ar: "تعلمت الصلاة من جدتي." },
      { en: "I pray with my friends at the mosque every Friday.", ar: "أصلي مع أصدقائي في المسجد كل جمعة." },
    ],
  },
  // Reserves, used only if Parth hears one of the ten start or end inside a
  // word. The first reserve replaces the first such clip, and so on.
  "mixat-test-00870": {
    options: [
      {
        en: "I thank God, feel grateful and say my prayers, and then I start my day.",
        ar: "أشكر ربي وأشعر بالامتنان وأدعو، ثم أبدأ يومي.",
      },
      { en: "I wake up late and rush to work without breakfast.", ar: "أستيقظ متأخرًا وأسرع إلى العمل بلا فطور." },
      { en: "I spend every morning cooking for my family.", ar: "أقضي كل صباح في الطبخ لعائلتي." },
      { en: "I count to three before I speak in public.", ar: "أعد إلى ثلاثة قبل أن أتكلم أمام الناس." },
    ],
  },
  "mixat-test-01214": {
    options: [
      {
        en: "For everything I do with masculine energy, I do three things with feminine energy.",
        ar: "مقابل كل شيء أفعله بطاقة الذكورة، أفعل ثلاثة أشياء بطاقة الأنوثة.",
      },
      { en: "I ask my husband to help me with my work.", ar: "أطلب من زوجي أن يساعدني في عملي." },
      { en: "I work three jobs to support my family.", ar: "أعمل في ثلاث وظائف لأعيل عائلتي." },
      { en: "Women should not work outside the home.", ar: "على النساء ألا يعملن خارج البيت." },
    ],
  },
};

/**
 * The practice clip, shown first and never counted: the synthetic heritage
 * clip of the clip page, with the captions and English lines it already
 * shows there.
 */
export const PRACTICE: GistQuestion = {
  options: [
    {
      en: "A wedding, a lunch of saloona and a fish at the market.",
      ar: "عرس، وغداء من الصالونة، وسمكة في السوق.",
    },
    { en: "A camel race, a poem and the weather.", ar: "سباق هجن، وقصيدة، والطقس." },
    { en: "A school trip, a football match and a film.", ar: "رحلة مدرسية، ومباراة كرة قدم، وفيلم." },
    { en: "A new car, a phone and a hotel.", ar: "سيارة جديدة، وهاتف، وفندق." },
  ],
};
