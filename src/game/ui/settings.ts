// Настройки звука: громкость, без звука, мотор. Одни и те же строки в окне меню и на паузе в матче.
import { MUSIC, sound } from '../audio';
import { openOverlay, closeAccount } from '../account-ui';
import { h, icon, swap, touch } from './dom';

export function soundRows(): HTMLElement {
  const box = h('div', { class: 'sets' });
  const draw = () => {
    const vol = sound.muted ? 0 : sound.volume;
    const range = document.createElement('input');
    const out = h('output', {}, sound.muted ? 'выкл.' : `${Math.round(vol * 100)}%`);
    Object.assign(range, { type: 'range', min: '0', max: '1', step: '0.1', value: String(vol) });
    range.dataset.k = 'volume';
    range.setAttribute('aria-label', 'Громкость');
    range.style.setProperty('--v', `${vol * 100}%`);
    range.oninput = () => {
      sound.unlock();
      sound.setVolume(Number(range.value));
      range.style.setProperty('--v', `${sound.volume * 100}%`);
      out.textContent = sound.muted ? 'выкл.' : `${Math.round(sound.volume * 100)}%`;
    };
    range.onchange = () => { sound.click(); draw(); };
    swap(box,
      h('div', { class: 'row' },
        h('button', { class: 'mute', 'data-k': 'mute', 'aria-label': sound.muted ? 'Включить звук' : 'Выключить звук', onclick: () => { sound.toggleMute(); draw(); } }, icon(sound.muted ? 'mute' : 'loud')),
        range, out),
      h('button', { class: 'switch', role: 'switch', 'data-k': 'engine', 'aria-checked': String(sound.engineOn), onclick: () => { sound.toggleEngine(); draw(); } }, 'Звук мотора', h('i')));
  };
  draw();
  return box;
}

// Пробная сборка: выбор музыки меню (только в окне «Настройки», не на паузе в матче).
function musicRow(): HTMLElement {
  const box = h('div', { class: 'music' });
  const draw = () => swap(box, h('small', {}, 'Музыка'), h('div', { class: 'tabs' }, ...MUSIC.map((m, i) =>
    h('button', { class: i === sound.musicPick ? 'on' : '', 'data-k': `music-${i}`, onclick: () => { sound.musicPick = (i + MUSIC.length - 1) % MUSIC.length; sound.nextMusic(); draw(); } }, m.name))));
  draw();
  return box;
}

export function openSettings() {
  openOverlay().append(h('div', { class: 'box two' },
    h('button', { class: 'x', 'aria-label': 'Закрыть', onclick: closeAccount }, icon('close')),
    h('h2', {}, 'Настройки'),
    soundRows(),
    musicRow(),
    h('div', { class: 'keys' }, ...(touch() ? ['Газ — кнопки у нижних углов экрана', 'Машинка едет туда, куда указывает стрелка']
      : ['Красный: клавиши A и D', 'Синий: стрелки ← и →', 'Пауза: P или Esc']).map((t) => h('span', {}, t)))));
}
