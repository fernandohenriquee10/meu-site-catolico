/* Integração real com Supabase. Configure URL e chave pública antes de publicar. */
(() => {
  const SUPABASE_URL = 'https://rsckybcdylqcvfwsxynk.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_7np57VULftVaVSBy6cA-5w_P7jiEBU3';
  const configured = !SUPABASE_URL.includes('SEU-PROJETO') && !SUPABASE_ANON_KEY.includes('SUA_CHAVE');

  document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const authError = $('authError');
    const authLabel = $('authLabel');
    const authButton = $('authButton');
    const feedbackList = $('feedbackList');
    let client = null;
    let currentUser = null;
    let currentProfile = null;
    let isFeedbackAdministrator = false;
    let processingSession = false;
    let feedbackRenderId = 0;

    const showError = (message) => { if (authError) authError.textContent = message; };
    const setResendConfirmationVisible = (visible) => { $('resendConfirmationBtn').style.display = visible ? 'inline-block' : 'none'; };
    const explainAuthError = (error, fallback) => {
      const raw = String(error?.message || '').trim();
      const message = raw.toLowerCase();
      if (/fetch|network|failed to fetch|timeout|abort|unreachable/i.test(message)) return 'Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.';
      if (/email not confirmed|email_not_confirmed/i.test(message)) return 'Seu e-mail ainda não foi confirmado. Use “Reenviar confirmação do e-mail” e abra o link mais recente.';
      if (/email already confirmed|already confirmed/i.test(message)) return 'Este e-mail já está confirmado. Entre normalmente com sua conta.';
      if (/already registered|already exists|user already/i.test(message)) return 'Este e-mail já tem uma conta. Entre usando o método com que ela foi criada.';
      if (/rate limit|too many requests|email.*limit/i.test(message)) return 'Muitas tentativas em pouco tempo. Aguarde antes de tentar de novo.';
      if (/password|weak password/i.test(message)) return 'A senha não atende aos requisitos. Use pelo menos 8 caracteres.';
      if (/redirect|callback/i.test(message)) return 'O endereço de retorno não foi aceito. Confira a URL do site nas configurações de autenticação.';
      return fallback;
    };
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
    const showModal = (id) => window.abrirModalPorId?.(id);
    const APP_REDIRECT_URL = 'https://remarkable-taffy-ba71a8.netlify.app/';    // A prévia Netlify não deve iniciar fluxos que enviem callbacks de autenticação.    // A allowlist de redirects do Supabase não é pública; qualquer callback poderia cair no Site URL (produção).    const PREVIEW_REDIRECT_BLOCKED = window.location.origin !== APP_REDIRECT_URL.replace(/\/$/, '');    const blockPreviewRedirect = () => {      if (!PREVIEW_REDIRECT_BLOCKED) return false;      showError('A autenticação com retorno por e-mail/provedor está pausada nesta prévia para evitar redirecionamento à produção.');      return true;    };
    // authButton ganha data-modal-target só após consultar a sessão do Supabase;
    // por isso o listener genérico instalado antes não o captura.
    authButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation(); // o botão já escolhe o modal; evite abrir duas vezes por delegação
      showModal(authButton.dataset.modalTarget || 'modalAuth');
    });
    const userName = () => currentProfile?.display_name || currentUser?.user_metadata?.display_name || currentUser?.user_metadata?.full_name || currentUser?.email || 'Usuário';

    function updateFeedbackAliasNotice() {
      const notice = $('feedbackAliasStatus');
      const settingsButton = $('feedbackAliasSettingsBtn');
      if (!notice || !settingsButton) return;
      const alias = String(currentProfile?.public_alias || '').trim();
      if (!currentUser) {
        notice.textContent = 'Entre na sua conta e escolha um apelido público antes de publicar. Seu e-mail não será exibido.';
        settingsButton.hidden = true;
      } else if (alias) {
        notice.textContent = `Sua mensagem será exibida publicamente como “${alias}”. Não publique e-mail ou outros dados pessoais.`;
        settingsButton.hidden = true;
      } else {
        notice.textContent = 'Escolha um apelido público no perfil antes de publicar. Seu e-mail e nome privado não serão exibidos.';
        settingsButton.hidden = false;
      }
    }

    async function resolveAvatarUrl(value) {
      if (!value || !currentUser) return null;
      const marker = '/storage/v1/object/public/avatars/';
      let path = null;
      if (value.includes(marker)) {
        const tail = value.split(marker)[1].split('?')[0].split('#')[0];
        try { path = decodeURIComponent(tail); } catch { path = tail; }
      } else if (value.startsWith(`${currentUser.id}/`)) {
        path = value;
      }
      if (!path || path !== `${currentUser.id}/avatar.jpg`) return null;
      return client.storage.from('avatars').getPublicUrl(path).data?.publicUrl || null;
    }

    function resolveGoogleProfilePhotoUrl() {
      if (!currentUser) return null;
      const isGoogleIdentity = currentUser.app_metadata?.provider === 'google'
        || currentUser.identities?.some((identity) => identity.provider === 'google');
      if (!isGoogleIdentity) return null;
      const identity = currentUser.identities?.find((item) => item.provider === 'google');
      const candidate = currentUser.user_metadata?.picture
        || currentUser.user_metadata?.avatar_url
        || identity?.identity_data?.picture
        || identity?.identity_data?.avatar_url;
      if (typeof candidate !== 'string') return null;
      try {
        const url = new URL(candidate);
        const host = url.hostname.toLowerCase();
        if (url.protocol !== 'https:' || !(host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com'))) return null;
        return url.href;
      } catch {
        return null;
      }
    }

    function setAvatarImage(image, url, fallbackText) {
      image.alt = 'Foto de perfil';
      image.referrerPolicy = 'no-referrer';
      image.loading = 'lazy';
      image.src = url;
      image.addEventListener('error', () => {
        const parent = image.parentElement;
        if (parent) parent.textContent = fallbackText;
      }, { once: true });
    }

    function publicAvatarUrl(path) {
      if (typeof path !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\/avatar\.jpg$/i.test(path)) return null;
      return client.storage.from('avatars').getPublicUrl(path).data?.publicUrl || null;
    }

    async function updateHeader() {
      if (!currentUser) {
        authLabel.textContent = 'Entrar';
        authButton.title = 'Entrar ou criar conta';
        authButton.dataset.modalTarget = 'modalAuth';
        return;
      }
      const ownerId = currentUser.id;
      const avatar = (await resolveAvatarUrl(currentProfile?.avatar_url)) || resolveGoogleProfilePhotoUrl();
      if (!currentUser || currentUser.id !== ownerId) return;
      const name = userName();
      authLabel.innerHTML = '<span class="avatar" id="avatarTrigger"></span>';
      const holder = $('avatarTrigger');
      if (avatar) {
        const img = document.createElement('img');
        setAvatarImage(img, avatar, name.charAt(0).toUpperCase());
        holder.appendChild(img);
      } else {
        holder.textContent = name.charAt(0).toUpperCase();
      }
      authButton.title = `Olá, ${name}! Abrir minha conta`;
      authButton.dataset.modalTarget = 'modalProfile';
    }

    async function loadProfile(user) {
      const { data, error } = await client.from('profiles').select('*').eq('id', user.id).maybeSingle();
      if (error) throw error;
      if (data) return data;
      const initialName = user.user_metadata?.display_name || user.user_metadata?.full_name || '';
      const { data: created, error: insertError } = await client.from('profiles').insert({ id: user.id, display_name: initialName }).select().single();
      if (insertError) throw insertError;
      return created;
    }

    function getEmailVerificationStatus(user) {
      const confirmed = Boolean(user?.email && user.email_confirmed_at);
      if (confirmed) {
        return {
          confirmed: true,
          label: 'E-mail verificado',
          title: 'O Supabase Auth registra este e-mail como confirmado. Essa confirmação é aplicada da mesma forma, seja o acesso por e-mail e senha ou por um provedor social; não é uma verificação de identidade civil.'
        };
      }
      return {
        confirmed: false,
        label: 'E-mail não confirmado',
        title: 'O Supabase Auth ainda não registra este e-mail como confirmado. Entre pelo método original ou conclua a confirmação solicitada.'
      };
    }

    async function renderProfile() {
      if (!currentUser) return;
      currentProfile = await loadProfile(currentUser);
      $('profileDisplayNameLarge').textContent = userName();
      $('profileEmailLarge').textContent = currentUser.email || 'E-mail não informado';
      const emailVerification = getEmailVerificationStatus(currentUser);
      $('profileVerifiedLarge').textContent = emailVerification.label;
      $('profileVerifiedLarge').title = emailVerification.title;
      $('profileVerifiedLarge').classList.toggle('is-unverified', !emailVerification.confirmed);
      const ownerId = currentUser.id;
      const avatar = (await resolveAvatarUrl(currentProfile.avatar_url)) || resolveGoogleProfilePhotoUrl();
      if (!currentUser || currentUser.id !== ownerId) return;
      const placeholder = $('avatarPlaceholderLarge');
      placeholder.replaceChildren();
      if (avatar) {
        const img = document.createElement('img');
        setAvatarImage(img, avatar, userName().charAt(0).toUpperCase());
        placeholder.appendChild(img);
      } else {
        placeholder.textContent = userName().charAt(0).toUpperCase();
      }
      $('editDisplayName').value = currentProfile.display_name || '';
      $('editPublicAlias').value = currentProfile.public_alias || '';
      $('editEmail').value = currentUser.email || '';
      $('prefEmailCheck').checked = currentProfile.notify_email !== false;
      $('prefPushCheck').checked = currentProfile.notify_push !== false;
      await updateHeader();
      updateFeedbackAliasNotice();
    }

    async function renderModerationQueue() {
      const panel = $('moderationPanel');
      const queue = $('moderationQueue');
      if (!panel || !queue || !currentUser) {
        isFeedbackAdministrator = false;
        if (panel) panel.hidden = true;
        return;
      }
      const { data: administrator, error: administratorError } = await client.rpc('is_feedback_administrator');
      isFeedbackAdministrator = !administratorError && administrator === true;
      panel.hidden = !isFeedbackAdministrator;
      if (!isFeedbackAdministrator) return;
      await renderModerationHistory();

      queue.innerHTML = '<p>Carregando denúncias…</p>';
      const { data: reports, error } = await client.rpc('admin_list_open_feedback_reports');
      if (error) {
        console.error('Falha ao carregar a fila privada:', error);
        queue.innerHTML = '<p>Não foi possível carregar a fila de denúncias.</p>';
        return;
      }
      if (!reports?.length) {
        queue.innerHTML = '<p>Nenhuma denúncia pendente.</p>';
      } else queue.innerHTML = reports.map((report) => {
        const when = new Date(report.report_created_at).toLocaleString('pt-BR');
        const hidden = report.moderation_status === 'hidden';
        const alreadyRemoved = report.moderation_status === 'removed';
        const text = escapeHtml(report.message_text || '').replace(/\n/g, '<br>');
        return `<article class="moderation-card" data-report-id="${escapeHtml(report.report_id)}" data-feedback-id="${escapeHtml(report.feedback_id)}">
          <p><strong>Mensagem de ${escapeHtml(report.author_name || 'Membro da comunidade')}</strong> · ${escapeHtml(when)}</p>
          <p class="moderation-reason"><strong>Motivo informado:</strong> ${escapeHtml(report.reason || 'Não informado')}</p>
          <p class="moderation-message">${text}</p>
          ${hidden ? '<p class="moderation-hidden">Mensagem oculta durante a análise.</p>' : ''}
          ${alreadyRemoved ? '<p class="moderation-hidden">A mensagem já foi removida e o público vê apenas o aviso de violação.</p>' : ''}
          <div class="moderation-actions">
            ${!alreadyRemoved ? `${hidden ? '<button type="button" data-moderation-action="restore">Manter visível e encerrar</button><button type="button" data-moderation-action="dismiss">Restaurar e descartar denúncia</button>' : '<button type="button" data-moderation-action="hide">Ocultar temporariamente para análise</button><button type="button" data-moderation-action="keep_visible">Manter visível e encerrar</button><button type="button" data-moderation-action="dismiss">Descartar denúncia</button>'}<button type="button" data-moderation-action="remove_for_violation">Confirmar violação e apagar do público</button>` : ''}
          </div>
        </article>`;
      }).join('');

      queue.querySelectorAll('[data-moderation-action]').forEach((button) => button.addEventListener('click', async () => {
        if (!isFeedbackAdministrator) return alert('Esta ação é exclusiva do administrador autorizado.');
        const card = button.closest('[data-report-id]');
        const action = button.dataset.moderationAction;
        const notes = prompt('Nota interna opcional para a análise (até 1.000 caracteres):');
        if (notes === null) return;
        if (notes.length > 1000) return alert('A nota excede o limite de 1.000 caracteres.');
        if (action === 'remove_for_violation' && !confirm('Confirma que a mensagem viola as políticas públicas? O público verá o aviso de apagamento; a conta não será punida automaticamente.')) return;
        const { error: actionError } = await client.rpc('review_feedback_report', {
          p_report_id: card.dataset.reportId,
          p_action: action,
          p_notes: notes.trim() || null
        });
        if (actionError) return alert('Não foi possível registrar a decisão administrativa. Atualize a página e tente novamente.');
        await renderFeedback();
      }));
    }

    async function renderModerationHistory() {
      const section = $('moderationHistorySection');
      const history = $('moderationHistory');
      if (!section || !history || !isFeedbackAdministrator) return;
      section.hidden = false;
      history.innerHTML = '<p>Carregando decisões…</p>';
      const { data: decisions, error } = await client.rpc('admin_list_removed_feedback_reports');
      if (error) {
        console.error('Falha ao carregar o histórico de moderação:', error);
        history.innerHTML = '<p>Não foi possível carregar o histórico administrativo.</p>';
        return;
      }
      if (!decisions?.length) {
        history.innerHTML = '<p>Nenhuma violação confirmada.</p>';
        return;
      }
      history.innerHTML = decisions.map((decision) => {
        const when = decision.reviewed_at ? new Date(decision.reviewed_at).toLocaleString('pt-BR') : '';
        const actionLabel = decision.account_action === 'deleted' ? 'Conta excluída permanentemente.'
          : decision.account_action === 'deletion_pending' ? 'Exclusão permanente pendente; é possível retomar.'
          : decision.author_is_suspended ? 'Conta suspensa pela administração.'
          : decision.account_action === 'suspended' ? 'Conta reativada após suspensão administrativa.'
          : 'Nenhuma sanção de conta aplicada.';
        const mayManageAccount = Boolean(decision.author_user_id) && decision.account_action !== 'deleted';
        const deletionPending = decision.account_action === 'deletion_pending';
        const actions = decision.account_action === 'deleted' ? '' : `
          ${mayManageAccount && !decision.author_is_suspended ? '<button type="button" data-history-action="suspend">Suspender conta</button>' : ''}
          ${mayManageAccount && decision.author_is_suspended ? '<button type="button" data-history-action="reactivate">Reativar conta</button>' : ''}
          ${mayManageAccount || deletionPending ? `<button type="button" data-history-action="delete">${deletionPending ? 'Retomar exclusão permanente' : 'Excluir conta permanentemente'}</button>` : ''}`;
        return `<article class="moderation-card" data-history-report-id="${escapeHtml(decision.report_id)}" data-history-feedback-id="${escapeHtml(decision.feedback_id)}">
          <p><strong>Violação confirmada</strong>${when ? ` · ${escapeHtml(when)}` : ''}</p>
          <p class="moderation-reason"><strong>Motivo denunciado:</strong> ${escapeHtml(decision.reason || 'Não informado')}</p>
          <p class="moderation-message">${escapeHtml(decision.message_text || '').replace(/\n/g, '<br>')}</p>
          ${decision.moderation_notes ? `<p class="moderation-reason"><strong>Nota interna:</strong> ${escapeHtml(decision.moderation_notes)}</p>` : ''}
          <p class="moderation-hidden">${escapeHtml(actionLabel)}</p>
          <div class="moderation-actions">${actions}</div>
        </article>`;
      }).join('');

      history.querySelectorAll('[data-history-action]').forEach((button) => button.addEventListener('click', async () => {
        if (!isFeedbackAdministrator) return alert('Esta ação é exclusiva do administrador autorizado.');
        const card = button.closest('[data-history-report-id]');
        const action = button.dataset.historyAction;
        if (action === 'delete') {
          const typed = prompt('Esta ação é permanente. Digite exatamente EXCLUIR CONTA para continuar:');
          if (typed !== 'EXCLUIR CONTA') return;
          if (!confirm('A conta será excluída, as mensagens visíveis restantes serão removidas e os avisos de violação serão mantidos sem vínculo com o autor. Mensagens ainda em análise bloqueiam a operação. Deseja prosseguir?')) return;
          const { error: deleteError } = await client.functions.invoke('admin-delete-reported-account', {
            body: { report_id: card.dataset.historyReportId, confirm_text: typed }
          });
          if (deleteError) return alert('A exclusão não foi concluída. A conta pode estar suspensa com a operação pendente; atualize o histórico e tente novamente.');
          alert('Exclusão concluída. Os avisos públicos de violação foram preservados sem identificação do autor.');
          await renderFeedback();
          return;
        }
        if (action === 'suspend') {
          const notes = prompt('Nota interna da sanção (opcional, até 1.000 caracteres):');
          if (notes === null) return;
          if (notes.length > 1000) return alert('A nota excede o limite de 1.000 caracteres.');
          if (!confirm('A violação já foi confirmada. Confirma suspender a conta?')) return;
          const { error: sanctionError } = await client.rpc('admin_suspend_feedback_author', {
            p_feedback_id: card.dataset.historyFeedbackId, p_notes: notes.trim() || null
          });
          if (sanctionError) return alert('Não foi possível suspender a conta.');
        } else if (action === 'reactivate') {
          if (!confirm('Confirma reativar esta conta suspensa pela administração?')) return;
          const { error: reactivateError } = await client.rpc('admin_reactivate_feedback_author', {
            p_feedback_id: card.dataset.historyFeedbackId
          });
          if (reactivateError) return alert('Não foi possível reativar a conta.');
        }
        await renderFeedback();
      }));
    }

    async function refreshSession(session) {
      if (processingSession) return;
      processingSession = true;
      try {
        currentUser = session?.user || null;
        currentProfile = null;
        if (currentUser) {
          currentProfile = await loadProfile(currentUser);
          if (!currentProfile.is_active) {
            const reactivate = confirm('Esta conta está desativada. Deseja solicitar a reativação? Contas suspensas pela administração não podem ser reativadas por este fluxo.');
            if (reactivate) {
              const { error } = await client.rpc('reactivate_my_account');
              if (error) {
                await client.auth.signOut();
                currentUser = null;
                currentProfile = null;
                alert('A conta não pode ser reativada por este fluxo. Se estiver suspensa pela administração, entre em contato com o responsável.');
              } else currentProfile.is_active = true;
            } else {
              await client.auth.signOut();
              currentUser = null;
              currentProfile = null;
            }
          }
        }
        await updateHeader();
        if ($('modalProfile').classList.contains('active') && currentUser) await renderProfile();
        if ($('modalFeedback').classList.contains('active')) await renderFeedback();
      } catch (error) {
        console.error('Falha ao carregar conta:', error);
        showError('Não foi possível carregar sua conta. Confira a configuração do serviço.');
      } finally {
        processingSession = false;
      }
    }

    async function renderFeedback() {
      if (!configured || !client) {
        feedbackList.innerHTML = '<p style="color:#888;text-align:center;padding:1rem">Configure a conexão segura do banco para carregar as mensagens.</p>';
        return;
      }
      const renderId = ++feedbackRenderId;
      const isCurrentRender = () => renderId === feedbackRenderId;
      const showFeedbackLoadError = () => {
        feedbackList.innerHTML = '<p role="status" aria-live="polite" style="color:#888;text-align:center;padding:1rem">Não foi possível obter resposta do serviço. Confira sua conexão e tente novamente.</p><div style="text-align:center"><button type="button" class="feedback-retry-btn" data-feedback-retry>Tentar novamente</button></div>';
      };
      updateFeedbackAliasNotice();
      feedbackList.innerHTML = '<p role="status" aria-live="polite" style="color:#888;text-align:center;padding:1rem">Carregando mensagens…</p>';
      const timeoutId = setTimeout(() => {
        if (isCurrentRender()) showFeedbackLoadError();
      }, 15000);
      try {
        await renderModerationQueue();
        if (!isCurrentRender()) return;
        let ownMessageIds = new Set();
      if (currentUser) {
        const { data: ownRows, error: ownRowsError } = await client.rpc('my_feedback_message_ids');
        if (!isCurrentRender()) return;
        if (ownRowsError) console.warn('Não foi possível identificar as próprias mensagens:', ownRowsError);
        else ownMessageIds = new Set((ownRows || []).map((row) => row.message_id));
      }
      const { data, error } = await client.from('feedback_messages_public')
        .select('id,author_name,text,created_at,updated_at,moderation_status,avatar_path')
        .order('created_at', { ascending: false });
      if (!isCurrentRender()) return;
      if (error) {
        console.error('Falha ao carregar conversas:', error);
        showFeedbackLoadError();
        return;
      }
      if (!data?.length) {
        feedbackList.innerHTML = '<p style="color:#888;text-align:center;padding:1rem">Nenhuma mensagem ainda. Seja o primeiro a enviar!</p>';
        return;
      }
      feedbackList.innerHTML = data.map((msg) => {
        const own = ownMessageIds.has(msg.id);
        const hidden = msg.moderation_status === 'hidden';
        const removed = msg.moderation_status === 'removed';
        const date = new Date(msg.created_at);
        const when = Number.isNaN(date.getTime()) ? '' : `${date.toLocaleDateString('pt-BR')} ${date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        const edited = msg.updated_at && new Date(msg.updated_at) - date > 1000 ? ' · editada' : '';
        const textHtml = escapeHtml(msg.text).replace(/\n/g, '<br>');
        const avatarUrl = publicAvatarUrl(msg.avatar_path);
        const initial = escapeHtml(String(msg.author_name || 'M').trim().charAt(0).toUpperCase() || 'M');
        const avatarHtml = avatarUrl ? `<img class="feedback-avatar" src="${escapeHtml(avatarUrl)}" alt="Foto de perfil de ${escapeHtml(msg.author_name || 'membro da comunidade')}">` : '';
        const hiddenNotice = hidden ? `<p class="moderation-hidden">${own ? 'Sua mensagem está oculta enquanto é analisada.' : 'Mensagem oculta durante a análise pela administração.'}</p>` : '';
        return `<div class="feedback-item" data-id="${escapeHtml(msg.id)}">
          <div class="feedback-meta"><span class="feedback-author"><span class="feedback-avatar-frame"><span>${initial}</span>${avatarHtml}</span><span>${escapeHtml(msg.author_name || 'Membro da comunidade')}</span></span><span>${escapeHtml(when + edited)}</span></div>
          ${hiddenNotice}
          <div class="feedback-text" id="feedback-text-${escapeHtml(msg.id)}">${textHtml}</div>
          <div class="feedback-actions">
            ${own && !hidden && !removed ? `<button class="edit-btn" data-id="${escapeHtml(msg.id)}">✏️ Editar</button>` : ''}
            ${own && !hidden && !removed ? `<button class="delete-btn" data-id="${escapeHtml(msg.id)}">🗑️ Apagar</button>` : ''}
            ${!own && !hidden && !removed && currentUser ? `<button class="report-btn" data-id="${escapeHtml(msg.id)}">🚨 Denunciar</button>` : (!own && !hidden && !removed ? '<button type="button" class="report-login-note" data-report-login>Entre para denunciar</button>' : '')}
          </div>
          ${own && !hidden && !removed ? `<div class="edit-feedback-area" id="edit-area-${escapeHtml(msg.id)}"><textarea class="edit-textarea">${escapeHtml(msg.text)}</textarea><button class="btn-edit-save" data-id="${escapeHtml(msg.id)}">Salvar edição</button><button class="btn-edit-cancel" data-id="${escapeHtml(msg.id)}">Cancelar</button></div>` : ''}
        </div>`;
      }).join('');

      feedbackList.querySelectorAll('.feedback-avatar').forEach((image) => image.addEventListener('error', () => image.remove(), { once: true }));
      feedbackList.querySelectorAll('.edit-btn').forEach((button) => button.addEventListener('click', () => $(`edit-area-${button.dataset.id}`).classList.toggle('active')));
      feedbackList.querySelectorAll('.btn-edit-cancel').forEach((button) => button.addEventListener('click', () => $(`edit-area-${button.dataset.id}`).classList.remove('active')));
      feedbackList.querySelectorAll('.btn-edit-save').forEach((button) => button.addEventListener('click', async () => {
        const id = button.dataset.id;
        const text = $(`edit-area-${id}`).querySelector('textarea').value.trim();
        if (!text) return alert('A mensagem não pode ficar vazia.');
        const { error: updateError } = await client.from('feedback_messages').update({ text }).eq('id', id);
        if (updateError) return alert('Não foi possível editar. A mensagem precisa estar visível e pertencer à sua conta.');
        await renderFeedback();
      }));
      feedbackList.querySelectorAll('.delete-btn').forEach((button) => button.addEventListener('click', async () => {
        if (!confirm('Apagar sua mensagem? Mensagens sob análise e avisos de remoção administrativa não podem ser apagados por este fluxo.')) return;
        const { error: deleteError } = await client.from('feedback_messages').delete().eq('id', button.dataset.id);
        if (deleteError) return alert('Não foi possível apagar. Mensagens sob análise não podem ser removidas pelo autor.');
        await renderFeedback();
      }));
      feedbackList.querySelectorAll('.report-btn').forEach((button) => button.addEventListener('click', async () => {
        const reason = prompt('Explique brevemente o motivo da denúncia (opcional, até 500 caracteres). Não inclua dados pessoais.');
        if (reason === null) return;
        if (reason.length > 500) return alert('O motivo da denúncia deve ter até 500 caracteres.');
        const { error: reportError } = await client.functions.invoke('submit-public-feedback-report', {
          body: { feedback_id: button.dataset.id, reason: reason.trim(), website: $('reportWebsite').value }
        });
        if (reportError) return alert('Não foi possível enviar a denúncia. Talvez o serviço esteja temporariamente indisponível ou o limite de denúncias tenha sido atingido.');
        button.textContent = 'Denúncia enviada';
        button.disabled = true;
        alert('Denúncia recebida. Ela será analisada pelo administrador; o envio não remove automaticamente a mensagem nem suspende a conta.');
      }));
      } catch (error) {
        console.error('Falha durante o carregamento das mensagens:', error);
        if (isCurrentRender()) showFeedbackLoadError();
      } finally {
        clearTimeout(timeoutId);
      }
    }

    feedbackList.addEventListener('click', (event) => {
      if (event.target.closest('[data-feedback-retry]')) renderFeedback();
    });

    if (typeof window.supabase === 'undefined') {
      showError('A biblioteca de conexão não carregou. Verifique sua internet.');
      return;
    }
    if (configured) client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    if (!configured) {

      $('sendFeedbackBtn').disabled = true;
      showError('A conexão do serviço ainda precisa ser configurada.');
      window.__renderFeedback = renderFeedback;
      return;
    }


    const setAuthView = (view) => {
      const views = { login: 'loginForm', register: 'registerForm', reset: 'resetPasswordForm', recovery: 'newPasswordForm' };
      Object.entries(views).forEach(([name, id]) => $(id).classList.toggle('hidden', name !== view));
      document.querySelector('#modalAuth .auth-tabs').style.display = ['login', 'register'].includes(view) ? 'flex' : 'none';
      document.querySelectorAll('#modalAuth .auth-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === view));
      showError('');
    };

    document.querySelectorAll('#modalAuth .auth-tab').forEach((tab) => tab.addEventListener('click', () => setAuthView(tab.dataset.tab)));
    $('forgotPasswordBtn').addEventListener('click', () => {
      $('resetEmail').value = $('loginEmail').value.trim();
      setAuthView('reset');
    });
    $('resendConfirmationBtn').addEventListener('click', async () => { if (blockPreviewRedirect()) return;
      const email = $('loginEmail').value.trim();
      if (!email) return showError('Digite seu e-mail no campo acima primeiro.');
      const { error } = await client.auth.resend({ type: 'signup', email, options: { emailRedirectTo: APP_REDIRECT_URL } });
      if (error) { console.error('Supabase confirmation resend failed:', error); return showError(explainAuthError(error, 'Não foi possível reenviar a confirmação.')); }
      showError('Se a conta estiver pendente, enviaremos um novo link. Use o e-mail mais recente e confira o spam.');
    });
    $('backToLoginFromReset').addEventListener('click', () => setAuthView('login'));
    $('backToLoginFromRecovery').addEventListener('click', () => setAuthView('login'));

    $('resetPasswor
      event.preventDefault();
      try { showError('');
      const email = $('resetEmail').value.trim();
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: APP_REDIRECT_URL });
      if (error) { console.error('Supabase password reset request failed:', error); return showError(explainAuthError(error, 'Não foi possível solicitar a recuperação.')); }
      showError('Se houver uma conta para esse endereço, enviaremos um link para redefinir a senha. Confira também o spam.');
      } catch (error) { console.error('Falha de autenticação:', error); showError('Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.'); }
    });

    $('newPasswordForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      try { showError('');
      const password = $('recoveryNewPassword').value;
      if (password.length < 8) return showError('Use uma senha com pelo menos 8 caracteres.');
      if (password !== $('recoveryConfirmPassword').value) return showError('As senhas não coincidem.');
      const { error } = await client.auth.updateUser({ password });
      if (error) { console.error('Supabase password update failed:', error); return showError(explainAuthError(error, 'Não foi possível alterar a senha.')); }
      $('recoveryNewPassword').value = ''; $('recoveryConfirmPassword').value = '';
      window.fecharTodosModais?.();
      alert('Senha redefinida com sucesso. Sua sessão está ativa.');
      } catch (error) { console.error('Falha de autenticação:', error); showError('Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.'); }
    });

    $('loginForm').addEventListener('submit', async (event) => { event.preventDefault(); if (blockPreviewRedirect()) return;
      event.preventDefault();
      try { showError('');
      setResendConfirmationVisible(false);
      const email = $('loginEmail').value.trim();
      const password = $('loginPassword').value;
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) {
        console.error('Supabase sign-in failed:', error);
        const unconfirmed = /email not confirmed|email_not_confirmed/i.test(`${error.message || ''} ${error.code || ''}`);
        setResendConfirmationVisible(unconfirmed);
        showError(explainAuthError(error, 'Não foi possível entrar.'));
      } else window.fecharTodosModais?.();
      } catch (error) { console.error('Falha de autenticação:', error); showError('Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.'); }
    });

    $('registerForm').addEventListener('submit', async (event) => { event.preventDefault(); if (blockPreviewRedirect()) return;
      event.preventDefault();
      try { showError('');
      const displayName = $('registerName').value.trim();
      const email = $('registerEmail').value.trim();
      const password = $('registerPassword').value;
      if (password.length < 8) return showError('Use uma senha com pelo menos 8 caracteres.');
      const { data, error } = await client.auth.signUp({ email, password, options: { data: { display_name: displayName }, emailRedirectTo: APP_REDIRECT_URL } });
      if (error) { console.error('Supabase sign-up failed:', error); return showError(explainAuthError(error, 'Não foi possível criar a conta.')); }
      if (!data.session) {
        setResendConfirmationVisible(data.user?.identities?.length !== 0);
        showError('Conta criada. Confirme o e-mail; o link retorna à página inicial do site.');
      } else window.fecharTodosModais?.();
      } catch (error) { console.error('Falha de autenticação:', error); showError('Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.'); }
    });

    document.querySelectorAll('.social-btn').forEach((button) => button.addEventListener('click', async () => { if (blockPreviewRedirect()) return; if (blockPreviewRedirect()) return;
      showError('');
      const provider = button.dataset.social;
      if (!['google', 'facebook', 'apple'].includes(provider)) return showError('Opção de acesso inválida.');
      button.disabled = true;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        showError('Verificando a conexão para entrar…');
        const response = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
          headers: { apikey: SUPABASE_ANON_KEY }, signal: controller.signal,
          credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store'
        });
        if (!response.ok) throw new Error('Serviço de autenticação indisponível');
        const settings = await response.json();
        if (settings?.external?.[provider] === false) {
          return showError(`O acesso com ${provider === 'google' ? 'Google' : provider === 'facebook' ? 'Facebook' : 'Apple'} ainda não está configurado. Use outro método ou tente mais tarde.`);
        }
        const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: APP_REDIRECT_URL, queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined } });
        if (error) showError(explainAuthError(error, `Não foi possível conectar com ${provider}.`));
      } catch (error) {
        console.error('Falha ao verificar acesso social:', error);
        showError('Não foi possível conectar ao serviço de contas agora. Verifique sua internet e tente novamente mais tarde.');
      } finally {
        clearTimeout(timer);
        button.disabled = false;
      }
    }));

    $('profileAvatarLarge').addEventListener('click', () => $('profileAvatarInput').click());
    $('profileAvatarInput').addEventListener('change', async (event) => {
      const file = event.target.files?.[0];
      if (!file || !currentUser) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) return alert('Escolha uma imagem JPG, PNG ou WebP de até 5 MB.');
      try {
        const image = new Image();
        const dataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader(); reader.onerror = reject; reader.onload = () => { image.onload = () => { const canvas = document.createElement('canvas'); canvas.width = 400; canvas.height = 400; const side = Math.min(image.width, image.height); canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 400, 400); resolve(canvas.toDataURL('image/jpeg', 0.84)); }; image.onerror = reject; image.src = reader.result; }; reader.readAsDataURL(file);
        });
        const blob = await (await fetch(dataUrl)).blob();
        const path = `${currentUser.id}/avatar.jpg`;
        const { error: uploadError } = await client.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
        if (uploadError) throw uploadError;
        const { error: profileError } = await client.from('profiles').update({ avatar_url: path, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
        if (profileError) throw profileError;
        await renderProfile();
        alert('Foto atualizada. Ela ficará visível publicamente nas suas mensagens e disponível nos seus dispositivos.');
      } catch (error) { console.error(error); alert('Não foi possível salvar a foto. Confira as permissões de armazenamento.'); }
      finally { event.target.value = ''; }
    });

    $('removeAvatarBtn').addEventListener('click', async () => {
      if (!currentUser || !currentProfile?.avatar_url) return alert('Você ainda não tem uma foto de perfil salva.');
      if (!confirm('Remover sua foto de perfil pública? Ela deixará de aparecer nas mensagens.')) return;
      const { error: storageError } = await client.storage.from('avatars').remove([`${currentUser.id}/avatar.jpg`]);
      if (storageError) return alert('Não foi possível remover a foto pública. Tente novamente.');
      const { error: profileError } = await client.from('profiles').update({ avatar_url: null, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
      if (profileError) return alert('A foto foi removida do armazenamento, mas o perfil não foi atualizado. Recarregue e tente novamente.');
      currentProfile.avatar_url = null;
      await renderProfile();
      if ($('modalFeedback').classList.contains('active')) await renderFeedback();
      alert('Sua foto de perfil foi removida.');
    });

    document.querySelectorAll('.profile-menu-item[data-action]').forEach((item) => item.addEventListener('click', async () => {
      const action = item.dataset.action;
      document.querySelectorAll('.profile-edit-form').forEach((form) => form.classList.remove('active'));
      if (action === 'messages') { window.fecharTodosModais?.(); showModal('modalFeedback'); await renderFeedback(); }
      else if (action === 'preferences') $('editPreferencesForm').classList.add('active');
      else if (action === 'change-name') $('editNameForm').classList.add('active');
      else if (action === 'change-public-alias') {
        $('editPublicAlias').value = currentProfile?.public_alias || '';
        $('editPublicAliasForm').classList.add('active');
      }
      else if (action === 'change-email') $('editEmailForm').classList.add('active');
      else if (action === 'change-password') $('editPasswordForm').classList.add('active');
      else if (action === 'logout') { if (confirm('Deseja sair da sua conta neste dispositivo?')) { await client.auth.signOut(); window.fecharTodosModais?.(); } }
      else if (action === 'deactivate-account') {
        if (!confirm('Desativar sua conta? Seus dados serão preservados e você poderá reativá-la ao entrar novamente.')) return;
        const { error } = await client.rpc('deactivate_my_account');
        if (error) return alert('A conta não pode ser desativada por este fluxo. Se estiver suspensa pela administração, entre em contato com o responsável.');
        await client.auth.signOut(); window.fecharTodosModais?.(); alert('Conta desativada.');
      } else if (action === 'delete-account') {
        if (!confirm('Excluir sua conta e os dados associados permanentemente? Esta ação não pode ser desfeita.')) return;
        const { error } = await client.functions.invoke('delete-my-account', { body: {} });
        if (error) return alert('Não foi possível concluir a exclusão. Confira se a função segura do servidor foi implantada.');
        await client.auth.signOut(); window.fecharTodosModais?.(); alert('Sua conta e os dados associados foram excluídos.');
      }
    }));

    document.querySelectorAll('[data-cancel]').forEach((button) => button.addEventListener('click', () => $(button.dataset.cancel).classList.remove('active')));

    $('saveNameBtn').addEventListener('click', async () => {
      const display_name = $('editDisplayName').value.trim();
      if (!display_name) return alert('O nome não pode ficar vazio.');
      const { error } = await client.from('profiles').update({ display_name, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
      if (error) return alert('Não foi possível atualizar o nome.');
      await client.auth.updateUser({ data: { display_name } });
      $('editNameForm').classList.remove('active'); await renderProfile(); alert('Nome atualizado em todos os dispositivos.');
    });
    $('savePublicAliasBtn').addEventListener('click', async () => {
      const public_alias = $('editPublicAlias').value.trim();
      if (public_alias.length < 2 || public_alias.length > 40) return alert('Escolha um apelido de 2 a 40 caracteres.');
      if (public_alias.includes('@')) return alert('Não use um endereço de e-mail como nome público.');
      if (/https?:\/\/|www\./i.test(public_alias)) return alert('Não use links no apelido público.');
      if ((public_alias.match(/[0-9]/g) || []).length >= 8) return alert('Não use números de telefone no apelido público.');
      const { error } = await client.from('profiles').update({ public_alias, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
      if (error) return alert('Não foi possível salvar o apelido. Tente novamente.');
      currentProfile.public_alias = public_alias;
      $('editPublicAliasForm').classList.remove('active');
      updateFeedbackAliasNotice();
      alert('Apelido público salvo. As novas mensagens usarão esse nome.');
    });

    $('feedbackAliasSettingsBtn').addEventListener('click', async () => {
      if (!currentUser) { showModal('modalAuth'); return; }
      window.fecharTodosModais?.();
      showModal('modalProfile');
      await renderProfile();
      $('editPublicAliasForm').classList.add('active');
    });

    $('saveEmailBtn').addEventListener('click', async () => { if (blockPreviewRedirect()) return; if (blockPreviewRedirect()) return;
      const email = $('editEmail').value.trim();
      if (!email || !email.includes('@')) return alert('Digite um e-mail válido.');
      const { error } = await client.auth.updateUser({ email });
      if (error) return alert('Não foi possível atualizar o e-mail.');
      $('editEmailForm').classList.remove('active'); alert('Enviamos uma confirmação para o novo e-mail. A alteração vale após a confirmação.');
    });
    $('savePasswordBtn').addEventListener('click', async () => {
      const newPass = $('editNewPassword').value;
      if (newPass.length < 8) return alert('Use uma senha com pelo menos 8 caracteres.');
      if (newPass !== $('editConfirmPassword').value) return alert('As senhas não coincidem.');
      const { error } = await client.auth.updateUser({ password: newPass });
      if (error) return alert('Não foi possível alterar a senha.');
      $('editCurrentPassword').value = ''; $('editNewPassword').value = ''; $('editConfirmPassword').value = '';
      $('editPasswordForm').classList.remove('active'); alert('Senha alterada com segurança.');
    });
    $('savePreferencesBtn').addEventListener('click', async () => {
      const { error } = await client.from('profiles').update({ notify_email: $('prefEmailCheck').checked, notify_push: $('prefPushCheck').checked, updated_at: new Date().toISOString() }).eq('id', currentUser.id);
      if (error) return alert('Não foi possível salvar suas preferências.');
      $('editPreferencesForm').classList.remove('active'); alert('Preferências sincronizadas com sua conta.');
    });

    $('sendFeedbackBtn').addEventListener('click', async () => {
      const text = $('feedbackText').value.trim();
      if (!text) return alert('Escreva sua mensagem antes de enviar.');
      if (text.length > 5000) return alert('A mensagem deve ter até 5.000 caracteres.');
      if (!currentUser) { alert('Entre na sua conta para enviar uma mensagem.'); showModal('modalAuth'); return; }
      if (!String(currentProfile?.public_alias || '').trim()) {
        alert('Antes de publicar, escolha um apelido público para proteger seu nome e e-mail.');
        window.fecharTodosModais?.();
        showModal('modalProfile');
        await renderProfile();
        $('editPublicAliasForm').classList.add('active');
        return;
      }
      const { error } = await client.from('feedback_messages').insert({ user_id: currentUser.id, text });
      if (error) {
        console.error('Supabase feedback insert failed:', error);
        return alert('Não foi possível enviar a mensagem. Confira o apelido público e tente novamente.');
      }
      $('feedbackText').value = ''; await renderFeedback(); alert('Mensagem enviada.');
    });

    const feedbackModal = $('modalFeedback');
    new MutationObserver(() => { if (feedbackModal.classList.contains('active')) renderFeedback(); })
      .observe(feedbackModal, { attributes: true, attributeFilter: ['class'] });
    const profileModal = $('modalProfile');
    new MutationObserver(() => { if (profileModal.classList.contains('active') && currentUser) renderProfile().catch(console.error); })
      .observe(profileModal, { attributes: true, attributeFilter: ['class'] });

    client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setAuthView('recovery');
        showError('Escolha uma nova senha para sua conta.');
        showModal('modalAuth');
      }
      setTimeout(() => refreshSession(session), 0);
    });
    client.auth.getSession().then(({ data }) => refreshSession(data.session)).catch(() => showError('Não foi possível conectar ao serviço de contas. Confira a internet e tente novamente mais tarde.'));
    window.__renderFeedback = renderFeedback;
  });
})();
