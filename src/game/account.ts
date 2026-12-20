// Аккаунт игрока: гость (всё на этом устройстве) или вход по имени и паролю (Supabase).
// Монеты и покупки аккаунта меняются только на сервере (supabase/migrations), здесь — запросы к нему.
// Гость считает награду сам по тем же правилам (matchReward) и хранит её в localStorage.
import { createClient, type AuthError } from '@supabase/supabase-js';
import type { BotLevel } from '../sim/config';
import type { Mode } from '../sim/match';
import { priceOf } from './shopCatalog';

const supabase = createClient('https://eonqtafobcaoplrvhrcv.supabase.co', 'sb_publishable_kJmDpE_jUHZAxnn5ppPZoA_bbMRq6-R');

const GUEST_KEY = 'car-duel-guest';
// Стартовая сумма нового игрока. На сервере она же — default у progress.coins в supabase/migrations.
export const START_COINS = 300;

interface GuestMatch { mode: Mode; level: BotLevel | null; arena: string | null; my: number; their: number; won: boolean | null; at: string }
interface Wallet { coins: number; owned: string[]; car: string; color: string | null; paint: string | null }
interface Guest extends Wallet { bonusDay: string | null; matches: GuestMatch[] }

export interface AccountState extends Wallet {
  username: string | null; // null — гость
  played: number;
  wonVsBot: number;
}

// 1 монета, 2 монеты, 5 монет.
export function coinsText(n: number): string {
  const d = Math.abs(n) % 100, u = d % 10;
  const w = d > 10 && d < 20 ? 'монет' : u === 1 ? 'монета' : u >= 2 && u <= 4 ? 'монеты' : 'монет';
  return `${n} ${w}`;
}

const today = () => new Date().toISOString().slice(0, 10); // день по UTC, как current_date на сервере

// Награда за матч. Те же правила, что в record_match на сервере.
export function matchReward(mode: Mode, level: BotLevel, my: number, their: number, firstToday: boolean): number {
  if (mode !== 'bot') return 30;
  const base = my * 10 + (my > their ? 50 : 0);
  const mult = level === 'easy' ? 0.5 : level === 'hard' ? 1.5 : 1;
  return Math.round(base * mult * (firstToday ? 2 : 1));
}

function freshGuest(): Guest {
  return { coins: START_COINS, owned: ['zhuk'], car: 'zhuk', color: null, paint: null, bonusDay: null, matches: [] };
}

function loadGuest(): Guest {
  try {
    return { ...freshGuest(), ...JSON.parse(localStorage.getItem(GUEST_KEY) ?? '{}') };
  } catch {
    return freshGuest();
  }
}

const saveGuest = (g: Guest) => localStorage.setItem(GUEST_KEY, JSON.stringify(g));

function guestState(g: Guest): AccountState {
  return {
    username: null, coins: g.coins, owned: g.owned, car: g.car, color: g.color, paint: g.paint,
    played: g.matches.length, wonVsBot: g.matches.filter((m) => m.mode === 'bot' && m.won).length,
  };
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
  private listeners = new Set<() => void>();

  onChange(f: () => void) {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  // При запуске: если на устройстве сохранён вход — подтягиваем кошелёк с сервера.
  async init() {
    const { data } = await supabase.auth.getSession();
    if (data.session) await this.refresh();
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
      supabase.from('progress').select('coins, owned, car, color, paint').eq('user_id', uid).single(),
      supabase.from('matches').select('id', { count: 'exact', head: true }),
      supabase.from('matches').select('id', { count: 'exact', head: true }).eq('mode', 'bot').eq('won', true),
    ]);
    const username = profile.data?.username ?? (session.user.user_metadata.username as string | undefined) ?? '…';
    // Без связи показываем имя и последний известный кошелёк.
    const w = progress.data ?? this.state;
    this.state = {
      username, coins: w.coins, owned: w.owned, car: w.car, color: w.color, paint: w.paint,
      played: played.count ?? this.state.played, wonVsBot: won.count ?? this.state.wonVsBot,
    };
    this.emit();
  }

  // Регистрация: аккаунт, затем перенос гостевых монет, покупок и матчей; гость на устройстве обнуляется.
  async signUp(name: string, password: string): Promise<string | null> {
    if (!NAME_RULE.test(name.trim())) return 'Имя: от 3 до 16 букв или цифр, можно _ и -';
    if (password.length < 6) return 'Пароль: не меньше 6 символов';
    const { data, error } = await supabase.auth.signUp({ email: nameToEmail(name), password, options: { data: { username: name.trim() } } });
    if (error) return authMessage(error);
    if (!data.session) return 'Аккаунт создан, но вход не выполнен: в Supabase включено подтверждение почты';
    const g = loadGuest();
    const claim = await supabase.rpc('claim_guest', {
      p_coins: g.coins, p_owned: g.owned, p_car: g.car, p_color: g.color, p_paint: g.paint, p_matches: g.matches,
    });
    if (!claim.error) saveGuest(freshGuest());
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
    const price = priceOf(item);
    if (this.state.owned.includes(item)) return null;
    if (this.state.coins < price) return 'Не хватает монет';
    if (this.state.username === null) {
      const g = loadGuest();
      g.coins -= price;
      g.owned = [...g.owned, item];
      saveGuest(g);
      this.state = { ...this.state, coins: g.coins, owned: g.owned };
      this.emit();
      return null;
    }
    const { error } = await supabase.rpc('buy_item', { p_item: item });
    if (error) return /fetch/i.test(error.message) ? 'Нет связи с сервером' : 'Покупка не прошла, попробуйте ещё раз';
    await this.refresh();
    return null;
  }

  // Выбор машинки, цвета и раскраски из купленного (null — цвет команды / родная раскраска).
  async equip(car: string, color: string | null, paint: string | null): Promise<string | null> {
    const prev = this.state;
    this.state = { ...prev, car, color, paint };
    this.emit();
    if (prev.username === null) {
      saveGuest({ ...loadGuest(), car, color, paint });
      return null;
    }
    const { error } = await supabase.rpc('equip', { p_car: car, p_color: color, p_paint: paint });
    if (error) {
      this.state = prev;
      this.emit();
      return 'Не сохранилось: нет связи с сервером';
    }
    return null;
  }

  // Итог матча: монеты гостю или запрос на сервер. Возвращает начисленное, null — нет связи.
  async recordMatch(mode: Mode, level: BotLevel, arena: string | null, my: number, their: number): Promise<number | null> {
    const won = mode === 'bot' ? my > their : null;
    if (this.state.username === null) {
      const g = loadGuest();
      // Бонус дня тратится только на матч, за который есть монеты.
      const firstToday = mode === 'bot' && g.bonusDay !== today() && matchReward(mode, level, my, their, false) > 0;
      const coins = matchReward(mode, level, my, their, firstToday);
      if (firstToday) g.bonusDay = today();
      g.coins += coins;
      g.matches.push({ mode, level: mode === 'bot' ? level : null, arena, my, their, won, at: new Date().toISOString() });
      saveGuest(g);
      this.state = guestState(g);
      this.emit();
      return coins;
    }
    const { data, error } = await supabase.rpc('record_match', { p_mode: mode, p_level: level, p_arena: arena, p_my: my, p_their: their });
    if (error) return null;
    this.state = { ...this.state, coins: this.state.coins + data, played: this.state.played + 1, wonVsBot: this.state.wonVsBot + (won ? 1 : 0) };
    this.emit();
    return data as number;
  }
}

export const account = new Account();
