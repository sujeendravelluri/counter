import { api, ApiError, uploadAvatar } from '../api.js';
import { avatar, h, toast } from '../dom.js';
import { applySession, state } from '../store.js';

export async function account() {
  if (!state.user) throw new ApiError(401, null);
  const node = h('div', {});
  async function reload() {
    applySession(await api('/session'));
    draw();
  }
  function draw() {
    const u = state.user;
    const nameError = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const picError = h('p', { class: 'form-error', role: 'alert', hidden: true });
    node.replaceChildren(
      h('div', { class: 'profile-head' }, avatar(u), h('div', {}, h('h1', {}, u.displayName), h('p', { class: 'muted' }, `${u.email}, ${u.role}`))),
      h('div', { class: 'stack narrow' },
        h('form', { class: 'form', onSubmit: async (e) => {
          e.preventDefault();
          nameError.hidden = true;
          try {
            await api('/me', { method: 'PATCH', json: { displayName: new FormData(e.target).get('displayName') } });
            toast('Name updated');
            await reload();
          } catch (err) {
            nameError.textContent = err instanceof ApiError ? err.message : 'Could not save';
            nameError.hidden = false;
          }
        } },
          h('div', { class: 'field' }, h('label', { for: 'dn' }, 'Display name'), h('input', { id: 'dn', name: 'displayName', value: u.displayName, maxlength: 40, required: true })),
          nameError, h('button', { class: 'btn', type: 'submit' }, 'Save name')),
        h('div', { class: 'form' },
          h('div', { class: 'field' }, h('label', { for: 'pic' }, 'Profile photo'), h('input', { id: 'pic', type: 'file', accept: 'image/png,image/jpeg,image/webp', onChange: async (e) => {
            const file = e.target.files[0];
            picError.hidden = true;
            if (!file) return;
            try {
              await uploadAvatar(file);
              toast('Photo updated');
              await reload();
            } catch (err) {
              picError.textContent = err instanceof ApiError ? err.message : 'Upload failed';
              picError.hidden = false;
              e.target.value = '';
            }
          } }), h('small', { class: 'muted' }, 'PNG, JPEG or WebP up to 2 MB. The server checks the file contents, not its name.')),
          picError)),
    );
  }
  draw();
  return { node, title: 'Account' };
}
