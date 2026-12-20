// Окно аккаунта поверх игры: обычная HTML-форма, потому что на холсте Phaser нет полей ввода.
import { account, coinsText } from './account';
import { openShop } from './shop-ui';

const css = `
#acc { position: fixed; inset: 0; z-index: 10; display: flex; align-items: center; justify-content: center; background: #0009;
  font-family: system-ui, sans-serif; color: #fff; user-select: text; -webkit-user-select: text; touch-action: auto; }
#acc .box { position: relative; width: min(360px, 92vw); max-height: 92vh; overflow: auto; box-sizing: border-box; padding: 20px; background: #262e3d; border-radius: 12px; }
#acc h2 { margin: 0 0 12px; font-size: 22px; }
#acc p { margin: 8px 0; color: #c3cad6; font-size: 15px; line-height: 1.35; }
#acc .x { position: absolute; top: 6px; right: 6px; width: 40px; height: 40px; border: 0; background: none; color: #9aa4b2; font-size: 26px; cursor: pointer; }
#acc .tabs { display: flex; gap: 6px; margin-bottom: 12px; }
#acc .tabs button { flex: 1; padding: 10px; border: 0; border-radius: 8px; background: #3a4256; color: #c3cad6; font-size: 16px; cursor: pointer; }
#acc .tabs button.on { background: #3e8ef7; color: #fff; }
#acc label { display: block; margin: 10px 0 4px; font-size: 14px; color: #9aa4b2; }
#acc input { width: 100%; box-sizing: border-box; padding: 10px; border: 1px solid #4a5468; border-radius: 8px; background: #1d2430; color: #fff; font-size: 17px; }
#acc .go { width: 100%; margin-top: 16px; padding: 12px; border: 0; border-radius: 8px; background: #2f9e6b; color: #fff; font-size: 18px; cursor: pointer; }
#acc .go.out { width: auto; margin: 14px auto 0; display: block; padding: 6px 14px; background: none; color: #9aa4b2; font-size: 15px; text-decoration: underline; }
#acc .go.shopbtn { margin-top: 10px; background: #8a6a1f; }
#toast { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 11; max-width: 92vw; padding: 10px 18px; border-radius: 10px;
  background: #2f9e6bee; color: #fff; font: 16px system-ui, sans-serif; text-align: center; pointer-events: none; transition: opacity 0.4s; }
#acc .go:disabled { opacity: 0.6; cursor: default; }
#acc .err { min-height: 20px; margin-top: 10px; color: #ff8a8c; font-size: 14px; }
#acc .stats { display: grid; grid-template-columns: 1fr auto; gap: 6px 12px; margin: 12px 0; font-size: 16px; }
#acc .stats b { text-align: right; }
/* Телефон боком: статистика слева, форма справа. */
@media (max-height: 500px) and (min-width: 600px) {
  #acc .box.acc2 { width: min(680px, 96vw); display: grid; grid-template-columns: 1fr 1fr; gap: 0 20px; }
  #acc .box.acc2 h2 { grid-column: 1 / -1; }
}
`;

let root: HTMLDivElement | null = null;

// Пока окно открыто, игра под ним не должна ловить нажатия: Phaser слушает отпускание мыши на всём окне,
// и нажатие на кнопку окна иначе срабатывает ещё и на кнопке меню под ним.
let blockGame: (blocked: boolean) => void = () => {};
export function onOverlayChange(f: (blocked: boolean) => void) {
  blockGame = f;
}

export function closeAccount() {
  if (!root) return;
  root.remove();
  root = null;
  setTimeout(() => blockGame(false)); // после того как текущее нажатие закончится
}

// Затемнение с окном поверх игры; им же пользуется магазин (shop-ui.ts). Открыто одно окно за раз.
export function openOverlay(): HTMLDivElement {
  if (!document.getElementById('acc-css')) {
    const st = document.createElement('style');
    st.id = 'acc-css';
    st.textContent = css;
    document.head.append(st);
  }
  root?.remove();
  root = document.createElement('div');
  root.id = 'acc';
  // Клик по затемнению вокруг окна закрывает его.
  root.addEventListener('click', (e) => { if (e.target === root) closeAccount(); });
  // Клавиши в полях не должны уходить в игру.
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closeAccount(); });
  document.body.append(root);
  blockGame(true);
  return root;
}

export function openAccount() {
  openOverlay();
  render('in');
}

function render(tab: 'in' | 'up') {
  if (!root) return;
  const s = account.state;
  const stats = `<div class="stats"><span>Монеты</span><b>${s.coins}</b><span>Сыграно матчей</span><b>${s.played}</b><span>Побед над ботами</span><b>${s.wonVsBot}</b><span>Пройдено гонщиков</span><b>${s.ladder} из 10</b></div>`;
  const box = document.createElement('div');
  box.className = 'box';
  if (s.username !== null) {
    // Вошедший игрок: кто он, его кошелёк и что делать дальше — играть или в магазин; выйти — мелко внизу.
    box.innerHTML = `<button class="x" aria-label="Закрыть">×</button><h2></h2>${stats}
      <button class="go play">Играть</button><button class="go shopbtn">Магазин</button><button class="go out">Выйти из аккаунта</button>`;
    box.querySelector('h2')!.textContent = s.username;
    box.querySelector<HTMLButtonElement>('.play')!.onclick = closeAccount;
    box.querySelector<HTMLButtonElement>('.shopbtn')!.onclick = () => openShop();
    box.querySelector<HTMLButtonElement>('.out')!.onclick = async () => { await account.signOut(); render('in'); };
  } else {
    const up = tab === 'up';
    box.innerHTML = `<button class="x" aria-label="Закрыть">×</button><h2>Вы играете гостем</h2><div>${stats}
      <p>Монеты гостя хранятся только на этом устройстве. ${up ? 'После регистрации они перейдут в аккаунт.' : 'Войдите, чтобы играть со своим кошельком на любом устройстве.'}</p></div>
      <div><div class="tabs"><button data-t="in" class="${up ? '' : 'on'}">Вход</button><button data-t="up" class="${up ? 'on' : ''}">Регистрация</button></div>
      <form novalidate>
        <label for="acc-name">Имя игрока</label>
        <input id="acc-name" name="username" autocomplete="username" maxlength="16" autocapitalize="off" spellcheck="false" required>
        <label for="acc-pass">Пароль${up ? ' (не меньше 6 символов)' : ''}</label>
        <input id="acc-pass" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" required>
        <button class="go" type="submit">${up ? 'Создать аккаунт' : 'Войти'}</button>
        <div class="err" role="alert"></div>
      </form></div>`;
    box.classList.add('acc2');
    box.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => (b.onclick = () => render(b.dataset.t as 'in' | 'up')));
    const form = box.querySelector('form')!;
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = (form.elements.namedItem('username') as HTMLInputElement).value;
      const pass = (form.elements.namedItem('password') as HTMLInputElement).value;
      const btn = form.querySelector<HTMLButtonElement>('.go')!;
      const err = form.querySelector<HTMLDivElement>('.err')!;
      btn.disabled = true;
      btn.textContent = up ? 'Создаём…' : 'Входим…';
      err.textContent = '';
      const problem = up ? await account.signUp(name, pass) : await account.signIn(name, pass);
      if (problem) {
        err.textContent = problem;
        btn.disabled = false;
        btn.textContent = up ? 'Создать аккаунт' : 'Войти';
      } else {
        // Вошли: окно закрывается, игрок в меню, короткое сообщение — кто он и что стало с прогрессом гостя.
        closeAccount();
        const st = account.state;
        toast(`Вы вошли как ${st.username} · ${coinsText(st.coins)}` + (up && account.guestMoved ? '\nМонеты и покупки гостя перенесены в аккаунт' : ''));
      }
    };
  }
  box.querySelector<HTMLButtonElement>('.x')!.onclick = closeAccount;
  root.replaceChildren(box);
  // На телефоне не открываем клавиатуру сразу — она закроет половину окна.
  if (matchMedia('(pointer: fine)').matches) box.querySelector<HTMLInputElement>('input')?.focus();
}

// Всплывающее сообщение сверху на несколько секунд.
function toast(text: string) {
  document.getElementById('toast')?.remove();
  const t = document.createElement('div');
  t.id = 'toast';
  t.setAttribute('role', 'status');
  t.style.whiteSpace = 'pre-line';
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => (t.style.opacity = '0'), 3500);
  setTimeout(() => t.remove(), 4000);
}
