// Звуки: записи CC0 из public/sfx (источники — CREDITS.md) плюс несколько мягких синтезированных (вода, скрип).
// Шины (скилл audio-design): master ← { music ← musicDuck, sfx }. Громкость задаётся ползунком 0..1, в гейн идёт квадрат.
// iPhone/Safari разрешают звук только после касания: контекст создаётся и «будится» в unlock() из обработчика жеста.

type MusicMode = 'menu' | 'battle' | null;

const SETTINGS_KEY = 'car-duel-sound';

class Sound {
  ctx: AudioContext | null = null;
  master!: GainNode;
  private sfx!: GainNode;
  private engineBus!: GainNode;
  private music!: GainNode;
  private duck!: GainNode;
  private noise!: AudioBuffer;
  private engines: { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode }[] = [];
  private buffers: Record<string, AudioBuffer | undefined> = {};
  private musicNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private rumble: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private musicMode: MusicMode = null;
  private last: Record<string, number> = {};
  volume = 0.8;
  muted = false;
  engineOn = true;

  constructor() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
      if (typeof s.volume === 'number') this.volume = s.volume;
      if (typeof s.muted === 'boolean') this.muted = s.muted;
      if (typeof s.engineOn === 'boolean') this.engineOn = s.engineOn;
    } catch { /* настройки по умолчанию */ }
  }

  // Вызывать из обработчика касания/клавиши: на iOS контекст можно запустить только так.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      // Лёгкий компрессор на выходе: пики ударов не клиппуют.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.8;
      // Общий фильтр низких частот на эффектах: без писка и звона.
      const soft = ctx.createBiquadFilter();
      soft.type = 'lowpass';
      soft.frequency.value = 1800;
      soft.Q.value = 0.5;
      this.sfx.connect(soft).connect(this.master);
      this.engineBus = ctx.createGain();
      this.engineBus.connect(this.sfx);
      this.duck = ctx.createGain();
      this.duck.connect(this.master);
      this.music = ctx.createGain();
      this.music.gain.value = 0.5;
      this.music.connect(this.duck);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolume();
      void this.load();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private applyVolume() {
    if (this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * this.volume, this.ctx.currentTime, 0.02);
      this.engineBus.gain.setTargetAtTime(this.engineOn ? 1 : 0, this.ctx.currentTime, 0.05);
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ volume: this.volume, muted: this.muted, engineOn: this.engineOn }));
  }

  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, Math.round(v * 10) / 10));
    this.muted = this.volume === 0;
    this.applyVolume();
  }

  toggleEngine() {
    this.engineOn = !this.engineOn;
    this.applyVolume();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (!this.muted && this.volume === 0) this.volume = 0.5;
    this.applyVolume();
  }

  private ready(): AudioContext | null {
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  // Не чаще раза в gap секунд для данного звука.
  private gate(key: string, gap: number): boolean {
    const now = performance.now() / 1000;
    if (now - (this.last[key] ?? 0) < gap) return false;
    this.last[key] = now;
    return true;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private burst(type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, dur: number, at = 0, dest?: AudioNode) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4; // разброс, чтобы повторы не звучали одинаково
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    this.env(g, t, peak, 0.004, dur);
    src.connect(f).connect(g).connect(dest ?? this.sfx);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  // ---------- Игровые звуки ----------

  // Мотор: записанная петля (public/sfx/engine.wav). Скорость проигрывания меняется в узком диапазоне по оборотам,
  // у красного петля чуть выше, у синего ниже. Без газа почти тишина. rev и throttle 0..1.
  engine(i: number, rev: number, throttle: number, on: boolean) {
    const ctx = this.ready(), buf = this.buffers.engine;
    if (!ctx || !buf) return;
    let e = this.engines[i];
    if (!e) {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.engineBus);
      src.start(0, Math.random() * buf.duration);
      e = this.engines[i] = { src, filter, gain };
    }
    const t = ctx.currentTime, base = i === 0 ? 1.0 : 0.8;
    e.src.playbackRate.setTargetAtTime(base * (1 + 0.35 * rev), t, 0.15);
    e.filter.frequency.setTargetAtTime(700 + 600 * rev * throttle, t, 0.15);
    // Мотор на ~7 дБ громче прежнего: ровный фон, ударам уступает, но слышен.
    e.gain.gain.setTargetAtTime(on ? 0.045 + 0.29 * throttle * (0.5 + 0.5 * rev) : 0, t, throttle > 0 ? 0.12 : 0.25);
  }

  silenceEngines() {
    for (let i = 0; i < this.engines.length; i++) this.engine(i, 0, 0, false);
  }

  // Сэмпл с небольшим разбросом высоты и громкости, чтобы повторы не звучали одинаково.
  private play(name: string, volume: number, rate = 1, at = 0) {
    const ctx = this.ready(), buf = this.buffers[name];
    if (!ctx || !buf) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    g.gain.value = volume * (0.9 + Math.random() * 0.2);
    src.connect(g).connect(this.sfx);
    src.start(ctx.currentTime + at);
  }

  // Машинка о машинку: глухие удары трёх сил. strength — м/с по нормали.
  impact(strength: number) {
    if (strength < 2 || !this.gate('impact', 0.08)) return;
    const k = Math.min(1, (strength - 2) / 9);
    this.play(k < 0.3 ? 'hit-light' : k < 0.7 ? 'hit-medium' : 'hit-heavy', 0.28 + 0.28 * k); // на ~5 дБ тише прежнего
  }

  // Приземление и удар о стену.
  bump(strength: number) {
    if (strength < 3.5 || !this.gate('bump', 0.1)) return;
    const k = Math.min(1, (strength - 3.5) / 8);
    this.play('land', 0.14 + 0.25 * k, 0.9);
  }

  // Удар по шлему: тяжёлый удар плюс глухой стук по шлему (ниже на полтона), музыка притихает.
  headHit() {
    const ctx = this.ready();
    if (!ctx) return;
    this.play('hit-heavy', 0.5, 0.85);
    this.play('helmet', 0.3, 0.8);
    const t = ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(0.15, t, 0.02);
    this.duck.gain.setTargetAtTime(1, t + 1.6, 0.4);
  }

  roundEnd(draw: boolean) {
    this.play(draw ? 'draw' : 'win', 0.45, 0.9, 0.35);
  }

  splash() {
    this.burst('lowpass', 1200, 200, 0.6, 0.45, 0.6);
  }

  // Шум поднимающейся воды: включается и выключается плавно.
  waterRising(on: boolean) {
    const ctx = this.ready();
    if (!ctx) return;
    if (!this.rumble && on) {
      const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = this.noise;
      src.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 350;
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.sfx);
      src.start();
      this.rumble = { src, gain, filter };
    }
    if (this.rumble) {
      const t = ctx.currentTime;
      this.rumble.gain.gain.setTargetAtTime(on ? 0.07 : 0, t, 0.4);
      this.rumble.filter.frequency.setTargetAtTime(300 + 120 * Math.sin(t * 1.3), t, 0.2);
    }
  }

  // Скрип качелей: тонкий шум с «пилящим» полосовым фильтром; speed — угловая скорость балки, рад/с.
  creak(speed: number) {
    if (speed < 0.25 || !this.gate('creak', 0.35)) return;
    const k = Math.min(1, speed / 1.2);
    this.burst('bandpass', 450 + 200 * Math.random(), 600, 8, 0.04 + 0.06 * k, 0.25);
  }

  countdown(n: number) {
    this.play(n > 0 ? 'tick' : 'go', n > 0 ? 0.5 : 0.45, n > 0 ? 1 : 0.9);
  }

  click() {
    this.play('click', 0.4);
  }

  // ---------- Музыка ----------
  // В меню — спокойная записанная петля (public/sfx/menu-music.mp3), в бою музыки нет.

  // Пробная сборка: варианты музыки меню, чтобы послушать и выбрать.
  musicPick = 0;
  nextMusic() {
    this.musicPick = (this.musicPick + 1) % MUSIC.length;
    this.startMusic();
  }

  setMusic(mode: MusicMode) {
    if (mode === this.musicMode) return;
    this.musicMode = mode;
    this.startMusic();
  }

  private startMusic() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (this.musicNode) {
      const old = this.musicNode;
      old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
      old.src.stop(ctx.currentTime + 1.5);
      this.musicNode = null;
    }
    const buf = this.buffers[MUSIC[this.musicPick].key] ?? this.buffers['menu-music'];
    if (this.musicMode !== 'menu' || !buf) return;
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.45, ctx.currentTime, 0.8);
    src.connect(gain).connect(this.music);
    src.start();
    this.musicNode = { src, gain };
  }

  // Загрузка записей после первого касания. Ошибка одной не мешает остальным.
  private async load() {
    const ctx = this.ctx!;
    const files: Record<string, string> = {
      engine: 'engine.wav', 'hit-light': 'hit-light.mp3', 'hit-medium': 'hit-medium.mp3', 'hit-heavy': 'hit-heavy.mp3',
      land: 'land.mp3', helmet: 'helmet.mp3', click: 'click.mp3', tick: 'tick.mp3', go: 'go.mp3', win: 'win.mp3', draw: 'draw.mp3',
      'menu-music': 'menu-music.mp3', 'menu-music-a': 'menu-music-a.mp3', 'menu-music-b': 'menu-music-b.mp3', 'menu-music-c': 'menu-music-c.mp3',
    };
    await Promise.all(Object.entries(files).map(async ([name, file]) => {
      try {
        const data = await (await fetch(`./sfx/${file}`)).arrayBuffer();
        this.buffers[name] = await ctx.decodeAudioData(data);
      } catch { /* звука не будет, игра продолжится */ }
    }));
    if (this.musicMode) this.startMusic();
  }
}

export const MUSIC = [
  { key: 'menu-music-a', name: 'А «Тёплый вечер»' }, { key: 'menu-music-b', name: 'Б «Гараж»' },
  { key: 'menu-music-c', name: 'В «Глубина»' }, { key: 'menu-music', name: 'прежняя' },
];
export const sound = new Sound();
if (import.meta.env.DEV) (window as unknown as { sound: Sound }).sound = sound; // для проверки из консоли

export function engineLabel(): string {
  return sound.engineOn ? 'Мотор: вкл.' : 'Мотор: выкл.';
}

export function soundLabel(): string {
  return sound.muted ? 'Звук выкл.' : `Звук ${Math.round(sound.volume * 100)}%`;
}

// Будим звук на первом касании, клике или клавише (и на каждом следующем — если система его усыпила).
for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, () => sound.unlock(), { passive: true });
