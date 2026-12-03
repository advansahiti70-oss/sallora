/**
 * Every user-facing string, in Albanian (sq), Macedonian (mk) and English (en).
 * Tone: calm, direct, warm (docs/brand-book.md). Taglines come from the brand book.
 * The sq and mk wording was written by Claude: have a native speaker check it before launch.
 */
export const LANGUAGES = ['sq', 'mk', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

export const languageNames: Record<Language, string> = {
  sq: 'Shqip',
  mk: 'Македонски',
  en: 'English',
}

const en = {
  title: 'Sallora · Every table, on time.',
  description:
    'Sallora connects to the cameras a café or restaurant already has and tells the waiters, live, which table needs them.',
  languageLabel: 'Language',
  tagline: 'Every table, on time.',
  pitch:
    'Sallora connects to the cameras a café or restaurant already has and tells the waiters, live, which table needs them, with no new cameras and no video ever leaving the venue.',
  offer: 'Free 14-day pilot, then €39 a month per venue.',
  promise: 'It watches tables, not people.',
  madeFor: 'Built for cafés and restaurants in Kosovo and North Macedonia.',

  // The live table board. {n} is the table's number, {m} the minutes; _one and _other follow each language's own plural.
  boardTitle: 'Tables · Sallora',
  needsYou: 'Needs you',
  nobodyNeedsYou: 'Nobody is waiting.',
  allTables: 'All tables',
  section: 'Section',
  everySection: 'All',
  free: 'Free',
  seated: 'Seated',
  waiting: 'Waiting',
  needs_clearing: 'Needs clearing',
  offline: 'Offline',
  reserved: 'Reserved',
  closed: 'Closed',
  on_my_way: 'On my way',
  served: 'Served',
  cleared: 'Cleared',
  close: 'Close',
  hasWaited_one: 'Table {n} has waited {m} minute.',
  hasWaited_other: 'Table {n} has waited {m} minutes.',
  hasToBeCleared: 'Table {n} needs clearing.',
  oneMoment: 'One moment…',
  noConnection: 'No connection. The tables may have changed.',
  boxSilent: 'The Sallora Box is not answering, so we can’t see the tables right now.',
  noVenue: 'No café is set up here yet.',
  tapFailed: 'That didn’t work. Please try again.',
}

export type Messages = Record<keyof typeof en, string>

export const messages: Record<Language, Messages> = {
  sq: {
    title: 'Sallora · Çdo tavolinë, në kohë.',
    description:
      'Sallora lidhet me kamerat që kafeneja ose restoranti i ka tashmë dhe u tregon kamarierëve, në kohë reale, cila tavolinë ka nevojë për ta.',
    languageLabel: 'Gjuha',
    tagline: 'Çdo tavolinë, në kohë.',
    pitch:
      'Sallora lidhet me kamerat që kafeneja ose restoranti i ka tashmë dhe u tregon kamarierëve, në kohë reale, cila tavolinë ka nevojë për ta, pa kamera të reja, dhe videoja nuk del kurrë nga lokali.',
    offer: 'Pilot falas për 14 ditë, pastaj 39 € në muaj për lokal.',
    promise: 'Shikon tavolinat, jo njerëzit.',
    madeFor: 'Për kafenetë dhe restorantet në Kosovë dhe në Maqedoninë e Veriut.',

    boardTitle: 'Tavolinat · Sallora',
    needsYou: 'Kanë nevojë për ty',
    nobodyNeedsYou: 'Askush nuk po pret.',
    allTables: 'Të gjitha tavolinat',
    section: 'Pjesa e lokalit',
    everySection: 'Të gjitha',
    free: 'E lirë',
    seated: 'E zënë',
    waiting: 'Po pret',
    needs_clearing: 'Për pastrim',
    offline: 'Pa lidhje',
    reserved: 'E rezervuar',
    closed: 'E mbyllur',
    on_my_way: 'Po shkoj',
    served: 'U shërbye',
    cleared: 'U pastrua',
    close: 'Mbyll',
    hasWaited_one: 'Tavolina {n} po pret {m} minutë.',
    hasWaited_other: 'Tavolina {n} po pret {m} minuta.',
    hasToBeCleared: 'Tavolina {n} duhet pastruar.',
    oneMoment: 'Një moment…',
    noConnection: 'Nuk ka lidhje. Tavolinat mund të kenë ndryshuar.',
    boxSilent: 'Sallora Box nuk po përgjigjet, prandaj tani nuk i shohim tavolinat.',
    noVenue: 'Këtu ende nuk është vendosur asnjë lokal.',
    tapFailed: 'Nuk funksionoi. Provo përsëri.',
  },
  mk: {
    title: 'Sallora · Секоја маса, навреме.',
    description:
      'Sallora се поврзува со камерите што кафулето или ресторанот веќе ги има и им кажува на келнерите, во реално време, на која маса ѝ се потребни.',
    languageLabel: 'Јазик',
    tagline: 'Секоја маса, навреме.',
    pitch:
      'Sallora се поврзува со камерите што кафулето или ресторанот веќе ги има и им кажува на келнерите, во реално време, на која маса ѝ се потребни, без нови камери, а видеото никогаш не излегува од локалот.',
    offer: 'Бесплатен пилот 14 дена, потоа 39 € месечно по локал.',
    promise: 'Ги гледа масите, не луѓето.',
    madeFor: 'За кафулиња и ресторани во Косово и Северна Македонија.',

    boardTitle: 'Маси · Sallora',
    needsYou: 'Те чекаат',
    nobodyNeedsYou: 'Никој не чека.',
    allTables: 'Сите маси',
    section: 'Дел од локалот',
    everySection: 'Сите',
    free: 'Слободна',
    seated: 'Зафатена',
    waiting: 'Чека',
    needs_clearing: 'За чистење',
    offline: 'Без врска',
    reserved: 'Резерви\u00adрана', // \u00ad: on a small phone the word may break here, with a hyphen
    closed: 'Затворена',
    on_my_way: 'Одам',
    served: 'Услужено',
    cleared: 'Исчистено',
    close: 'Затвори',
    hasWaited_one: 'Маса {n} чека {m} минута.',
    hasWaited_other: 'Маса {n} чека {m} минути.',
    hasToBeCleared: 'Маса {n} треба да се исчисти.',
    oneMoment: 'Еден момент…',
    noConnection: 'Нема врска. Масите можеби се променети.',
    boxSilent: 'Sallora Box не одговара, па сега не ги гледаме масите.',
    noVenue: 'Тука сè уште нема поставено локал.',
    tapFailed: 'Не успеа. Обиди се пак.',
  },
  en,
}
