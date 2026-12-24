// Аккаунт игрока: гость (всё на этом устройстве) или вход по имени и паролю (Supabase).
// Монеты, покупки, лестница и серия аккаунта меняются только на сервере (supabase/migrations), здесь — запросы к нему.
// Гость считает всё сам по тем же правилам (settleGuest повторяет record_match) и хранит в localStorage.
import { createClient, type AuthError } from '@supabase/supabase-js';
import type { BotLevel } from '../sim/config';
import { priceOf } from './shopCatalog';
import { CAR_IDS, type CarId } from '../sim/cars';
import { OLD_CAR_PRICE, unlockedCars } from '../sim/career';
import { RACERS } from '../sim/racers';

const supabase = createClient('https://eonqtafobcaoplrvhrcv.supabase.co', 'sb_publishable_kJmDpE_jUHZAxnn5ppPZoA_bbMRq6-R');

const GUEST_KEY = 'car-duel-guest';
// Стартовая сумма нового игрока. На сервере она же — default у progress.coins в supabase/migrations.
export const START_COINS = 300;

export type MatchMode = 'bot' | 'pvp' | 'ladder';

// Карьера (как ladder_racer на сервере): этапы 0–2 лёгкие, 3–5 средние, 6–9 сложные;
// за первую победу на этапе i — 100 + 50·i монет, его цвет-трофей (TROPHIES[i] в shopCatalog) и машинка этапа (RACERS[i].unlocks).
export const ladderLevel = (i: number): BotLevel => (i < 3 ? 'easy' : i < 6 ? 'medium' : 'hard');
export const ladderPrize = (i: number) => 100 + 50 * i;
export const TROPHY_IDS = ['t-mint', 't-caramel', 't-lavender', 't-bordeaux', 't-copper', 't-lime', 't-granite', 't-gold', 't-raspberry', 't-chrome'];

interface GuestMatch { mode: MatchMode; level: BotLevel | null; arena: string | null; my: number; their: number; won: boolean | null; racer: number | null; at: string }
interface Streak { wins: number; sum: number; open: boolean }
interface Wallet { coins: number; owned: string[]; car: string; color: string | null; paint: string | null; ladder: number; streak: Streak }
interface Guest extends Wallet { bonusDay: string | null; lastMatchAt: number; matches: GuestMatch[]; careerMigrated?: boolean }

export interface AccountState extends Wallet {
  username: string | null; // null — гость
  played: number;
  wonVsBot: number;
  loading: boolean; // вошедший игрок: кошелёк и карьера ещё грузятся с сервера
  offline: boolean; // вошедший игрок: сервер не ответил, показан последний известный прогресс (победы не засчитаются)
}

// Итог матча для экрана после партии.
export interface MatchResult {
  coins: number; // зачислено в кошелёк сейчас
  reward: number; // награда за сам матч (у победы над ботом — ушла в банк серии)
  bank: number; // банк серии после матча (0 — серии нет)
  wins: number; // побед подряд в серии
  burned: number; // сгоревший банк
  prize: number; // приз лестницы
  trophy: string | null;
  car: string | null; // машинка, открытая этим этапом карьеры
  carRefund: number; // машинка этапа уже была куплена — вместо неё её старая цена
  bonus: boolean; // сработал «первый матч дня ×2»
}

// 1 монета, 2 монеты, 5 монет.
export function coinsText(n: number): string {
  const d = Math.abs(n) % 100, u = d % 10;
  const w = d > 10 && d < 20 ? 'монет' : u === 1 ? 'монета' : u >= 2 && u <= 4 ? 'монеты' : 'монет';
  return `${n} ${w}`;
}

const today = () => new Date().toISOString().slice(0, 10); // день по UTC, как current_date на сервере
export const bankOf = (s: Streak) => (s.wins > 0 ? s.sum * 2 ** (s.wins - 1) : 0);

// Награда за матч без бонуса дня: раунд +10, победа +50; Лёгкий ×0,5, Средний ×1, Сложный ×1,5; вдвоём +30.
export function matchReward(mode: MatchMode, level: BotLevel, my: number, their: number): number {
  if (mode === 'pvp') return 30;
  const base = my * 10 + (my > their ? 50 : 0);
  return Math.round(base * (level === 'easy' ? 0.5 : level === 'hard' ? 1.5 : 1));
}

function freshGuest(): Guest {
  return { coins: START_COINS, owned: ['zhuk'], car: 'zhuk', color: null, paint: null, ladder: 0, streak: { wins: 0, sum: 0, open: false },
    bonusDay: null, lastMatchAt: 0, matches: [] };
}

function loadGuest(): Guest {
  let g: Guest;
  try {
    g = { ...freshGuest(), ...JSON.parse(localStorage.getItem(GUEST_KEY) ?? '{}') };
  } catch {
    g = freshGuest();
  }
  // Один раз после появления карьеры: машинки за пройденные этапы, уже купленные — возвращаются ценой (как на сервере).
  if (!g.careerMigrated) {
    for (const c of unlockedCars(g.ladder)) {
      if (g.owned.includes(c)) g.coins += OLD_CAR_PRICE[c] ?? 0;
      else g.owned = [...g.owned, c];
    }
    g.careerMigrated = true;
    try { saveGuest(g); } catch { /* без localStorage перенос повторится при следующем запуске — он без последствий только для нового гостя */ }
  }
  return g;
}

const saveGuest = (g: Guest) => localStorage.setItem(GUEST_KEY, JSON.stringify(g));

function guestState(g: Guest): AccountState {
  return {
    username: null, coins: g.coins, owned: g.owned, car: g.car, color: g.color, paint: g.paint, ladder: g.ladder, streak: g.streak,
    played: g.matches.length, wonVsBot: g.matches.filter((m) => m.mode !== 'pvp' && m.won).length, loading: false, offline: false,
  };
}

// Тот же расчёт, что record_match на сервере, — для гостя.
function settleGuest(g: Guest, mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null): MatchResult {
  const res: MatchResult = { coins: 0, reward: 0, bank: 0, wins: 0, burned: 0, prize: 0, trophy: null, car: null, carRefund: 0, bonus: false };
  const s = g.streak;
  if (mode === 'ladder') level = ladderLevel(racer ?? 0);
  if (s.wins > 0 && !s.open) { res.coins += bankOf(s); s.wins = 0; s.sum = 0; }
  const won = my > their;
  let reward = matchReward(mode, level, my, their);
  if (Date.now() - g.lastMatchAt < 20_000) reward = 0; // как на сервере: чаще раза в 20 с не награждаем
  else if (mode !== 'pvp' && reward > 0 && g.bonusDay !== today()) { reward *= 2; res.bonus = true; g.bonusDay = today(); }
  g.lastMatchAt = Date.now();
  res.reward = reward;
  if (mode !== 'pvp' && won) {
    if (!s.open) { s.wins = 0; s.sum = 0; }
    s.wins += 1; s.sum += reward; s.open = false;
    if (s.wins >= 4) { res.coins += s.sum * 8; s.wins = 0; s.sum = 0; }
  } else if (mode !== 'pvp') {
    if (s.open) res.burned = bankOf(s);
    s.wins = 0; s.sum = 0; s.open = false;
    res.coins += reward;
  } else res.coins += reward;
  if (mode === 'ladder' && won && racer === g.ladder) {
    res.prize = ladderPrize(racer);
    res.trophy = TROPHY_IDS[racer];
    res.coins += res.prize;
    g.ladder += 1;
    if (!g.owned.includes(res.trophy)) g.owned = [...g.owned, res.trophy];
    const car = RACERS[racer].unlocks;
    if (car && g.owned.includes(car)) { res.carRefund = OLD_CAR_PRICE[car] ?? 0; res.coins += res.carRefund; }
    else if (car) { res.car = car; g.owned = [...g.owned, car]; }
  }
  g.coins += res.coins;
  res.bank = bankOf(s);
  res.wins = s.wins;
  g.matches.push({ mode, level: mode === 'pvp' ? null : level, arena, my, their, won: mode === 'pvp' ? null : won, racer, at: new Date().toISOString() });
  return res;
}

// Имя превращается во внутренний адрес почты: hex от UTF-8, чтобы подходили и русские имена.
// Почту никто не читает, подтверждение в проекте выключено.
function nameToEmail(name: string): string {
  const hex = Array.from(new TextEncoder().encode(name.trim().toLowerCase()), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex}@car-duel.local`;
}

export const NAME_RULE = /^[\p{L}\p{N}_-]{3,16}$/u;

function authMessage(e: AuthError | Error): string {
  const code = (e as AuthError).code;
  if (code === 'user_already_exists' || code === 'email_exists') return 'Это имя уже занято';
  if (code === 'invalid_credentials') return 'Неверное имя или пароль';
  if (code === 'weak_password') return 'Пароль слишком простой: нужно не меньше 6 символов';
  if (code?.startsWith('over_')) return 'Слишком много попыток, подождите минуту';
  if (e.name === 'AuthRetryableFetchError' || e instanceof TypeError) return 'Нет связи с сервером';
  return 'Не получилось: ' + e.message;
}

class Account {
  state: AccountState = guestState(loadGuest());
  guestMoved = false; // при последней регистрации гостевой прогресс перенесён в аккаунт
  private listeners = new Set<() => void>();

  onChange(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  private get guest() {
    return this.state.username === null;
  }

  // Изменить гостя на устройстве и показать новое состояние.
  private withGuest<T>(f: (g: Guest) => T): T {
    const g = loadGuest();
    const out = f(g);
    saveGuest(g);
    this.state = guestState(g);
    this.emit();
    return out;
  }

  // При запуске: если на устройстве сохранён вход — подтягиваем кошелёк с сервера.
  async init() {
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      this.state = { ...this.state, loading: true };
      this.emit();
      await this.refresh();
    }
  }

  // Загрузить профиль, кошелёк и счётчики матчей вошедшего игрока.
  async refresh() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      this.state = guestState(loadGuest());
      this.emit();
      return;
    }
    const uid = session.user.id;
    const [profile, progress, played, won] = await Promise.all([
      supabase.from('profiles').select('username').eq('id', uid).single(),
      supabase.from('progress').select('coins, owned, car, color, paint, ladder, streak_wins, streak_sum, streak_open').eq('user_id', uid).single(),
      supabase.from('matches').select('id', { count: 'exact', head: true }),
      supabase.from('matches').select('id', { count: 'exact', head: true }).neq('mode', 'pvp').eq('won', true),
    ]);
    const username = profile.data?.username ?? (session.user.user_metadata.username as string | undefined) ?? '…';
    const p = progress.data;
    // Без связи показываем имя и последний известный кошелёк.
    this.state = {
      ...this.state,
      ...(p ? { coins: p.coins, owned: p.owned, car: p.car, color: p.color, paint: p.paint, ladder: p.ladder,
        streak: { wins: p.streak_wins, sum: p.streak_sum, open: p.streak_open } } : {}),
      username, played: played.count ?? this.state.played, wonVsBot: won.count ?? this.state.wonVsBot,
      loading: false, offline: !p,
    };
    this.emit();
  }

  // Регистрация: аккаунт, затем перенос гостевых монет (с банком серии), покупок, лестницы и матчей; гость обнуляется.
  async signUp(name: string, password: string): Promise<string | null> {
    if (!NAME_RULE.test(name.trim())) return 'Имя: от 3 до 16 букв или цифр, можно _ и -';
    if (password.length < 6) return 'Пароль: не меньше 6 символов';
    const { data, error } = await supabase.auth.signUp({ email: nameToEmail(name), password, options: { data: { username: name.trim() } } });
    if (error) return authMessage(error);
    if (!data.session) return 'Аккаунт создан, но вход не выполнен: в Supabase включено подтверждение почты';
    const g = loadGuest();
    const claim = await supabase.rpc('claim_guest', {
      p_coins: g.coins + bankOf(g.streak), p_owned: g.owned, p_car: g.car, p_color: g.color, p_paint: g.paint,
      p_matches: g.matches, p_ladder: g.ladder,
    });
    if (!claim.error) {
      // Было что переносить: монеты сверх стартовых, покупки или сыгранные матчи.
      this.guestMoved = g.coins + bankOf(g.streak) !== START_COINS || g.owned.length > 1 || g.matches.length > 0;
      saveGuest(freshGuest());
    }
    await this.refresh();
    return null;
  }

  async signIn(name: string, password: string): Promise<string | null> {
    if (!name.trim() || !password) return 'Введите имя и пароль';
    const { error } = await supabase.auth.signInWithPassword({ email: nameToEmail(name), password });
    if (error) return authMessage(error);
    await this.refresh();
    return null;
  }

  async signOut() {
    await supabase.auth.signOut({ scope: 'local' });
    await this.refresh();
  }

  // Покупка. Гость платит из монет на устройстве, аккаунт — через сервер (он сам проверяет цену).
  async buy(item: string): Promise<string | null> {
    if (CAR_IDS.includes(item as CarId)) return 'Машинки открываются в карьере'; // как buy_item на сервере
    const price = priceOf(item);
    if (this.state.owned.includes(item)) return null;
    if (this.state.coins < price) return 'Не хватает монет';
    if (this.guest) {
      this.withGuest((g) => { g.coins -= price; g.owned = [...g.owned, item]; });
      return null;
    }
    const { error } = await supabase.rpc('buy_item', { p_item: item });
    if (error) return /fetch/i.test(error.message) ? 'Нет связи с сервером' : 'Покупка не прошла, попробуйте ещё раз';
    await this.refresh();
    return null;
  }

  // Выбор машинки, цвета и раскраски из своего (null — цвет команды / родная раскраска).
  async equip(car: string, color: string | null, paint: string | null): Promise<string | null> {
    if (this.guest) {
      this.withGuest((g) => Object.assign(g, { car, color, paint }));
      return null;
    }
    const prev = this.state;
    this.state = { ...prev, car, color, paint };
    this.emit();
    const { error } = await supabase.rpc('equip', { p_car: car, p_color: color, p_paint: paint });
    if (error) {
      this.state = prev;
      this.emit();
      return 'Не сохранилось: нет связи с сервером';
    }
    return null;
  }

  // Итог матча: расчёт у гостя или на сервере. null — нет связи, ничего не начислено.
  async recordMatch(mode: MatchMode, level: BotLevel, arena: string | null, my: number, their: number, racer: number | null = null): Promise<MatchResult | null> {
    if (this.guest) return this.withGuest((g) => settleGuest(g, mode, level, arena, my, their, racer));
    const { data, error } = await supabase.rpc('record_match', { p_mode: mode, p_level: level, p_arena: arena, p_my: my, p_their: their, p_racer: racer });
    if (error) {
      this.state = { ...this.state, offline: true };
      this.emit();
      return null;
    }
    const d = { car: null, carRefund: 0, ...(data as object) } as Omit<MatchResult, 'bonus'>; // старый сервер без карьеры не шлёт car
    await this.refresh();
    return { ...d, bonus: d.reward > matchReward(mode, mode === 'ladder' ? ladderLevel(racer ?? 0) : level, my, their) };
  }

  // Серия «всё или ничего»: забрать банк (возвращает зачисленное) или рискнуть на следующий матч.
  async streakTake(): Promise<number> {
    if (this.guest) return this.withGuest((g) => { const b = bankOf(g.streak); g.coins += b; g.streak = { wins: 0, sum: 0, open: false }; return b; });
    const { data } = await supabase.rpc('streak_take');
    await this.refresh();
    return (data as number | null) ?? 0;
  }

  async streakRisk() {
    if (this.guest) {
      this.withGuest((g) => { if (g.streak.wins >= 1 && g.streak.wins <= 3) g.streak.open = true; });
      return;
    }
    await supabase.rpc('streak_risk');
    await this.refresh();
  }
}

export const account = new Account();
