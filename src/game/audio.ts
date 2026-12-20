// Все звуки синтезируются на лету через Web Audio — файлов нет, лицензии не нужны.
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
  private engines: { osc: OscillatorNode; sub: OscillatorNode; filter: BiquadFilterNode; gain: GainNode }[] = [];
  private rumble: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private musicMode: MusicMode = null;
  private musicTimer = 0;
  private nextNote = 0;
  private step = 0;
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
      this.sfx.gain.value = 2; // запас до клиппинга ~10 дБ по замеру пиков, поднимаем эффекты
      this.sfx.connect(this.master);
      this.engineBus = ctx.createGain();
      this.engineBus.connect(this.sfx);
      this.duck = ctx.createGain();
      this.duck.connect(this.master);
      this.music = ctx.createGain();
      this.music.gain.value = 0.6;
      this.music.connect(this.duck);
      this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.applyVolume();
      if (this.musicMode) this.startMusic();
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

  private tone(type: OscillatorType, f0: number, f1: number, peak: number, dur: number, at = 0, dest?: AudioNode) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    this.env(g, t, peak, 0.005, dur);
    o.connect(g).connect(dest ?? this.sfx);
    o.start(t);
    o.stop(t + dur + 0.05);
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

  // Мотор: мягкий тёплый гул — синус и треугольник октавой ниже через фильтр низких частот, плюс тихий шорох.
  // Узкий диапазон высоты; без газа почти тишина. Два тембра разнесены по высоте (красный выше примерно на кварту),
  // чтобы два мотора вместе не давали биений. rev и throttle 0..1.
  engine(i: number, rev: number, throttle: number, on: boolean) {
    const ctx = this.ready();
    if (!ctx) return;
    let e = this.engines[i];
    if (!e) {
      const osc = ctx.createOscillator(), sub = ctx.createOscillator(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      osc.type = 'sine';
      sub.type = 'triangle';
      filter.type = 'lowpass';
      filter.Q.value = 0.7;
      gain.gain.value = 0;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.6;
      osc.connect(filter);
      sub.connect(subGain).connect(filter);
      const hiss = ctx.createBufferSource(), hissF = ctx.createBiquadFilter(), hissG = ctx.createGain();
      hiss.buffer = this.noise;
      hiss.loop = true;
      hissF.type = 'lowpass';
      hissF.frequency.value = 400;
      hissG.gain.value = 0.15;
      hiss.connect(hissF).connect(hissG).connect(filter);
      hiss.start();
      filter.connect(gain).connect(this.engineBus);
      osc.start();
      sub.start();
      e = this.engines[i] = { osc, sub, filter, gain };
    }
    const t = ctx.currentTime, base = i === 0 ? 92 : 69, span = i === 0 ? 0.45 : 0.45; // до +45% по высоте
    const f = base * (1 + span * rev);
    e.osc.frequency.setTargetAtTime(f, t, 0.15);
    e.sub.frequency.setTargetAtTime(f / 2, t, 0.15);
    e.filter.frequency.setTargetAtTime(350 + 450 * rev * throttle, t, 0.15);
    e.gain.gain.setTargetAtTime(on ? 0.004 + 0.035 * throttle * (0.4 + 0.6 * rev) : 0, t, throttle > 0 ? 0.12 : 0.25);
  }

  silenceEngines() {
    for (let i = 0; i < this.engines.length; i++) this.engine(i, 0, 0, false);
  }

  // Машинка о машинку: глухой удар + металлический шум, громче при сильном ударе. strength — м/с по нормали.
  impact(strength: number) {
    if (strength < 2 || !this.gate('impact', 0.08)) return;
    const k = Math.min(1, (strength - 2) / 9);
    this.tone('sine', 140 + 40 * k, 45, 0.35 + 0.5 * k, 0.18 + 0.1 * k);
    this.burst('bandpass', 2400, 600, 1.5, 0.15 + 0.4 * k, 0.12 + 0.15 * k);
    if (k > 0.5) this.tone('square', 320, 180, 0.06 * k, 0.25); // лязг железа
  }

  // Приземление и удар о стену: мягкий «бум» и шорох.
  bump(strength: number) {
    if (strength < 3.5 || !this.gate('bump', 0.1)) return;
    const k = Math.min(1, (strength - 3.5) / 8);
    this.tone('sine', 90 + 30 * k, 40, 0.2 + 0.35 * k, 0.15 + 0.1 * k);
    this.burst('lowpass', 900, 200, 0.7, 0.08 + 0.15 * k, 0.15);
  }

  // Удар по шлему: звон шлема (несколько расстроенных треугольников) и провал музыки.
  headHit() {
    const ctx = this.ready();
    if (!ctx) return;
    for (const f of [520, 783, 1046, 1390]) this.tone('triangle', f, f * 0.97, 0.12, 0.6);
    this.tone('sine', 180, 50, 0.6, 0.3);
    this.burst('highpass', 3000, 1500, 0.8, 0.25, 0.2);
    const t = ctx.currentTime;
    this.duck.gain.cancelScheduledValues(t);
    this.duck.gain.setTargetAtTime(0.15, t, 0.02);
    this.duck.gain.setTargetAtTime(1, t + 1.6, 0.4);
  }

  // Победа в раунде: короткий восходящий мотив. draw — ничья: два «ну-ну».
  roundEnd(draw: boolean) {
    const notes = draw ? [392, 349] : [523, 659, 784, 1046];
    notes.forEach((f, i) => this.tone('square', f, f, 0.07, 0.18, 0.35 + i * 0.11));
  }

  splash() {
    this.burst('lowpass', 2500, 300, 0.6, 0.5, 0.6);
    this.burst('bandpass', 1200, 3500, 2, 0.15, 0.35, 0.05);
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
    this.burst('bandpass', 900 + 500 * Math.random(), 1600, 18, 0.05 + 0.1 * k, 0.25);
    this.tone('sawtooth', 210 + 60 * Math.random(), 170, 0.015 + 0.03 * k, 0.22);
  }

  countdown(n: number) {
    if (n > 0) this.tone('square', 440, 440, 0.08, 0.12);
    else this.tone('square', 880, 880, 0.1, 0.3);
  }

  click() {
    this.tone('triangle', 1200, 800, 0.08, 0.05);
  }

  // ---------- Музыка ----------
  // Меню: мягкое арпеджио. Бой: тихий бас и хай-хэт. Ноты планируются с запасом 0.2 с.

  setMusic(mode: MusicMode) {
    if (mode === this.musicMode) return;
    this.musicMode = mode;
    this.startMusic();
  }

  private startMusic() {
    window.clearInterval(this.musicTimer);
    const ctx = this.ctx;
    if (!ctx || !this.musicMode) return;
    this.nextNote = ctx.currentTime + 0.1;
    this.step = 0;
    this.musicTimer = window.setInterval(() => this.schedule(), 50);
  }

  private schedule() {
    const ctx = this.ready();
    if (!ctx) return;
    const menu = this.musicMode === 'menu';
    const beat = menu ? 60 / 100 / 2 : 60 / 128 / 2; // восьмые
    const scale = [0, 3, 5, 7, 10, 12]; // минорная пентатоника
    const chords = [57, 53, 48, 55]; // A, F, C, G (MIDI)
    while (this.nextNote < ctx.currentTime + 0.2) {
      const t = this.nextNote - ctx.currentTime, bar = Math.floor(this.step / 8) % 4, root = chords[bar];
      const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
      if (menu) {
        const n = root + scale[(this.step * 2 + bar) % scale.length];
        this.tone('triangle', midi(n + 12), midi(n + 12), 0.08, beat * 1.6, t, this.music);
        if (this.step % 8 === 0) this.tone('sine', midi(root - 12), midi(root - 12), 0.12, beat * 7, t, this.music);
      } else {
        if (this.step % 2 === 0) this.tone('sine', midi(root - 24), midi(root - 24) * 0.98, 0.16, beat * 1.2, t, this.music);
        this.burst('highpass', 7000, 6000, 1, this.step % 2 ? 0.03 : 0.05, 0.04, t, this.music);
        if (this.step % 8 === 4) this.burst('bandpass', 1800, 900, 1.2, 0.06, 0.12, t, this.music);
      }
      this.nextNote += beat;
      this.step++;
    }
  }
}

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
