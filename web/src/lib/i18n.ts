const lt = {
  loading: 'Kraunama…',
  offline: 'Nepasiekiama',
  offlineHint: 'Patikrinkite, ar dekoracija įjungta į elektrą ir prijungta prie to paties Wi-Fi tinklo.',
  reconnecting: 'Ryšys nutrūko – jungiamasi iš naujo…',
  retry: 'Bandyti dar kartą',
  stateOn: 'Šviečia',
  stateOff: 'Išjungta',
  turnOn: 'Įjungti',
  turnOff: 'Išjungti',
  brightness: 'Ryškumas',
  scenes: 'Scenos',
  myScenes: 'Mano scenos',
  saveCurrent: 'Išsaugoti dabartinę',
  sceneName: 'Scenos pavadinimas',
  save: 'Išsaugoti',
  cancel: 'Atšaukti',
  manage: 'Tvarkyti',
  done: 'Baigta',
  deleteAsk: 'Ištrinti sceną „{n}“?',
  delete: 'Ištrinti',
  playlist: 'kaitaliojasi',
  color: 'Spalva',
  otherColor: 'Kita spalva',
  effect: 'Efektas',
  music: 'Pagal muziką',
  speed: 'Greitis',
  slow: 'Lėtai',
  fast: 'Greitai',
  timer: 'Išjungti po',
  timerLeft: 'Išsijungs po {t}',
  keepOn: 'Neišjungti',
  min: '{n} min',
  hours: '{n} val.',
  devices: 'Dekoracijos',
  chooseDevice: 'Pasirinkti dekoraciją',
  thisDevice: 'ši',
  noOthers: 'Kitų dekoracijų šiame tinkle nerasta.',
  advanced: 'Išplėstiniai nustatymai',
  fullWled: 'Pilnas WLED valdymas',
  custom: 'Savas derinys',
  sendFailed: 'Nepavyko išsiųsti. Bandykite dar kartą.',
  close: 'Uždaryti',
  more: 'Daugiau',
  less: 'Mažiau',
  sw_warm: 'Šilta balta',
  sw_white: 'Balta',
  sw_red: 'Raudona',
  sw_orange: 'Oranžinė',
  sw_gold: 'Auksinė',
  sw_green: 'Žalia',
  sw_cyan: 'Žydra',
  sw_blue: 'Mėlyna',
  sw_violet: 'Violetinė',
  sw_pink: 'Rožinė',
};

export type Key = keyof typeof lt;

const en: Record<Key, string> = {
  loading: 'Loading…',
  offline: 'Unreachable',
  offlineHint: 'Check that the decoration is plugged in and on the same Wi-Fi network.',
  reconnecting: 'Connection lost – reconnecting…',
  retry: 'Try again',
  stateOn: 'On',
  stateOff: 'Off',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  brightness: 'Brightness',
  scenes: 'Scenes',
  myScenes: 'My scenes',
  saveCurrent: 'Save current',
  sceneName: 'Scene name',
  save: 'Save',
  cancel: 'Cancel',
  manage: 'Edit',
  done: 'Done',
  deleteAsk: 'Delete scene “{n}”?',
  delete: 'Delete',
  playlist: 'rotates',
  color: 'Colour',
  otherColor: 'Other colour',
  effect: 'Effect',
  music: 'Music',
  speed: 'Speed',
  slow: 'Slow',
  fast: 'Fast',
  timer: 'Turn off in',
  timerLeft: 'Turns off in {t}',
  keepOn: 'Keep on',
  min: '{n} min',
  hours: '{n} h',
  devices: 'Decorations',
  chooseDevice: 'Choose decoration',
  thisDevice: 'this',
  noOthers: 'No other decorations found on this network.',
  advanced: 'Advanced settings',
  fullWled: 'Full WLED control',
  custom: 'Custom',
  sendFailed: 'Could not send. Please try again.',
  close: 'Close',
  more: 'More',
  less: 'Less',
  sw_warm: 'Warm white',
  sw_white: 'White',
  sw_red: 'Red',
  sw_orange: 'Orange',
  sw_gold: 'Gold',
  sw_green: 'Green',
  sw_cyan: 'Cyan',
  sw_blue: 'Blue',
  sw_violet: 'Violet',
  sw_pink: 'Pink',
};

export type Lang = 'lt' | 'en';

export function pickLang(langs: readonly string[]): Lang {
  for (const l of langs) {
    const base = l.toLowerCase().split('-')[0];
    if (base === 'lt' || base === 'en') return base;
  }
  return 'en';
}

const forcedLang = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null;
export const lang: Lang =
  forcedLang === 'lt' || forcedLang === 'en'
    ? forcedLang
    : pickLang(typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : ['lt']);

const dict: Record<Key, string> = lang === 'lt' ? lt : en;

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return dict[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

export function duration(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return t('hours', { n: minutes / 60 });
  if (minutes >= 60) return `${t('hours', { n: Math.floor(minutes / 60) })} ${t('min', { n: minutes % 60 })}`;
  return t('min', { n: Math.max(1, minutes) });
}
