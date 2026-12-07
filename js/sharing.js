(() => {
  'use strict';
  const siteUrl = 'https://remarkable-taffy-ba71a8.netlify.app/';
  const shareText = 'Um convite à oração: conheça a Quaresma de São Miguel Arcanjo, uma devoção privada, e outros roteiros de oração católica. ' + siteUrl;
  const examPrompts = [
    'Deixei de participar da Missa aos domingos ou dias santos sem motivo sério?',
    'Tenho adiado buscar a Confissão quando reconheço que preciso dela?',
    'Tenho deixado de dedicar algum tempo à Palavra de Deus, quando poderia fazê-lo?',
    'Falei de alguém de modo injusto, espalhei informação prejudicial ou julguei sem conhecer os fatos?',
    'Guardei rancor, procurei vingança ou me recusei a dar passos possíveis rumo à reconciliação?',
    'Deixei de ajudar alguém quando podia fazê-lo com prudência e caridade?',
    'Usei o nome de Deus sem respeito ou recorri a práticas supersticiosas/ocultistas?',
    'Fiz escolhas contra a castidade ou consumi conteúdo que reconheço como contrário à dignidade das pessoas?',
    'Aproximei-me da Comunhão apesar de ter consciência de pecado grave ainda não confessado?',
    'Falhei em observar jejum ou penitência que a Igreja realmente prescreve para mim, sem causa justa?'
  ];
  const form = document.getElementById('privateExamForm');
  const results = document.getElementById('examResults');
  if (form && results) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      const reflection = examPrompts.filter((_, i) => form.querySelector(`input[name="e${i+1}"]:checked`)?.value === 'sim');
      results.replaceChildren();
      const heading = document.createElement('strong');
      heading.textContent = reflection.length ? 'Pontos para levar à oração/Confissão:' : 'Não há respostas “Sim” selecionadas.';
      results.append(heading);
      if (reflection.length) {
        const list = document.createElement('ul');
        reflection.forEach(text => { const item = document.createElement('li'); item.textContent = text; list.append(item); });
        results.append(list);
      }
      const note = document.createElement('p');
      note.textContent = 'Reflita com serenidade e, se for útil, converse com um sacerdote. A ferramenta não julga nem classifica pecados.';
      results.append(note);
    });
    form.addEventListener('reset', () => { results.replaceChildren(); });
  }

  // As respostas do exame nunca são persistidas: nenhum listener as copia para storage ou rede.
  const audioInput = document.getElementById('localPrayerAudioFile');
  const audio = document.getElementById('localPrayerAudio');
  const audioStatus = document.getElementById('localAudioStatus');
  let audioObjectUrl = null;
  if (audioInput && audio && audioStatus) {
    audioInput.addEventListener('change', () => {
      const file = audioInput.files?.[0];
      if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
      audioObjectUrl = null;
      audio.pause(); audio.removeAttribute('src'); audio.load(); audio.hidden = true;
      if (!file) { audioStatus.textContent = 'Nenhum áudio selecionado.'; return; }
      if (!file.type.startsWith('audio/')) { audioInput.value = ''; audioStatus.textContent = 'Selecione um arquivo de áudio válido.'; return; }
      audioObjectUrl = URL.createObjectURL(file);
      audio.src = audioObjectUrl; audio.hidden = false; audio.load();
      audioStatus.textContent = `Reproduzindo arquivo local: ${file.name}. O arquivo não foi enviado nem salvo pelo site.`;
    });
    window.addEventListener('beforeunload', () => { if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl); });
  }

  const dateKey = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; };
  const storageKey = () => `reza-terco-progresso-${dateKey()}`;
  let activeDateKey = dateKey();
  const boxes = [...document.querySelectorAll('[data-daily-task]')];
  const status = document.getElementById('dailyStorageStatus');
  const dateLabel = document.getElementById('dailyProgressDate');
  if (dateLabel) dateLabel.textContent = `Data local: ${new Intl.DateTimeFormat('pt-BR', {dateStyle:'full'}).format(new Date())}.`;
  function readProgress() {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey()) || '{}');
      return data && data.date === dateKey() && Array.isArray(data.tasks) ? data.tasks : [];
    } catch { return null; }
  }
  function writeProgress() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify({ date: dateKey(), tasks: boxes.filter(box => box.checked).map(box => box.dataset.dailyTask) }));
      if (status) status.textContent = 'Progresso de hoje salvo somente neste navegador.';
    } catch { if (status) status.textContent = 'O armazenamento local não está disponível; as marcações valem somente até fechar esta página.'; }
  }
  const initial = readProgress();
  if (initial === null) { if (status) status.textContent = 'O armazenamento local não está disponível; as marcações valem somente até fechar esta página.'; }
  else boxes.forEach(box => { box.checked = initial.includes(box.dataset.dailyTask); });
  boxes.forEach(box => box.addEventListener('change', event => {
    const currentDate = dateKey();
    if (currentDate !== activeDateKey) {
      activeDateKey = currentDate;
      const changed = event.currentTarget;
      const checked = changed.checked;
      boxes.forEach(box => { box.checked = false; });
      changed.checked = checked;
      if (dateLabel) dateLabel.textContent = `Data local: ${new Intl.DateTimeFormat('pt-BR', {dateStyle:'full'}).format(new Date())}.`;
      if (status) status.textContent = 'Novo dia: progresso anterior não foi transferido.';
    }
    writeProgress();
  }));
  function refreshDailyProgress() {
    const currentDate = dateKey();
    if (currentDate === activeDateKey) return;
    activeDateKey = currentDate;
    const todaysTasks = readProgress();
    boxes.forEach(box => { box.checked = todaysTasks?.includes(box.dataset.dailyTask) || false; });
    if (dateLabel) dateLabel.textContent = `Data local: ${new Intl.DateTimeFormat('pt-BR', {dateStyle:'full'}).format(new Date())}.`;
    if (status) status.textContent = todaysTasks === null ? 'O armazenamento local não está disponível; as marcações valem somente até fechar esta página.' : 'Novo dia: exibindo o progresso desta data.';
  }
  window.addEventListener('focus', refreshDailyProgress);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDailyProgress(); });
  document.getElementById('clearDailyProgress')?.addEventListener('click', () => {
    boxes.forEach(box => { box.checked = false; });
    try { localStorage.removeItem(storageKey()); if (status) status.textContent = 'Progresso de hoje apagado deste navegador.'; }
    catch { if (status) status.textContent = 'Não foi possível acessar o armazenamento local; as marcações foram limpas da tela.'; }
  });

  async function copyText(text) {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
    const area = document.createElement('textarea'); area.value = text; area.setAttribute('readonly',''); area.style.position='fixed'; area.style.opacity='0'; document.body.append(area); area.select();
    const ok = document.execCommand('copy'); area.remove(); return ok;
  }
  document.body.addEventListener('click', async event => {
    const button = event.target.closest('[data-share-action]');
    if (!button) return;
    const action = button.dataset.shareAction;
    const title = button.dataset.shareTitle || 'Convite à oração católica';
    const message = title + ' — uma devoção privada. ' + siteUrl;
    const statusNode = document.getElementById('shareStatus');
    try {
      if (action === 'whatsapp') { window.open('https://wa.me/?text=' + encodeURIComponent(message), '_blank', 'noopener,noreferrer'); if (statusNode) statusNode.textContent = 'WhatsApp aberto com uma mensagem pré-preenchida. Revise e escolha enviar por conta própria.'; }
      else if (action === 'native' && navigator.share) { await navigator.share({title, text: message, url: siteUrl}); if (statusNode) statusNode.textContent = 'Painel de compartilhamento do aparelho aberto. Você controla o destino e o envio.'; }
      else if (action === 'native' || action === 'copy') { const ok = await copyText(action === 'copy' ? shareText : message); if (statusNode) statusNode.textContent = ok ? 'Convite copiado. Cole onde desejar e revise antes de compartilhar.' : 'Não foi possível copiar automaticamente; selecione o convite e o link para copiar.'; }
    } catch (error) { if (error?.name !== 'AbortError' && statusNode) statusNode.textContent = 'O compartilhamento não foi concluído. Você pode copiar o link e compartilhar manualmente.'; }
  });
})();
