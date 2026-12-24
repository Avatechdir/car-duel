// Окно аккаунта поверх игры: обычная HTML-форма, потому что на холсте Phaser нет полей ввода.
import { account, coinsText } from './account';
import { openShop } from './shop-ui';
import { icon } from './ui/dom';

let root: HTMLDivElement | null = null;

export function closeAccount() {
  root?.remove();
  root = null;
}

// Затемнение с окном поверх игры; им же пользуются магазин и настройки. Открыто одно окно за раз.
export function openOverlay(): HTMLDivElement {
  root?.remove();
  const el = root = document.createElement('div');
  el.id = 'acc';
  el.className = 'modal';
  // Клик по затемнению вокруг окна закрывает его (магазин занимает весь экран, затемнения у него нет).
  el.addEventListener('click', (e) => { if (e.target === el && el.classList.contains('modal')) closeAccount(); });
  // Клавиши в полях не должны уходить в игру.
  el.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(el);
  return el;
}
// Esc закрывает окно, где бы ни был фокус.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root) { e.stopImmediatePropagation(); closeAccount(); } }, true);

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
    box.innerHTML = `<button class="x" aria-label="Закрыть"></button><h2></h2>${stats}
      <button class="btn go play">Играть</button><button class="btn shopbtn">Магазин</button><button class="link out">Выйти из аккаунта</button>`;
    box.querySelector('h2')!.textContent = s.username;
    box.querySelector<HTMLButtonElement>('.play')!.onclick = closeAccount;
    box.querySelector<HTMLButtonElement>('.shopbtn')!.onclick = () => openShop();
    box.querySelector<HTMLButtonElement>('.out')!.onclick = async () => { await account.signOut(); render('in'); };
  } else {
    const up = tab === 'up';
    box.innerHTML = `<button class="x" aria-label="Закрыть"></button><h2>Вы играете гостем</h2><div>${stats}
      <p>Монеты гостя хранятся только на этом устройстве. ${up ? 'После регистрации они перейдут в аккаунт.' : 'Войдите, чтобы играть со своим кошельком на любом устройстве.'}</p></div>
      <div><div class="tabs"><button data-t="in" class="${up ? '' : 'on'}">Вход</button><button data-t="up" class="${up ? 'on' : ''}">Регистрация</button></div>
      <form novalidate>
        <label for="acc-name">Имя игрока</label>
        <input id="acc-name" name="username" autocomplete="username" maxlength="16" autocapitalize="off" spellcheck="false" required>
        <label for="acc-pass">Пароль${up ? ' (не меньше 6 символов)' : ''}</label>
        <input id="acc-pass" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" required>
        <button class="btn go" type="submit">${up ? 'Создать аккаунт' : 'Войти'}</button>
        <div class="err" role="alert"></div>
      </form></div>`;
    box.classList.add('two');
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
  const x = box.querySelector<HTMLButtonElement>('.x')!;
  x.append(icon('close'));
  x.onclick = closeAccount;
  root.replaceChildren(box);
  // На телефоне не открываем клавиатуру сразу — она закроет половину окна.
  if (matchMedia('(pointer: fine)').matches) box.querySelector<HTMLInputElement>('input')?.focus();
}

// Всплывающее сообщение сверху на несколько секунд.
export function toast(text: string) {
  document.getElementById('toast')?.remove();
  const t = document.createElement('div');
  t.id = 'toast';
  t.setAttribute('role', 'status');
  t.textContent = text;
  document.body.append(t);
  setTimeout(() => (t.style.opacity = '0'), 3500);
  setTimeout(() => t.remove(), 4000);
}
