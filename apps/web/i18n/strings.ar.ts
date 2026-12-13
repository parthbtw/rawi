// Arabic interface text, all of it in this one file.
// Simple standard Arabic (فصحى مبسطة). NOT YET CHECKED BY A NATIVE READER:
// please have a native reader check every line before the final submission.
import type { Strings } from "./strings.en";

export const reviewedByNativeReader = false;

export const ar: Strings = {
  app: {
    name: "راوي",
    tagline: "نصوص مكتوبة للهجة الإماراتية",
  },
  common: {
    loading: "جارٍ التحميل",
    wakingModel: "جارٍ تشغيل نموذج الكلام. يستغرق ذلك عادةً نحو 30 ثانية.",
    offline: "أنت غير متصل بالإنترنت. النصوص المحفوظة ما زالت تعمل.",
    error: "حدث خطأ.",
    tryAgain: "حاول مرة أخرى",
    close: "إغلاق",
    back: "رجوع",
    copy: "نسخ",
    copied: "تم النسخ",
    share: "مشاركة",
    more: "المزيد",
    example: "مثال",
    exampleComputerVoice: "مثال، بصوت حاسوبي",
    savedCaptions: "نص محفوظ",
    empty: "لا يوجد شيء هنا بعد.",
  },
  language: {
    english: "الإنجليزية",
    arabic: "العربية",
    appLanguage: "لغة التطبيق",
    readingLanguage: "لغة القراءة",
    textSize: "حجم النص",
  },
  welcome: {
    menu: "القائمة",
    headline: "أصوات الظفرة، مفهومة.",
    sentence: "يكتب راوي الكلام الإماراتي كما يُقال، ويترجم كل سطر، ويشرح كلمات التراث.",
    start: "ابدأ الاستماع",
    join: "انضم إلى مجلس",
  },
  home: {
    search: "ابحث عن كلمة أو قصة",
    joinMajlis: "انضم إلى مجلس",
    passport: "جواز الكلمات",
    tabs: "المجموعات",
    words: "الكلمات",
    stories: "القصص",
    places: "الأماكن",
    voiceCards: "بطاقات صوتك",
    addVoiceCard: "اصنع بطاقة صوت",
    actions: "الإجراءات",
    listen: "استمع",
    majlis: "مجلس",
    voiceCard: "بطاقة صوت",
    passportTile: "الجواز",
    moreTile: "المزيد",
    viewAll: "عرض الكل",
    heritageWords: {
      zero: "لا توجد كلمات تراثية",
      one: "كلمة تراثية واحدة",
      two: "كلمتان تراثيتان",
      few: "{n} كلمات تراثية",
      many: "{n} كلمة تراثية",
      other: "{n} كلمة تراثية",
    },
  },
  voiceCard: {
    recordNotice: "يُرسل صوتك إلى نموذج راوي لكتابة النص. لا يُحفظ شيء قبل أن تنشر.",
    consentTitle: "قبل أن تنشر",
    consentPoints: {
      publicCard: "صوتك والكلمات واسمك ومكانك، ورقم الواتساب إذا أضفته، ستظهر في بطاقة عامة.",
      anyoneWithLink: "أي شخص لديه الرابط أو رمز QR يستطيع أن يراها ويسمعها.",
      ownVoice: "سجّل صوتك فقط، أو أصوات أشخاص وافقوا على ذلك.",
      translation: "تُرسل الكلمات، وليس صوتك، إلى خدمة ترجمة لكتابة الترجمة الإنجليزية.",
      deleteLink: "ستحصل على رابط خاص يحذف البطاقة والتسجيل في أي وقت.",
    },
    agree: "أوافق. انشر بطاقتي.",
    keepPrivateLink: "احتفظ بهذا الرابط الخاص. أي شخص لديه هذا الرابط يستطيع حذف بطاقتك.",
  },
  pill: {
    navigation: "التنقل الرئيسي",
    home: "الرئيسية",
    record: "سجّل",
    more: "المزيد",
  },
};
