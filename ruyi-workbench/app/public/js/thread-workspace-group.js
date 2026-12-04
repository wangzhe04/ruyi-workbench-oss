export async function openThreadWorkspaceGroup({ session, api, t, el, buildModal, toast, apiErrText }) {
  const call = (operation, group) => api('/api/session/workspace-group', {method:'POST',
    body:JSON.stringify({sessionId:session.id, operation, group})});
  const body = el('div'), footer = el('div','thread-batch-footer');
  const modal = buildModal(t('workspaceGroup.title'), body, footer);
  const close = el('button','',t('common.close'));
  close.onclick = () => modal.close();
  footer.append(close);
  async function draw(response) {
    body.replaceChildren(el('p','',session.title || session.id), el('p','muted',t('workspaceGroup.scope')));
    footer.replaceChildren(close);
    const submit = (label, operation, value) => {
      const button = el('button','primary',t(label));
      button.dataset.groupAction = operation;
      button.onclick = async () => {
        button.disabled = true;
        try { await draw(await call(operation,value?.())); }
        catch (error) { button.disabled = false; toast(apiErrText(error),'err'); }
      };
      footer.append(button);
    };
    if (!response.group) {
      const label = el('label','',t('workspaceGroup.name')), input = el('input');
      input.maxLength = 40;
      label.append(input);
      body.append(label);
      submit('workspaceGroup.join','join',() => input.value.trim());
      input.focus();
      return;
    }
    body.append(el('p','',t('workspaceGroup.current',{group:response.group,count:response.members})));
    for (const row of response.recent) {
      body.append(el('p','',t('workspaceGroup.change',{by:row.by,
        op:t('workspaceGroup.op.'+row.op),path:row.path === '[protected path]' ? t('workspaceGroup.protected') : row.path})));
    }
    submit('workspaceGroup.leave','leave');
  }
  try { await draw(await call('status')); } catch (error) { toast(apiErrText(error),'err'); }
}
