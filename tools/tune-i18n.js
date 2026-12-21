// The words of tools/tune.html in English and Japanese (the sliders' own labels are in tune-values.js).

// ?lang=en or ?lang=ja first, then the browser's language; English unless that is Japanese
export function pickLang(search, navigatorLanguage) {
  const asked = new URLSearchParams(search || '').get('lang');
  if (asked === 'en' || asked === 'ja') return asked;
  return String(navigatorLanguage || '').toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

export const TEXT = {
  en: {
    title: 'softserve-physics: tune',
    heading: 'Tuning the cream',
    intro: 'Left: the defaults. Right: the values moved with the sliders. Both are poured alike, side by side. A change to the springiness or the softness pours both again from the start; a change to the look shows on the right at once.',
    base: 'Defaults',
    tuned: 'Tuned',
    restart: 'Pour again',
    layoutOne: 'Right side only',
    layoutTwo: 'Side by side',
    copy: 'Copy the changed values',
    copied: 'Copied',
    copyFallback: 'Copy the selected text',
    reset: 'Reset everything',
    outLabel: 'The changed values',
    outEmpty: '(nothing changed yet)',
    sliders: 'Sliders',
    shown: 'View',
    scene: 'Scene',
    sceneSim: 'Wind (as the sample)',
    sceneStill: 'Pour, cone held still',
    sceneEdge: 'Pour, off to one side',
    sceneShake: 'Pour, then shake',
    stop: 'Hold at this second (0: run on)',
    speed: 'Fast forward',
    speed1: '1x', speed2: '2x', speed4: '4x',
    zoom: 'Zoom',
    lift: 'Camera height',
    clock: (t, held) => `${t.toFixed(1)} s${held ? ' (held)' : ''}`,
  },
  ja: {
    title: 'softserve-physics: 調整',
    heading: 'クリームの調整',
    intro: '左が初期値、右がスライダーで変えた値です。同じ注ぎ方で並べて動かします。弾力と柔らかさの値を変えると、両方とも最初から注ぎ直します。見た目の値はすぐ右に反映されます。',
    base: '初期値',
    tuned: '調整中',
    restart: '最初から注ぐ',
    layoutOne: '右だけ大きく',
    layoutTwo: '左右に並べる',
    copy: '変えた値をコピー',
    copied: 'コピーしました',
    copyFallback: '選んだ文字をコピーしてください',
    reset: 'すべて元に戻す',
    outLabel: '変えた値',
    outEmpty: '（まだ何も変えていません）',
    sliders: 'スライダー',
    shown: '見せ方',
    scene: '場面',
    sceneSim: '巻く（見本どおり）',
    sceneStill: '止めたまま注ぐ',
    sceneEdge: '端に寄せて注ぐ',
    sceneShake: '注いでから振る',
    stop: 'この秒で止める（0: 止めない）',
    speed: '早送り',
    speed1: '1倍', speed2: '2倍', speed4: '4倍',
    zoom: '寄り',
    lift: 'カメラの高さ',
    clock: (t, held) => `${t.toFixed(1)} 秒${held ? '（止めています）' : ''}`,
  },
};
