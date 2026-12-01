/* Administrace – správci. */
(function (A) {
  'use strict';

  const { S, esc, app, call, updateBar, errorBox, loading } = A;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // =====================================================================
  // Správci
  // =====================================================================

  async function viewUsers() {
    loading();
    if (!S.me) S.me = (await call('me')).user;
    updateBar();
    const data = await call('users');
    renderUsers(data.users);
  }

  function renderUsers(users) {
    const roleOpts = {
      organizer: 'pořadatel (pořadatelská sekce – své akce)',
      clubadmin: 'klubový admin (celá klubová sekce + své akce)',
      superadmin: 'hlavní správce (vše)',
    };
    app.innerHTML = `
      <h1>Správci</h1>
      <p class="muted">Kdo se může přihlásit do administrace.
        <strong>Pořadatel</strong> vidí v pořadatelské sekci akce, které založil nebo u kterých je uveden jako správce.
        <strong>Klubový admin</strong> má navíc plný přístup k celé klubové sekci (otevírání přihlašování, přihlášky, exporty).
        <strong>Hlavní správce</strong> vidí vše a spravuje správce.</p>
      <div class="card table-wrap"><table class="admin-table">
        <thead><tr><th>E-mail (Google účet)</th><th>Jméno</th><th>Klub</th><th>Role</th><th>Aktivní</th><th></th></tr></thead>
        <tbody>${users.map((u) => `<tr data-email="${esc(u.email)}">
          <td>${esc(u.email)}</td>
          <td><input data-f="name" value="${esc(u.name || '')}"></td>
          <td><input data-f="club" value="${esc(u.club || '')}"></td>
          <td><select data-f="role">${A.options(roleOpts, u.role)}</select></td>
          <td><select data-f="active">${A.options({ ANO: 'ano', NE: 'ne' }, u.active === 'NE' ? 'NE' : 'ANO')}</select></td>
          <td><button type="button" class="link" data-save>Uložit</button></td>
        </tr>`).join('')}</tbody></table></div>
      <form class="card" id="add-user">
        <h2>Přidat správce</h2>
        <div class="grid grid-3">
          <label>E-mail (Google účet) <span class="req">*</span><input name="email" type="email"></label>
          <label>Jméno<input name="name"></label>
          <label>Klub<input name="club"></label>
          <label>Role<select name="role">${A.options(roleOpts, 'organizer')}</select></label>
        </div>
        <div id="user-errors"></div>
        <p class="actions"><button class="primary">Přidat</button></p>
      </form>`;

    const save = async (user) => {
      $('#user-errors').innerHTML = '';
      try {
        renderUsers((await call('saveUser', { user })).users);
      } catch (e) {
        $('#user-errors').innerHTML = errorBox(e);
      }
    };
    $$('[data-save]').forEach((b) => b.addEventListener('click', () => {
      const tr = b.closest('tr');
      save({
        email: tr.dataset.email,
        name: $('[data-f="name"]', tr).value, club: $('[data-f="club"]', tr).value,
        role: $('[data-f="role"]', tr).value, active: $('[data-f="active"]', tr).value,
      });
    }));
    $('#add-user').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      save({ email: f.email.value, name: f.name.value, club: f.club.value, role: f.role.value, active: 'ANO' });
    });
  }

  Object.assign(A, { viewUsers });
})(window.Admin);
